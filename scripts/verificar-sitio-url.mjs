/**
 * Guarda del build de Cloudflare Workers.
 *
 * `NEXT_PUBLIC_SITIO_URL` se inlinea en el bundle: `.dev.vars` y los secrets
 * del Worker NO pueden corregirlo en runtime. Si falta, los correos de
 * mención salen sin enlace y nadie lo nota hasta que un usuario lo reporta.
 * Por eso los scripts `preview`/`deploy`/`upload` fallan antes de compilar.
 */

const valor = process.env.NEXT_PUBLIC_SITIO_URL?.trim();

if (!valor) {
  console.error('Falta NEXT_PUBLIC_SITIO_URL. Se inlinea en el build de Cloudflare;');
  console.error('exporta la URL pública final antes de `pnpm preview`/`deploy`/`upload`.');
  process.exit(1);
}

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

console.log(`NEXT_PUBLIC_SITIO_URL=${valor} (inlinada en el build)`);
