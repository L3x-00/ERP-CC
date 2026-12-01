/**
 * Guarda del build de Cloudflare Workers.
 *
 * Las variables `NEXT_PUBLIC_*` se inlinean en el bundle: `.dev.vars` y los
 * secrets del Worker NO pueden corregirlas en runtime. Si faltan, la app
 * responde 500 (Supabase sin URL/clave) o los correos salen sin enlace, y
 * nadie lo nota hasta que un usuario lo reporta. Por eso los scripts
 * `preview`/`deploy`/`upload` fallan antes de compilar.
 *
 * Carga `.env.local` de la raíz si existe (sin pisar variables ya exportadas),
 * porque este guard se ejecuta antes de que Next lea ese archivo.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function cargarEnvLocal() {
  const ruta = resolve(process.cwd(), '.env.local');
  if (!existsSync(ruta)) return;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#')) continue;
    const separador = limpia.indexOf('=');
    if (separador <= 0) continue;
    const clave = limpia.slice(0, separador).trim();
    if ((process.env[clave] ?? '') !== '') continue;
    let valor = limpia.slice(separador + 1).trim();
    if (
      (valor.startsWith('"') && valor.endsWith('"'))
      || (valor.startsWith("'") && valor.endsWith("'"))
    ) {
      valor = valor.slice(1, -1);
    }
    process.env[clave] = valor;
  }
}

cargarEnvLocal();

const requeridas = [
  'NEXT_PUBLIC_SITIO_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
];
const faltantes = requeridas.filter((clave) => (process.env[clave] ?? '').trim() === '');
if (faltantes.length > 0) {
  console.error(`Faltan variables para el build de Cloudflare: ${faltantes.join(', ')}.`);
  console.error('Crea .env.local en la raíz del proyecto o expórtalas antes de');
  console.error('`pnpm preview`/`deploy`/`upload`. Se inlinean en el bundle.');
  process.exit(1);
}

const valor = process.env.NEXT_PUBLIC_SITIO_URL.trim();

let url;
try {
  url = new URL(valor);
} catch {
  console.error(`NEXT_PUBLIC_SITIO_URL no es una URL válida: ${valor}`);
  process.exit(1);
}

const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
if (!local && url.protocol !== 'https:') {
  console.error(`NEXT_PUBLIC_SITIO_URL debe usar https en producción: ${valor}`);
  process.exit(1);
}

if (url.hostname.endsWith('.vercel.app')) {
  console.error(`NEXT_PUBLIC_SITIO_URL apunta a Vercel, plataforma retirada: ${valor}`);
  console.error('Usa el dominio de Cloudflare Workers antes de desplegar.');
  process.exit(1);
}

console.log(`NEXT_PUBLIC_SITIO_URL=${valor} (inlinada en el build)`);
console.log('NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY presentes.');
