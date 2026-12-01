/**
 * Verifica que el HTML generado no arrastre ayudantes del empaquetador en
 * scripts inline (caso `__name is not defined`, ver H12 en
 * `docs/auditoria-reauditoria-fases-1-7-2026-11-30.md`).
 *
 * Se ejecuta después de `next build` / `opennextjs-cloudflare build`:
 *
 *   node scripts/ci/verificar-tema-inline.mjs
 *
 * Devuelve código 1 si encuentra `__name(` en cualquier HTML generado, porque
 * ese HTML rompe el tema en el navegador.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const raices = ['.next/server/app', '.open-next/server-functions/default/.next/server/app'];

function htmls(directorio, acc = []) {
  if (!existsSync(directorio)) return acc;
  for (const entrada of readdirSync(directorio, { withFileTypes: true })) {
    const ruta = join(directorio, entrada.name);
    if (entrada.isDirectory()) htmls(ruta, acc);
    else if (entrada.name.endsWith('.html')) acc.push(ruta);
  }
  return acc;
}

const archivos = raices.flatMap((raiz) => htmls(raiz));
if (archivos.length === 0) {
  console.error(
    'No hay HTML generado. Ejecuta el build antes de este verificador (o usa el guard unitario).',
  );
  process.exit(2);
}

const infractores = archivos.filter((ruta) => readFileSync(ruta, 'utf8').includes('__name('));

if (infractores.length > 0) {
  console.error(`HTML con __name( en ${infractores.length} archivo(s):`);
  for (const ruta of infractores.slice(0, 10)) console.error(`  ${ruta}`);
  process.exit(1);
}

console.log(`OK: ${archivos.length} HTML sin __name(.`);
