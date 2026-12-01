import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import { calcularUtilidadSobreCosto } from '@/modulos/propuestas/servicios/calcular-totales-propuesta';
import {
  filaAAccionRevisionPropuesta,
  filaACostoRevisionPropuesta,
  filaAEventoRevisionPropuesta,
  filaAItemPropuesta,
  filaAPdfRevisionPropuesta,
  filaAPropuesta,
  filaARevisionPropuesta,
  filaARuteoPropuesta,
  type AccionRevisionPropuesta,
  type CostoRevisionPropuesta,
  type EventoRevisionPropuesta,
  type MonedaPropuesta,
  type PdfRevisionPropuesta,
  type Propuesta,
  type PropuestaItem,
  type RevisionPropuesta,
  type RuteoItemPropuesta,
  type TotalesPropuesta,
} from '@/modulos/propuestas/tipos/indice';

/** Propuesta con sus revisiones y el detalle de cada revisión. */
export type PropuestaDetallada = {
  propuesta: Propuesta;
  revisiones: RevisionPropuesta[];
  items: PropuestaItem[];
  ruteo: RuteoItemPropuesta[];
  costos: CostoRevisionPropuesta[];
  acciones: AccionRevisionPropuesta[];
  eventos: EventoRevisionPropuesta[];
};

/**
 * Carga una propuesta completa (cabecera, revisiones, ítems, ruteo, costos,
 * acciones y eventos). El alcance lo impone la RLS de lectura
 * (`propuesta_vista` Y dueño del RFQ O `ver_pipeline_equipo`).
 *
 * @throws Error si la consulta de la cabecera falla por otro motivo.
 */
export async function obtenerPropuestaPorId(
  cliente: SupabaseClient<Database>,
  propuestaId: string,
): Promise<PropuestaDetallada | null> {
  const { data: fila, error } = await cliente
    .from('propuestas')
    .select(
      'id, rfq_id, cliente_id, folio_cnc, estado, revision_vigente_id, accepted_revision_id, responsable_id, creado_por, creado_en, actualizado_en',
    )
    .eq('id', propuestaId)
    .maybeSingle();

  if (error) {
    throw new Error('No se pudo cargar la propuesta');
  }
  if (!fila) {
    return null;
  }

  const { data: filasRevisiones } = await cliente
    .from('propuesta_revisiones')
    .select(
      'id, propuesta_id, letra, folio_revision, estado, motivo_creacion, snapshot_cabecera, requiere_revision_ruteo, requiere_revision_costeo, canal_envio, destino_envio, enviado_en, enviado_por, validada_en, validada_por, creado_por, creado_en, actualizado_en',
    )
    .eq('propuesta_id', propuestaId)
    .order('letra', { ascending: true });
  const revisiones = (filasRevisiones ?? []).map(filaARevisionPropuesta);
  const idsRevisiones = revisiones.map((revision) => revision.id);

  if (idsRevisiones.length === 0) {
    return {
      propuesta: filaAPropuesta(fila),
      revisiones: [],
      items: [],
      ruteo: [],
      costos: [],
      acciones: [],
      eventos: [],
    };
  }

  const [{ data: filasItems }, { data: filasCostos }, { data: filasAcciones }, { data: filasEventos }] =
    await Promise.all([
      cliente
        .from('propuesta_items')
        .select(
          'id, revision_id, revision_origen_id, rfq_item_id, codigo, descripcion, cantidad, material_id, espesor_id, acabado, notas, precio_unitario, es_descuento, activo, creado_en, actualizado_en',
        )
        .in('revision_id', idsRevisiones)
        .order('codigo', { ascending: true }),
      cliente
        .from('propuesta_revision_costos')
        .select('id, revision_id, item_id, categoria, monto, nota, creado_en')
        .in('revision_id', idsRevisiones),
      cliente
        .from('propuesta_revision_acciones')
        .select(
          'id, revision_id, codigo, texto_otro, fecha, responsable_id, canal, nota, creado_por, creado_en',
        )
        .in('revision_id', idsRevisiones)
        .order('creado_en', { ascending: false }),
      cliente
        .from('propuesta_revision_eventos')
        .select(
          'id, revision_id, estado_anterior, estado_nuevo, accion, motivo, canal, destino, actor_id, correlation_id, creado_en',
        )
        .in('revision_id', idsRevisiones)
        .order('creado_en', { ascending: false }),
    ]);

  const items = (filasItems ?? []).map(filaAItemPropuesta);
  const idsItems = items.map((item) => item.id);
  let ruteo: RuteoItemPropuesta[] = [];
  if (idsItems.length > 0) {
    const { data: filasRuteo } = await cliente
      .from('propuesta_item_ruteo')
      .select(
        'id, item_id, secuencia, proceso_id, grupo_equipo_id, grupo_planeado_id, setup_horas, run_horas, total_horas, requiere_revision, recurso_id, tarifa_hora, tarifa_moneda, tarifa_fuente, tarifa_origen, costo_setup, costo_run, costo_total, costeado_en',
      )
      .in('item_id', idsItems)
      .order('secuencia', { ascending: true });
    ruteo = (filasRuteo ?? []).map(filaARuteoPropuesta);
  }

  return {
    propuesta: filaAPropuesta(fila),
    revisiones,
    items,
    ruteo,
    costos: (filasCostos ?? []).map(filaACostoRevisionPropuesta),
    acciones: (filasAcciones ?? []).map(filaAAccionRevisionPropuesta),
    eventos: (filasEventos ?? []).map(filaAEventoRevisionPropuesta),
  };
}

