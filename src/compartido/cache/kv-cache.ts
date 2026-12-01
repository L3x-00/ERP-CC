import { getCloudflareContext } from '@opennextjs/cloudflare/cloudflare-context';

/**
 * Caché de catálogos en Cloudflare KV.
 *
 * Los catálogos (`catalogo_materiales`, `catalogo_espesores`, procesos, grupos,
 * canales y áreas) son datos globales del negocio: no dependen del usuario ni de
 * sus permisos, así que se pueden compartir entre peticiones. La autorización
 * (`usuarios.activo`, `can()`, RLS) sigue resolviéndose en cada petición y no
 * pasa por aquí.
 *
 * Reglas de esta capa:
 * - Sin binding de KV (Next en Node, Vitest, `next start` del E2E) se lee
 *   directo de Supabase: el caché nunca es un requisito para funcionar.
 * - Un `cargador` que falla no escribe nada y propaga el error: no se cachean
 *   fallos.
 * - Toda mutación de catálogo borra las claves; el borrado no puede tumbar una
 *   escritura ya confirmada.
 *
 * Cloudflare KV publica los cambios de forma inmediata en la ubicación donde se
 * escriben y puede tardar hasta 60 s en el resto de la red. El ERP opera en una
 * sola planta (Tijuana): edición y consulta caen en el mismo punto de la red,
 * así que el cambio se ve al instante. El TTL acota cualquier desfase residual.
 */

/** Subconjunto de `KVNamespace` que usa la aplicación. */
export type AlmacenKV = {
  get(clave: string): Promise<string | null>;
  put(clave: string, valor: string, opciones?: { expirationTtl?: number }): Promise<void>;
  delete(clave: string): Promise<void>;
};

/** Vida máxima de una entrada; el borrado explícito llega antes en la práctica. */
export const TTL_CATALOGOS_SEGUNDOS = 300;

export type EntidadCatalogo =
  | 'materiales'
  | 'espesores'
  | 'procesos'
  | 'grupos-equipo'
  | 'grupos-planeados'
  | 'proximas-acciones'
  | 'canales'
  | 'areas-trabajo';

const ENTIDADES: readonly EntidadCatalogo[] = [
  'materiales',
  'espesores',
  'procesos',
  'grupos-equipo',
  'grupos-planeados',
  'proximas-acciones',
  'canales',
  'areas-trabajo',
];

const VARIANTES = ['todos', 'activos'] as const;

/**
 * Clave de una lectura de catálogo del módulo de Configuración. La variante
 * (`todos`/`activos`) forma parte de la clave: son resultados distintos.
 */
export function claveCatalogo(
  entidad: EntidadCatalogo,
  variante: (typeof VARIANTES)[number] = 'activos',
): string {
  return `catalogo:v1:lista:${entidad}:${variante}`;
}

/**
 * La ficha RFQ lee los cinco catálogos juntos y siempre activos, así que se
 * guardan como un solo valor: una lectura de KV en vez de cinco.
 */
export const CLAVE_RFQ = 'catalogo:v1:rfq:conjunto';

/** Todas las claves posibles; es la lista que borra la invalidación. */
export function clavesCatalogo(): string[] {
  return [
    ...ENTIDADES.flatMap((entidad) => VARIANTES.map((variante) => claveCatalogo(entidad, variante))),
    CLAVE_RFQ,
  ];
}

/**
 * Devuelve el almacén de KV si la petición corre en el Worker de Cloudflare.
 *
 * Se usa el contexto **síncrono**: fuera del Worker lanza y se regresa `null`
 * sin arrancar el proxy de wrangler (que en Node levanta miniflare y no aplica
 * ni a las pruebas ni al E2E).
 */
export function almacenKV(): AlmacenKV | null {
  try {
    const { env } = getCloudflareContext();
    const almacen = (env as CloudflareEnv).ERP_KV;
    return almacen ?? null;
  } catch {
    return null;
  }
}

/**
 * Lee de KV o ejecuta el `cargador` y guarda el resultado.
 *
 * @param clave clave ya construida con `claveCatalogo` o `CLAVE_RFQ`.
 * @param cargador lectura a Supabase que produce el valor.
 * @param ttl segundos de vida de la entrada.
 */
export async function conCacheKV<T>(
  clave: string,
  cargador: () => Promise<T>,
  ttl: number = TTL_CATALOGOS_SEGUNDOS,
): Promise<T> {
  const almacen = almacenKV();
  if (!almacen) return cargador();

  try {
    const guardado = await almacen.get(clave);
    if (guardado !== null) {
      console.info(`[KV] hit ${clave}`);
      return JSON.parse(guardado) as T;
    }
  } catch (error) {
    // Una entrada ilegible no debe romper la pantalla: se vuelve a leer.
    console.warn(`[KV] lectura fallida en ${clave}:`, error);
  }

  const valor = await cargador();
  console.info(`[KV] miss ${clave}`);

  try {
    await almacen.put(clave, JSON.stringify(valor), { expirationTtl: ttl });
  } catch (error) {
    console.warn(`[KV] escritura fallida en ${clave}:`, error);
  }

  return valor;
}

/**
 * Borra todas las entradas de catálogo. Se llama después de una mutación ya
 * confirmada; si KV falla se registra y se sigue (el TTL acota el desfase).
 */
export async function invalidarCatalogosEnCache(motivo: string): Promise<void> {
  const almacen = almacenKV();
  if (!almacen) return;

  const claves = clavesCatalogo();
  const resultados = await Promise.allSettled(claves.map((clave) => almacen.delete(clave)));
  const fallidas = resultados.filter((resultado) => resultado.status === 'rejected').length;
  if (fallidas > 0) {
    console.warn(`[KV] invalidadas ${claves.length - fallidas}/${claves.length} claves (${motivo})`);
    return;
  }
  console.info(`[KV] catálogos invalidados por ${motivo}`);
}
