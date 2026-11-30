/**
 * Claves públicas (JWKS) del proyecto Supabase para verificar el JWT sin
 * preguntar al servidor de Auth en cada petición.
 *
 * El proyecto firma con ES256 (clave asimétrica), así que la firma se comprueba
 * en el propio Worker con WebCrypto. El cliente de Supabase es nuevo en cada
 * petición, así que su caché interna de claves nunca se reutiliza: esta caché a
 * nivel de módulo —que sí vive en el isolate— evita una descarga por request.
 *
 * Si la descarga falla y hay una copia anterior, se sigue usando y se espera un
 * margen corto antes de reintentar: una caída del endpoint no debe convertirse
 * en una descarga por petición.
 */

/** Vigencia de las claves descargadas. */
const VIGENCIA_MS = 10 * 60 * 1000;

/** Espera tras una descarga fallida antes de volver a intentarlo. */
const REINTENTO_MS = 30 * 1000;

/** Forma mínima de una clave pública del JWKS (la que consume `getClaims`). */
export type ClavePublicaJwk = {
  kty: 'EC' | 'RSA' | 'oct' | (string & {});
  key_ops: string[];
  alg?: string;
  kid?: string;
  [parametro: string]: unknown;
};

export type JwksProyecto = { keys: ClavePublicaJwk[] };

type CacheJwks = { url: string; claves: ClavePublicaJwk[]; expiraEn: number };

let cache: CacheJwks | null = null;
let enVuelo: Promise<JwksProyecto | null> | null = null;
/** Invalida resultados de descargas que ya no interesan (reinicio o cambio de URL). */
let generacion = 0;

/** Endpoint público del proyecto; no requiere apikey. */
function urlJwks(): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
}

/** Descarta lo que no sea una clave pública usable. */
function normalizarClaves(valor: unknown): ClavePublicaJwk[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .filter((clave): clave is ClavePublicaJwk => {
      if (typeof clave !== 'object' || clave === null) return false;
      const posible = clave as Record<string, unknown>;
      return typeof posible.kty === 'string' && typeof posible.kid === 'string';
    })
    .map((clave) => ({ ...clave, key_ops: clave.key_ops ?? ['verify'] }));
}

/** Copia anterior (aunque esté vencida) y margen de espera antes de reintentar. */
function usarCopiaAnterior(url: string): JwksProyecto | null {
  if (!cache || cache.url !== url) return null;
  cache = { ...cache, expiraEn: Date.now() + REINTENTO_MS };
  return { keys: cache.claves };
}

async function descargarJwks(url: string, miGeneracion: number): Promise<JwksProyecto | null> {
  try {
    const respuesta = await fetch(url, { headers: { accept: 'application/json' } });
    if (!respuesta.ok) return usarCopiaAnterior(url);
    const datos = (await respuesta.json()) as { keys?: unknown };
    const claves = normalizarClaves(datos.keys);
    if (claves.length === 0) return usarCopiaAnterior(url);
    if (miGeneracion !== generacion) return null;
    cache = { url, claves, expiraEn: Date.now() + VIGENCIA_MS };
    return { keys: claves };
  } catch {
    return usarCopiaAnterior(url);
  }
}

/**
 * Devuelve las claves públicas vigentes o `null` si no se pudieron obtener.
 * Nunca lanza: un fallo de red no debe tumbar el middleware.
 */
export async function obtenerJwksProyecto(): Promise<JwksProyecto | null> {
  const url = urlJwks();
  if (!url) return null;

  if (cache && cache.url === url && cache.expiraEn > Date.now()) {
    return { keys: cache.claves };
  }

  // Una sola descarga por isolate aunque lleguen peticiones en paralelo.
  enVuelo ??= descargarJwks(url, generacion).finally(() => {
    enVuelo = null;
  });
  return enVuelo;
}

/** Solo para pruebas: olvida las claves memorizadas y descarta descargas en vuelo. */
export function reiniciarJwksProyecto(): void {
  cache = null;
  enVuelo = null;
  generacion += 1;
}