/**
 * Archivo vinculado a la propuesta (propio, heredado del RFQ o por ítem),
 * vigente o histórico. El linaje de versiones se identifica por
 * `entidad + entidadId + temaCodigo + nombreErp` (DC-04).
 */
export type ArchivoPropuesta = {
  id: string;
  entidad: string;
  entidadId: string;
  temaCodigo: string | null;
  nombreOriginal: string;
  nombreErp: string | null;
  rutaStorage: string;
  bucket: string;
  mime: string;
  tamanoBytes: number;
  version: number;
  vigente: boolean;
  reemplazaA: string | null;
  retiradoEn: string | null;
  retiradoPor: string | null;
  creadoEn: string;
};

/**
 * Carga los archivos visibles de la propuesta: propios, heredados y por ítem,
 * incluidas las versiones no vigentes (CLI-06). La vista principal excluye los
 * retirados (obs. cliente 6): `retirado_en IS NULL`; las filas retiradas se
 * conservan en base como historial y auditoría.
 */
export async function obtenerArchivosDePropuesta(
  cliente: SupabaseClient<Database>,
  entrada: {
    revisionIds: readonly string[];
    itemIds: readonly string[];
    rfqId: string;
    rfqItemIds: readonly string[];
  },
): Promise<ArchivoPropuesta[]> {
  const filtros: string[] = [];
  if (entrada.revisionIds.length > 0) {
    filtros.push(`and(entidad.eq.propuesta_revision,entidad_id.in.(${entrada.revisionIds.join(',')}))`);
  }
  if (entrada.itemIds.length > 0) {
    filtros.push(`and(entidad.eq.propuesta_item,entidad_id.in.(${entrada.itemIds.join(',')}))`);
  }
  filtros.push(`and(entidad.eq.rfq,entidad_id.eq.${entrada.rfqId})`);
  if (entrada.rfqItemIds.length > 0) {
    filtros.push(`and(entidad.eq.rfq_item,entidad_id.in.(${entrada.rfqItemIds.join(',')}))`);
  }

  const { data, error } = await cliente
    .from('archivos')
    .select(
      'id, entidad, entidad_id, tema_codigo, nombre_original, nombre_erp, ruta_storage, bucket, mime, tamano_bytes, version, vigente, reemplaza_a, retirado_en, retirado_por, creado_en',
    )
    .or(filtros.join(','))
    .is('retirado_en', null)
    .order('creado_en', { ascending: false });
  if (error) {
    console.error('[PROPUESTAS] No se pudieron cargar los archivos:', error.message);
    return [];
  }

  return (data ?? []).map((fila) => ({
    id: fila.id,
    entidad: fila.entidad,
    entidadId: fila.entidad_id,
    temaCodigo: fila.tema_codigo,
    nombreOriginal: fila.nombre_original,
    nombreErp: fila.nombre_erp,
    rutaStorage: fila.ruta_storage,
    bucket: fila.bucket,
    mime: fila.mime,
    tamanoBytes: Number(fila.tamano_bytes),
    version: fila.version,
    vigente: fila.vigente,
    reemplazaA: fila.reemplaza_a,
    retiradoEn: fila.retirado_en,
    retiradoPor: fila.retirado_por,
    creadoEn: fila.creado_en,
  }));
}

