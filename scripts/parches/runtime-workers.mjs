/**
 * Parches de dependencias que asumen un sistema de archivos.
 *
 * Cloudflare Workers no expone `node:fs`, así que cualquier paquete que lea
 * archivos en tiempo de ejecución falla en producción (en local funciona porque
 * el runtime de desarrollo sí ve el disco). El PDF de propuestas arrastra dos:
 *
 * 1. `unicode-properties` (vía `fontkit`): lee `data.trie` con `readFileSync`.
 * 2. `pdfkit`: carga las métricas de las 14 fuentes estándar con `createRequire`.
 *
 * Ambos paquetes publican variantes sin sistema de archivos (el trie en base64 y
 * los módulos `.mjs` de cada fuente). Este script conmuta a esas variantes sin
 * cambiar APIs ni datos. Es idempotente.
 *
 * Se ejecuta en `postinstall` y antes de cada build de Cloudflare.
 *
 * Uso: node scripts/parches/runtime-workers.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARCA = 'PARCIAL-PARCHE-ERP';
const raiz = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const modulos = join(raiz, 'node_modules');

/**
 * Localiza el directorio real de un paquete.
 *
 * Con npm queda en `node_modules/<nombre>`. Con pnpm las dependencias
 * transitivas viven en `node_modules/.pnpm/<nombre>@<versión>/node_modules/<nombre>`.
 * Sin esta resolución el parche se saltaba en silencio bajo pnpm.
 */
function directorioPaquete(nombre) {
  const directo = join(modulos, nombre);
  if (existsSync(directo)) return directo;

  const almacen = join(modulos, '.pnpm');
  if (!existsSync(almacen)) return null;

  const carpeta = readdirSync(almacen).find((entrada) =>
    entrada.startsWith(`${nombre}@`),
  );
  if (!carpeta) return null;

  const anidado = join(almacen, carpeta, 'node_modules', nombre);
  return existsSync(anidado) ? anidado : null;
}

/**
 * `unicode-properties`: `#binary-trie` resuelve a la variante Node, que lee
 * `data.trie` del disco. Se reemplaza por el trie en base64 que el propio
 * paquete publica para navegadores (mismo binario, sin FS).
 */
function parchearUnicodeProperties() {
  const paquete = directorioPaquete('unicode-properties');
  if (!paquete) return 'omitido (no instalado)';

  const objetivo = join(paquete, 'binaryTrie.node.js');
  const trieBase64 = join(paquete, 'data.base64.trie.js');

  // `unicode-properties@1.4.1` (la que resuelve pnpm vía `fontkit`) delega en
  // `unicode-trie` y ya no lee `data.trie` del disco: no hay nada que parchear.
  // La variante con lectura existe en `2.x`, que es donde aplica el parche.
  if (!existsSync(objetivo) || !existsSync(trieBase64)) {
    return 'no aplica (versión sin lectura de data.trie)';
  }

  const actual = readFileSync(objetivo, 'utf8');
  if (actual.includes(MARCA)) return 'ya aplicado';
  if (!actual.includes("from 'node:fs'") || !actual.includes('data.trie')) {
    throw new Error(
      `binaryTrie.node.js no tiene la forma esperada (¿cambió unicode-properties?):\n${actual}`,
    );
  }

  writeFileSync(
    objetivo,
    `// ${MARCA}: unicode-properties sin node:fs (trie incrustado en base64).
import base64Trie from './data.base64.trie.js';

function fromBase64(b64) {
  const binario = atob(b64);
  const salida = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) salida[i] = binario.charCodeAt(i);
  return salida;
}

export function getBinaryTrie() {
  return fromBase64(base64Trie);
}
`,
    'utf8',
  );
  return 'aplicado';
}

/**
 * `pdfkit`: los `loaders` de fuentes estándar hacen `require` en tiempo de
 * ejecución. Se sustituyen por importaciones estáticas de los módulos `.mjs`
 * equivalentes que el paquete ya publica.
 */
function parchearPdfkitFuentes() {
  const paquete = directorioPaquete('pdfkit');
  if (!paquete) return 'omitido (no instalado)';

  const objetivo = join(paquete, 'js', 'pdfkit.node.mjs');
  if (!existsSync(objetivo)) return 'no aplica (versión sin loaders Node)';

  const actual = readFileSync(objetivo, 'utf8');
  if (actual.includes(MARCA)) return 'ya aplicado';

  // Los loaders de fuentes estándar hacen `require` en runtime. El formato del
  // require cambió entre pdfkit 0.20 (`#standard-fonts/X`) y 0.21
  // (`./standard-fonts/X.cjs`), así que se localizan por patrón y se sustituyen
  // uno a uno; no se depende de la forma exacta del bloque.
  const fuentePatron = String.raw`require\$1\('(?:\./standard-fonts/|#standard-fonts/)(\w+?)(?:\.cjs)?'\)`;
  const nombres = [
    ...new Set([...actual.matchAll(new RegExp(fuentePatron, 'g'))].map((m) => m[1])),
  ];
  if (nombres.length === 0) return 'no aplica (sin require de fuentes estándar)';
  if (nombres.length !== 14) {
    throw new Error(
      `pdfkit: se esperaban 14 fuentes estándar y se encontraron ${nombres.length}.`,
    );
  }

  const importaciones = [];
  for (const nombre of nombres) {
    const modulo = join(paquete, 'js', 'standard-fonts', `${nombre}.mjs`);
    if (!existsSync(modulo)) {
      throw new Error(`pdfkit no publica standard-fonts/${nombre}.mjs`);
    }
    importaciones.push(`import fuente${nombre} from './standard-fonts/${nombre}.mjs';`);
  }

  const sinRequire = actual
    .replace(/import \{ createRequire \} from ['"]module['"];\r?\n/, '')
    .replace(/const require\$1 = createRequire\([^)]*\);\r?\n/, '')
    .replace(new RegExp(fuentePatron, 'g'), (_m, nombre) => `fuente${nombre}`);

  // Las importaciones van al inicio del módulo: son declaraciones izadas y así
  // esbuild las incluye en el bundle sin depender de resolución en runtime.
  const parcheado = `// ${MARCA}: pdfkit sin require() en runtime para fuentes estándar.\n${importaciones.join('\n')}\n${sinRequire}`;

  writeFileSync(objetivo, parcheado, 'utf8');
  return 'aplicado';
}

const resultados = {
  'unicode-properties': parchearUnicodeProperties(),
  pdfkit: parchearPdfkitFuentes(),
};

for (const [nombre, estado] of Object.entries(resultados)) {
  console.log(`[parche workers] ${nombre}: ${estado}`);
}
