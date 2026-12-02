import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import {
  COLUMNAS_RECURSO_PLANEACION_OPERATIVO,
  type FilaRecursoPlaneacionOperativo,
} from '@/modulos/planeacion/tipos/indice';

type FilaGrupoEquipo = Pick<
  Database['public']['Tables']['grupos_equipo']['Row'],
  'id' | 'nombre'
>;

type FilaProcesoCatalogo = Pick<
  Database['public']['Tables']['catalogo_procesos']['Row'],
  'codigo' | 'nombre' | 'grupo_equipo_id'
>;

/** Resultado normalizado: cada servicio decide si lanza, degrada o ignora. */
export interface LecturaCatalogoPlaneacion<T> {
  data: T[];
  error: string | null;
}

function normalizar<T>(
  data: T[] | null,
  error: { message: string } | null,
): LecturaCatalogoPlaneacion<T> {
  return { data: data ?? [], error: error ? error.message : null };
}

/**
 * Catálogos de Planeación compartidos por calendario, bolsa y compatibilidad.
 *
 * Cada lector se memoiza con `cache()` de React para que una misma petición
 * haga una sola consulta por variante, aunque varios servicios la necesiten.
 * `cache()` indexa por **identidad de argumentos** (CUELLOS §93), así que hay
 * que pasarle la MISMA instancia de cliente creada una vez por petición
 * (`page.tsx` la crea y la comparte). Con un cliente nuevo no deduplica: el
 * comportamiento es el actual, sin regresión, pero sin ahorro.
 *
 * Los lectores devuelven filas crudas y no lanzan: el calendario lanza si
 * faltan recursos, la bolsa lanza si falla esa misma lectura y ambos degradan
 * ante un fallo de grupos o procesos, como antes.
 */
export const obtenerGruposEquipoPlaneacionServicio = cache(
  async (cliente: SupabaseClient<Database>): Promise<LecturaCatalogoPlaneacion<FilaGrupoEquipo>> => {
    const respuesta = await cliente.from('grupos_equipo').select('id, nombre');
    return normalizar(respuesta.data as FilaGrupoEquipo[] | null, respuesta.error);
  },
);

export const obtenerCatalogoProcesosPlaneacionServicio = cache(
  async (
    cliente: SupabaseClient<Database>,
  ): Promise<LecturaCatalogoPlaneacion<FilaProcesoCatalogo>> => {
    const respuesta = await cliente
      .from('catalogo_procesos')
      .select('codigo, nombre, grupo_equipo_id');
    return normalizar(respuesta.data as FilaProcesoCatalogo[] | null, respuesta.error);
  },
);

/**
 * Recursos activos con la proyección operativa completa. La consumen el
 * calendario (mapea a `RecursoPlaneacion`) y la bolsa (usa solo `id`, `codigo`
 * y `grupo_equipo_id`). Compatibilidad **no** la usa: necesita también los
 * recursos inactivos para resolver el grupo de una máquina ya asignada, así
 * que conserva su propia lectura sin filtro `activo`.
 */
export const obtenerRecursosActivosPlaneacionServicio = cache(
  async (
    cliente: SupabaseClient<Database>,
  ): Promise<LecturaCatalogoPlaneacion<FilaRecursoPlaneacionOperativo>> => {
    const respuesta = await cliente
      .from('recursos_planeacion')
      .select(COLUMNAS_RECURSO_PLANEACION_OPERATIVO)
      .eq('activo', true)
      .order('codigo');
    return normalizar(
      respuesta.data as FilaRecursoPlaneacionOperativo[] | null,
      respuesta.error,
    );
  },
);