/** IDs de los ítems del RFQ (para resolver archivos heredados por ítem). */
export async function obtenerIdsItemsRfq(
  cliente: SupabaseClient<Database>,
  rfqId: string,
): Promise<string[]> {
  const { data } = await cliente.from('rfq_items').select('id').eq('rfq_id', rfqId);
  return (data ?? []).map((fila) => fila.id);
}

/**
 * Canal capturado en el RFQ de origen (código del catálogo y, para «Otro», su
 * detalle). Sirve para prellenar el canal al validar la propuesta; un fallo de
 * lectura o un RFQ sin canal devuelve null y el campo queda para elegir a mano.
 */
export async function obtenerCanalRfq(
  cliente: SupabaseClient<Database>,
  rfqId: string,
): Promise<{ canal: string; canalDetalle: string | null } | null> {
  const { data, error } = await cliente
    .from('pipeline')
    .select('canal, canal_detalle')
    .eq('id', rfqId)
    .maybeSingle();
  if (error) {
    console.error('[PROPUESTAS] No se pudo leer el canal del RFQ:', error.message);
    return null;
  }
  const canal = data?.canal?.trim();
  if (!canal) return null;
  return { canal, canalDetalle: data?.canal_detalle?.trim() || null };
}

/**
 * Fecha requerida por el cliente y plazo comercial del RFQ de origen. Son solo
 * referencia al confirmar la fecha compromiso al aceptar; un fallo de lectura o
 * un RFQ sin ninguno de los dos devuelve null y la ficha no muestra el aviso.
 */
export async function obtenerFechasRfq(
  cliente: SupabaseClient<Database>,
  rfqId: string,
): Promise<{ fechaRequerida: string | null; plazoComercial: string | null } | null> {
  const { data, error } = await cliente
    .from('pipeline')
    .select('fecha_requerida, plazo_comercial')
    .eq('id', rfqId)
    .maybeSingle();
  if (error) {
    console.error('[PROPUESTAS] No se pudieron leer las fechas del RFQ:', error.message);
    return null;
  }
  const fechaRequerida = data?.fecha_requerida?.slice(0, 10) || null;
  const plazoComercial = data?.plazo_comercial?.trim() || null;
  if (!fechaRequerida && !plazoComercial) return null;
  return { fechaRequerida, plazoComercial };
}

/** PDFs registrados (vigentes e históricos) de las revisiones indicadas. */
export async function obtenerPdfsDeRevisiones(
  cliente: SupabaseClient<Database>,
  revisionIds: readonly string[],
): Promise<PdfRevisionPropuesta[]> {
  if (revisionIds.length === 0) return [];
  const { data, error } = await cliente
    .from('propuesta_pdfs')
    .select(
      'id, revision_id, archivo_id, contenido_hash, version, reemplaza_a, vigente, generado_por, creado_en',
    )
    .in('revision_id', [...revisionIds])
    .order('version', { ascending: false });
  if (error) {
    console.error('[PROPUESTAS] No se pudieron cargar los PDFs:', error.message);
    return [];
  }
  return (data ?? []).map(filaAPdfRevisionPropuesta);
}

/** Lee los totales calculados por SQL (misma semántica que el espejo TS). */
export async function obtenerTotalesRevision(
  cliente: SupabaseClient<Database>,
  revisionId: string,
  utilidadObjetivoPorcentaje?: number,
): Promise<TotalesPropuesta | null> {
  const { data, error } = await cliente.rpc('calcular_totales_revision', {
    p_revision_id: revisionId,
  });
  if (error || data === null || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const bruto = data as Record<string, unknown>;
  const numero = (clave: string): number => {
    const valor = bruto[clave];
    return typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
  };
  const subtotal = numero('subtotal');
  const costoTotal = numero('costoTotal');

  return {
    bruto: numero('bruto'),
    descuento: numero('descuento'),
    subtotal,
    ivaPorcentaje: numero('ivaPorcentaje'),
    iva: numero('iva'),
    total: numero('total'),
    costoManual: numero('costoManual'),
    costoRuteo: numero('costoRuteo'),
    costoTotal,
    // El SQL no calcula la utilidad sobre costo: se deriva aquí de subtotal y costo.
    ...calcularUtilidadSobreCosto({
      subtotal,
      costo: costoTotal,
      ...(utilidadObjetivoPorcentaje !== undefined ? { utilidadObjetivoPorcentaje } : {}),
    }),
    moneda: (bruto.moneda === 'USD' ? 'USD' : 'MXN') as MonedaPropuesta,
  };
}
