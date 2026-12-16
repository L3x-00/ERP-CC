import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import {
  COLUMNAS_RECURSO_PLANEACION_OPERATIVO,
  ESTADOS_PLANEACION,
  filaACargaCapacidadDiaria,
  filaAProgramacionAreaConOperacion,
  filaARecursoPlaneacion,
  type AsignacionOperadorPlaneacion,
  type CargaCapacidadDiaria,
  type CompromisoPlaneacion,
  type EstadoPlaneacion,
  type FilaProgramacionAreaConOperacion,
  type ProgramacionArea,
  type RecursoPlaneacion,
  type TurnoPlaneacion,
} from '@/modulos/planeacion/tipos/indice';
import type {
  CambiarModoPreparacionInput,
  ProgramarMultidiaInput,
  ProgramarOrdenInput,
} from '@/modulos/planeacion/validaciones/planeacion';
import type { SolicitudProgramacionOperador } from '@/modulos/planeacion/componentes/operacion-planeacion';
import {
  obtenerGruposEquipoPlaneacionServicio,
  obtenerRecursosActivosPlaneacionServicio,
} from '@/modulos/planeacion/servicios/catalogos-planeacion-servicio';

export type CodigoErrorPlaneacion =
  | 'asignaciones_no_disponibles'
  | 'disponibilidad_no_verificable'
  | 'programacion_invalida'
  | 'reprogramacion_invalida'
  | 'preparacion_invalida'
  | 'programacion_inexistente'
  | 'programacion_conflicto'
  | 'programacion_no_reprogramable'
  | 'sesion_activa_en_programacion'
  | 'programacion_duplicada'
  | 'orden_partida_inconsistente'
  | 'partida_inexistente'
  | 'recurso_inexistente'
  | 'recurso_inactivo'
  | 'recurso_ocupado'
  | 'recurso_incompatible'
  | 'capacidad_no_disponible'
  | 'capacidad_insuficiente'
  | 'sin_permiso_planeacion'
  | 'motivo_reprogramacion_requerido'
  | 'meta_proceso_no_corresponde'
  | 'proceso_previo_sin_piezas'
  | 'transicion_preparacion_no_permitida'
  | 'programacion_continuacion_no_operable'
  | 'rango_fechas_invalido'
  | 'desconocido';

export class ErrorPlaneacion extends Error {
  constructor(
    public readonly codigo: CodigoErrorPlaneacion,
    mensaje?: string,
  ) {
    super(mensaje ?? codigo);
    this.name = 'ErrorPlaneacion';
  }
}

export type ProgramacionActualizada = {
  id: string;
  estadoPlaneacion: EstadoPlaneacion;
  actualizadoEn: string;
};

export type ReprogramarPartidaRecursoEntrada = {
  programacionId: string;
  recursoId: string;
  fechaProgramada: string;
  turno: TurnoPlaneacion;
  horasEstimadas: number;
  ordenPrioridad: number;
  motivo: string;
  actualizadoEnEsperado: string;
  actorId: string;
  correlationId: string;
};

export type ProgramarPartidaRecursoEntrada = ProgramarOrdenInput & {
  actorId: string;
  correlationId: string;
};

export type ProgramarMultidiaEntrada = ProgramarMultidiaInput & {
  actorId: string;
  correlationId: string;
};

export type LiberarPreparacionEntrada = {
  programacionId: string;
  actualizadoEnEsperado: string;
  actorId: string;
  correlationId: string;
};

export type FiltrosCalendarioPlaneacion = {
  fechaInicio: string;
  fechaFin: string;
  recursoId?: string;
  estados?: readonly EstadoPlaneacion[];
};

/** Proyección de calendario: una sola lectura de recursos, carga y programaciones. */
export type DatosCalendarioPlaneacion = {
  recursos: RecursoPlaneacion[];
  cargas: CargaCapacidadDiaria[];
  programaciones: ProgramacionArea[];
  /** Propuestas aceptadas (CONFIRMADA) aún sin programación, por fecha prometida. */
  compromisos: CompromisoPlaneacion[];
};

function codigoDesdeMensaje(mensaje: string): CodigoErrorPlaneacion {
  const codigos: readonly CodigoErrorPlaneacion[] = [
    'programacion_invalida',
    'reprogramacion_invalida',
    'preparacion_invalida',
    'programacion_inexistente',
    'programacion_conflicto',
    'programacion_no_reprogramable',
    'sesion_activa_en_programacion',
    'programacion_duplicada',
    'orden_partida_inconsistente',
    'partida_inexistente',
    'recurso_inexistente',
    'recurso_inactivo',
    'recurso_ocupado',
    'recurso_incompatible',
    'capacidad_no_disponible',
    'capacidad_insuficiente',
    'sin_permiso_planeacion',
    'motivo_reprogramacion_requerido',
    'meta_proceso_no_corresponde',
    'proceso_previo_sin_piezas',
    'transicion_preparacion_no_permitida',
    'programacion_continuacion_no_operable',
    'rango_fechas_invalido',
  ];

  return codigos.find((codigo) => mensaje.includes(codigo)) ?? 'desconocido';
}

function lanzarErrorPlaneacion(mensaje: string | undefined): never {
  throw new ErrorPlaneacion(codigoDesdeMensaje(mensaje ?? ''), mensaje);
}

function estadoPlaneacionDeBase(estado: string): EstadoPlaneacion {
  if (!ESTADOS_PLANEACION.includes(estado as EstadoPlaneacion)) {
    throw new ErrorPlaneacion('desconocido', 'Estado de Planeación inválido devuelto por la base de datos');
  }

  return estado as EstadoPlaneacion;
}

function programacionActualizadaDesdeRpc(fila: {
  id: string;
  estado_planeacion: string;
  actualizado_en: string;
} | null): ProgramacionActualizada {
  if (!fila?.id || !fila.actualizado_en) {
    throw new ErrorPlaneacion('desconocido');
  }

  return {
    id: fila.id,
    estadoPlaneacion: estadoPlaneacionDeBase(fila.estado_planeacion),
    actualizadoEn: fila.actualizado_en,
  };
}

/** C22: lee la solicitud del operador con service_role (tabla sin SELECT para authenticated). */
export async function obtenerSolicitudProgramacionServicio(
  admin: SupabaseClient<Database>,
  reclamoId: string,
): Promise<SolicitudProgramacionOperador | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(reclamoId)) {
    return null;
  }
  const { data: reclamo, error } = await admin
    .from('reclamos_proceso_operador')
    .select('id, partida_id, meta_proceso_id, operador_id, fecha, turno, horas_estimadas')
    .eq('id', reclamoId)
    .eq('estado', 'activo')
    .maybeSingle();
  if (error || !reclamo) {
    if (error) console.error('[PLANEACION] No se pudo cargar la solicitud:', error.message);
    return null;
  }
  const { data: operador } = await admin
    .from('usuarios')
    .select('nombre_completo')
    .eq('id', reclamo.operador_id)
    .maybeSingle();
  let consulta = admin
    .from('programacion_areas')
    .select('id')
    .eq('partida_id', reclamo.partida_id)
    .in('estado_planeacion', ['programada', 'en_preparacion', 'en_proceso', 'bloqueada']);
  consulta = reclamo.meta_proceso_id
    ? consulta.eq('meta_proceso_id', reclamo.meta_proceso_id)
    : consulta.is('meta_proceso_id', null);
  const { data: fila } = await consulta.limit(1).maybeSingle();
  return {
    reclamoId: reclamo.id,
    partidaId: reclamo.partida_id,
    metaProcesoId: reclamo.meta_proceso_id,
    operadorNombre: operador?.nombre_completo ?? 'Un operador',
    fecha: reclamo.fecha,
    turno: reclamo.turno,
    horas: Number(reclamo.horas_estimadas),
    yaProgramada: Boolean(fila),
  };
}

/** Proyección de reservas creadas por reasignación, para Planeación y Producción. */
export async function obtenerAsignacionesPlaneacionServicio(
  admin: SupabaseClient<Database>,
): Promise<Map<string, AsignacionOperadorPlaneacion>> {
  const { data: reclamos, error } = await admin
    .from('reclamos_proceso_operador')
    .select('id, orden_id, partida_id, meta_proceso_id, operador_id, fecha, turno, horas_estimadas, programacion_id, reasignacion_correlation_id')
    .eq('estado', 'activo')
    .not('reasignacion_correlation_id', 'is', null);
  if (error) throw new ErrorPlaneacion('asignaciones_no_disponibles', error.message);
  const resultado = new Map<string, AsignacionOperadorPlaneacion>();
  const filas = reclamos ?? [];
  if (filas.length === 0) return resultado;

  const idsPartidas = [...new Set(filas.map((fila) => fila.partida_id))];
  const idsOperadores = [...new Set(filas.map((fila) => fila.operador_id))];
  const [partidas, usuarios] = await Promise.all([
    admin.from('partidas_orden_produccion')
      .select('id, orden_id, reasignada_en, area_trabajo_codigo')
      .in('id', idsPartidas),
    admin.from('usuarios').select('id, nombre_completo, email').in('id', idsOperadores),
  ]);
  if (partidas.error || usuarios.error) {
    throw new ErrorPlaneacion('asignaciones_no_disponibles', 'No se pudieron cargar las asignaciones');
  }
  const partidaPorId = new Map((partidas.data ?? []).map((fila) => [fila.id, fila]));
  const nombrePorId = new Map((usuarios.data ?? []).map((fila) => [
    fila.id, fila.nombre_completo ?? fila.email,
  ]));

  for (const fila of filas) {
    const partida = partidaPorId.get(fila.partida_id);
    if (!partida?.reasignada_en) continue;
    const programacionId = fila.programacion_id;
    const materializable = fila.meta_proceso_id !== null;
    resultado.set(fila.partida_id, {
      reclamoId: fila.id,
      partidaId: fila.partida_id,
      ordenId: fila.orden_id,
      metaProcesoId: fila.meta_proceso_id,
      operadorId: fila.operador_id,
      operadorNombre: nombrePorId.get(fila.operador_id) ?? 'el operador asignado',
      reasignadaEn: partida.reasignada_en,
      correlationId: fila.reasignacion_correlation_id!,
      fecha: fila.fecha,
      turno: fila.turno,
      horas: Number(fila.horas_estimadas),
      programacionId,
      materializable,
      motivo: materializable ? null : 'La partida no tiene operación capturada para programar.',
    });
  }
  return resultado;
}

/** PLAN-1: bloquea programar una operación posterior sin piezas del previo. */
async function validarPiezasPreviasPlaneacion(
  admin: SupabaseClient<Database>,
  metaProcesoId: string | null | undefined,
): Promise<void> {
  if (!metaProcesoId) return;
  const { data, error } = await admin.rpc('obtener_piezas_disponibles_proceso', {
    p_meta_proceso_id: metaProcesoId,
  });
  if (error) {
    throw new ErrorPlaneacion(
      'disponibilidad_no_verificable',
      'No se pudo verificar si hay piezas del proceso anterior. Reintenta antes de programar.',
    );
  }
  const info = (data ?? {}) as { secuencia?: number; nombre?: string | null; disponibles?: number | null };
  if ((Number(info.secuencia) || 1) <= 1) return;
  if (!Number.isFinite(info.disponibles ?? null) || Number(info.disponibles) > 0) return;
  throw new ErrorPlaneacion(
    'proceso_previo_sin_piezas',
    `No hay piezas terminadas por ${info.nombre ?? 'el proceso anterior'}. Programa y produce primero esa operación o espera a que libere piezas; así esta no se bloqueará al iniciar`,
  );
}

/** Disponibilidad de piezas por operación, calculada con service_role. */
export interface DisponibilidadOperacionPlaneacion {
  disponibles: number | null;
  error: boolean;
}

/**
 * Expone al formulario la misma regla que valida el servicio al guardar.
 *
 * Se consulta en una sola RPC por lote: con una llamada por operación la
 * pantalla rebasaba el límite de 50 subpeticiones por invocación de Cloudflare
 * Workers y no cargaba en producción (ver errores.md, caso 25).
 */
export async function obtenerDisponibilidadOperacionesServicio(
  admin: SupabaseClient<Database>,
  metaProcesoIds: readonly string[],
): Promise<Map<string, DisponibilidadOperacionPlaneacion>> {
  const ids = [
    ...new Set(
      metaProcesoIds.filter(
        (metaProcesoId): metaProcesoId is string =>
          typeof metaProcesoId === 'string' && metaProcesoId.length > 0,
      ),
    ),
  ];
  if (ids.length === 0) return new Map();

  const { data, error } = await admin.rpc('obtener_piezas_disponibles_procesos', {
    p_meta_proceso_ids: ids,
  });
  const resultado = new Map<string, DisponibilidadOperacionPlaneacion>();
  if (error) {
    // Un solo lote: si la llamada falla no hay dato para ninguna meta, así que
    // todas quedan en fallo cerrado (antes solo caía la que fallaba).
    for (const metaProcesoId of ids) {
      resultado.set(metaProcesoId, { disponibles: null, error: true });
    }
    return resultado;
  }

  const disponiblesPorMeta = new Map<string, number | null>(
    (data ?? []).map((fila) => {
      const disponibles = fila.disponibles === null ? null : Number(fila.disponibles);
      return [
        String(fila.meta_proceso_id),
        disponibles !== null && Number.isFinite(disponibles) ? disponibles : null,
      ];
    }),
  );
  for (const metaProcesoId of ids) {
    if (!disponiblesPorMeta.has(metaProcesoId)) {
      resultado.set(metaProcesoId, { disponibles: null, error: true });
      continue;
    }
    resultado.set(metaProcesoId, {
      disponibles: disponiblesPorMeta.get(metaProcesoId) ?? null,
      error: false,
    });
  }
  return resultado;
}

/** Programa una partida mediante la RPC que bloquea capacidad dentro de PostgreSQL. */
export async function programarPartidaRecursoServicio(
  admin: SupabaseClient<Database>,
  entrada: ProgramarPartidaRecursoEntrada,
): Promise<ProgramacionActualizada> {
  await validarPiezasPreviasPlaneacion(admin, entrada.metaProcesoId);
  const { data, error } = await admin.rpc('programar_partida_recurso_auditada', {
    p_orden_id: entrada.ordenId,
    p_partida_id: entrada.partidaId,
    p_recurso_id: entrada.recursoId,
    p_secuencia: entrada.secuencia ?? null,
    p_fecha_programada: entrada.fechaProgramada,
    p_turno: entrada.turno,
    p_horas_estimadas: entrada.horasEstimadas,
    p_orden_prioridad: entrada.ordenPrioridad,
    p_actor_id: entrada.actorId,
    p_correlation_id: entrada.correlationId,
    p_meta_proceso_id: entrada.metaProcesoId ?? null,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return programacionActualizadaDesdeRpc(data?.[0] ?? null);
}

/**
 * C16: programa una operación repartida en varios días. La RPC valida la
 * capacidad de cada jornada y crea la fila principal más sus continuaciones.
 */
export async function programarOperacionMultidiaServicio(
  admin: SupabaseClient<Database>,
  entrada: ProgramarMultidiaEntrada,
): Promise<ProgramacionActualizada> {
  await validarPiezasPreviasPlaneacion(admin, entrada.metaProcesoId);
  const { data, error } = await admin.rpc('programar_operacion_multidia_auditada', {
    p_orden_id: entrada.ordenId,
    p_partida_id: entrada.partidaId,
    p_recurso_id: entrada.recursoId,
    p_turno: entrada.turno,
    p_dias: entrada.dias,
    p_orden_prioridad: entrada.ordenPrioridad,
    p_actor_id: entrada.actorId,
    p_correlation_id: entrada.correlationId,
    p_meta_proceso_id: entrada.metaProcesoId,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return programacionActualizadaDesdeRpc(data?.[0] ?? null);
}

/** Reprograma con compare-and-set para no sobrescribir una pantalla obsoleta. */
export async function reprogramarPartidaRecursoServicio(
  admin: SupabaseClient<Database>,
  entrada: ReprogramarPartidaRecursoEntrada,
): Promise<ProgramacionActualizada> {
  const { data: programacion } = await admin
    .from('programacion_areas')
    .select('meta_proceso_id')
    .eq('id', entrada.programacionId)
    .maybeSingle();
  await validarPiezasPreviasPlaneacion(admin, programacion?.meta_proceso_id);
  const { data, error } = await admin.rpc('reprogramar_partida_recurso_auditada', {
    p_programacion_id: entrada.programacionId,
    p_recurso_id: entrada.recursoId,
    p_fecha_programada: entrada.fechaProgramada,
    p_turno: entrada.turno,
    p_horas_estimadas: entrada.horasEstimadas,
    p_orden_prioridad: entrada.ordenPrioridad,
    p_actualizado_en_esperado: entrada.actualizadoEnEsperado,
    p_motivo: entrada.motivo,
    p_actor_id: entrada.actorId,
    p_correlation_id: entrada.correlationId,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return programacionActualizadaDesdeRpc(data?.[0] ?? null);
}

/** Activa preparación; no acepta un actor controlado por el navegador. */
export async function activarModoPreparacionServicio(
  admin: SupabaseClient<Database>,
  entrada: Pick<CambiarModoPreparacionInput, 'programacionId' | 'actualizadoEnEsperado'>,
): Promise<ProgramacionActualizada> {
  const { data, error } = await admin.rpc('activar_modo_preparacion', {
    p_programacion_id: entrada.programacionId,
    p_actualizado_en_esperado: entrada.actualizadoEnEsperado,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return programacionActualizadaDesdeRpc(data?.[0] ?? null);
}

/** Libera una preparación atrasada que nunca inició sesión, con CAS y auditoría. */
export async function liberarPreparacionPlaneacionServicio(
  admin: SupabaseClient<Database>,
  entrada: LiberarPreparacionEntrada,
): Promise<ProgramacionActualizada> {
  const { data, error } = await admin.rpc('liberar_preparacion_planeacion_auditada', {
    p_programacion_id: entrada.programacionId,
    p_actualizado_en_esperado: entrada.actualizadoEnEsperado,
    p_actor_id: entrada.actorId,
    p_correlation_id: entrada.correlationId,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return programacionActualizadaDesdeRpc(data?.[0] ?? null);
}

/**
 * Consulta capacidad efectiva calculada en Postgres. La función devuelve todos
 * los turnos configurados del rango, incluso cuando aún no tienen programación.
 */
export async function obtenerCargaCapacidadDiariaServicio(
  admin: SupabaseClient<Database>,
  fechaInicio: string,
  fechaFin: string,
): Promise<CargaCapacidadDiaria[]> {
  const { data, error } = await admin.rpc('obtener_carga_capacidad_diaria', {
    p_fecha_inicio: fechaInicio,
    p_fecha_fin: fechaFin,
  });

  if (error) lanzarErrorPlaneacion(error.message);
  return (data ?? []).map(filaACargaCapacidadDiaria);
}

/**
 * Lectura de solo lectura para el panel del operador: equipos activos y su carga
 * por día en un rango de hasta 7 días. No expone programaciones, compromisos ni
 * datos comerciales; la capacidad la sigue calculando PostgreSQL.
 */
export async function obtenerCargaEquiposServicio(
  admin: SupabaseClient<Database>,
  fechaInicio: string,
  fechaFin: string,
): Promise<{ recursos: RecursoPlaneacion[]; cargas: CargaCapacidadDiaria[] }> {
  const respuestaRecursos = await admin
    .from('recursos_planeacion')
    .select(COLUMNAS_RECURSO_PLANEACION_OPERATIVO)
    .eq('activo', true)
    .order('codigo');

  if (respuestaRecursos.error) lanzarErrorPlaneacion(respuestaRecursos.error.message);

  const recursos = (respuestaRecursos.data ?? []).map((recurso) => filaARecursoPlaneacion(recurso));
  const autorizados = new Set(recursos.map((recurso) => recurso.id));
  // La RPC se ejecuta con service_role porque agrega capacidad; se acota a los
  // recursos que la consulta de arriba permitió leer.
  const cargas = await obtenerCargaCapacidadDiariaServicio(admin, fechaInicio, fechaFin);

  return {
    recursos,
    cargas: cargas.filter((carga) => autorizados.has(carga.recursoId)),
  };
}

/** Lee el calendario bajo el alcance RLS del cliente recibido, sin consultas N+1. */
export async function obtenerProgramacionesCalendarioServicio(
  cliente: SupabaseClient<Database>,
  filtros: FiltrosCalendarioPlaneacion,
): Promise<ProgramacionArea[]> {
  let consulta = cliente
    .from('programacion_areas')
    .select('*, metas_proceso_partida!programacion_areas_meta_proceso_id_fkey (nombre)')
    .gte('fecha_programada', filtros.fechaInicio)
    .lte('fecha_programada', filtros.fechaFin);

  if (filtros.recursoId) {
    consulta = consulta.eq('recurso_id', filtros.recursoId);
  }
  if (filtros.estados && filtros.estados.length > 0) {
    consulta = consulta.in('estado_planeacion', filtros.estados);
  }

  const { data, error } = await consulta
    .order('fecha_programada', { ascending: true })
    .order('turno', { ascending: true })
    .order('orden_prioridad', { ascending: true });

  if (error) lanzarErrorPlaneacion(error.message);
  const programaciones = (data ?? []).map((fila) =>
    filaAProgramacionAreaConOperacion(fila as FilaProgramacionAreaConOperacion),
  );
  const ordenIds = [...new Set(programaciones.map((programacion) => programacion.ordenId))];
  if (ordenIds.length === 0) return programaciones;

  // PLA-06: la tarjeta semanal necesita el estado de la orden para ofrecer
  // Bandeja/Iniciar/Sesión/Pausar/Reanudar/Entregar/Imprimir/Reactivar.
  const { data: ordenes, error: errorOrdenes } = await cliente
    .from('ordenes_produccion')
    .select('id, folio, estado, estado_sii, actualizado_en, es_interna')
    .in('id', ordenIds);
  if (errorOrdenes) lanzarErrorPlaneacion(errorOrdenes.message);
  const ordenPorId = new Map((ordenes ?? []).map((orden) => [orden.id, orden]));

  return programaciones.map((programacion) => {
    const orden = ordenPorId.get(programacion.ordenId);
    if (!orden) return programacion;
    return {
      ...programacion,
      ordenFolio: orden.folio,
      ordenEstado: orden.estado as ProgramacionArea['ordenEstado'],
      ordenEstadoSii: (orden.estado_sii ?? undefined) as ProgramacionArea['ordenEstadoSii'],
      ordenActualizadoEn: orden.actualizado_en,
      ordenEsInterna: orden.es_interna,
    };
  });
}

/**
 * Compromisos comerciales aceptados (CONFIRMADA) que todavía no tienen
 * programación. Se consultan con RLS y solo viajan datos de calendario: folio,
 * pieza, área, procesos, horas y la fecha prometida.
 */
export async function obtenerCompromisosCalendarioServicio(
  cliente: SupabaseClient<Database>,
  filtros: FiltrosCalendarioPlaneacion,
): Promise<CompromisoPlaneacion[]> {
  const { data: ordenes, error } = await cliente
    .from('ordenes_produccion')
    .select('id, folio, fecha_compromiso_comercial')
    .eq('estado_sii', 'CONFIRMADA')
    .gte('fecha_compromiso_comercial', filtros.fechaInicio)
    .lte('fecha_compromiso_comercial', filtros.fechaFin);
  if (error) lanzarErrorPlaneacion(error.message);

  const ordenesConfirmadas = ordenes ?? [];
  if (ordenesConfirmadas.length === 0) return [];
  const folioPorOrden = new Map(ordenesConfirmadas.map((orden) => [orden.id, orden.folio]));
  const fechaPorOrden = new Map(
    ordenesConfirmadas.map((orden) => [orden.id, orden.fecha_compromiso_comercial ?? '']),
  );

  const { data: partidas, error: errorPartidas } = await cliente
    .from('partidas_orden_produccion')
    .select('id, orden_id, codigo_pieza, area_trabajo_codigo, procesos, tiempo_estimado_minutos')
    .in('orden_id', ordenesConfirmadas.map((orden) => orden.id));
  if (errorPartidas) lanzarErrorPlaneacion(errorPartidas.message);

  const partidasConfirmadas = partidas ?? [];
  if (partidasConfirmadas.length === 0) return [];

  const { data: programaciones, error: errorProgramaciones } = await cliente
    .from('programacion_areas')
    .select('partida_id, estado_planeacion')
    .in('partida_id', partidasConfirmadas.map((partida) => partida.id))
    .neq('estado_planeacion', 'cancelada');
  if (errorProgramaciones) lanzarErrorPlaneacion(errorProgramaciones.message);
  const partidasConPlan = new Set((programaciones ?? []).map((fila) => fila.partida_id));

  return partidasConfirmadas
    .filter((partida) => !partidasConPlan.has(partida.id))
    .map((partida) => {
      const minutos = Number(partida.tiempo_estimado_minutos);
      return {
        partidaId: partida.id,
        ordenId: partida.orden_id,
        folio: folioPorOrden.get(partida.orden_id) ?? 'OP',
        codigoPieza: partida.codigo_pieza,
        fechaCompromiso: fechaPorOrden.get(partida.orden_id) ?? '',
        areaCodigo: partida.area_trabajo_codigo,
        procesos: partida.procesos ?? [],
        horas: Math.max(0.25, Math.round((minutos > 0 ? minutos / 60 : 0.25) * 100) / 100),
        estimadoMinutos: minutos,
      };
    })
    .filter((compromiso) => compromiso.fechaCompromiso !== '')
    .sort((primera, segunda) => primera.fechaCompromiso.localeCompare(segunda.fechaCompromiso));
}

/**
 * Compone el calendario dentro del servidor. El cliente RLS gobierna recursos y
 * programaciones; la carga calculada usa la RPC privilegiada solo después de la
 * autorización de la Server Action llamadora.
 */
export async function obtenerDatosCalendarioPlaneacionServicio(
  cliente: SupabaseClient<Database>,
  admin: SupabaseClient<Database>,
  filtros: FiltrosCalendarioPlaneacion,
): Promise<DatosCalendarioPlaneacion> {
  const [programaciones, recursosRespuesta, gruposRespuesta, compromisos] = await Promise.all([
    obtenerProgramacionesCalendarioServicio(cliente, filtros),
    obtenerRecursosActivosPlaneacionServicio(cliente),
    obtenerGruposEquipoPlaneacionServicio(cliente),
    obtenerCompromisosCalendarioServicio(cliente, filtros),
  ]);

  if (recursosRespuesta.error) lanzarErrorPlaneacion(recursosRespuesta.error);
  if (gruposRespuesta.error) {
    console.error('Planeación: no se pudieron leer los grupos de equipo', gruposRespuesta.error);
  }

  const nombrePorGrupo = new Map(
    gruposRespuesta.data.map((grupo) => [grupo.id, grupo.nombre]),
  );
  const recursos = recursosRespuesta.data.map(
    (recurso) => filaARecursoPlaneacion(recurso, nombrePorGrupo),
  );
  const recursosAutorizados = new Set(recursos.map((recurso) => recurso.id));
  const cargas = await obtenerCargaCapacidadDiariaServicio(
    admin,
    filtros.fechaInicio,
    filtros.fechaFin,
  );

  return {
    recursos,
    // La RPC de carga se ejecuta con service_role porque agrega capacidad; se
    // vuelve a acotar a los recursos que RLS permitió leer. De otro modo, una
    // política futura más restrictiva en recursos filtraría las filas visibles
    // pero dejaría metadatos de capacidad de otros recursos en la respuesta.
    cargas: cargas.filter((carga) => recursosAutorizados.has(carga.recursoId)),
    programaciones,
    compromisos,
  };
}

/** Código estable del error de Planeación; `desconocido` si no es de dominio. */
/** PLAN-1: operadores activos para el selector de responsable de la partida. */
export async function obtenerOperadoresPlaneacionServicio(
  admin: SupabaseClient<Database>,
): Promise<{ id: string; nombre: string }[]> {
  const { data, error } = await admin
    .from('usuarios')
    .select('id, nombre_completo')
    .eq('rol', 'operador')
    .eq('activo', true)
    .order('nombre_completo');
  if (error) throw new Error(`No se pudieron cargar los operadores: ${error.message}`);
  return (data ?? []).map((fila) => ({
    id: String(fila.id),
    nombre: String(fila.nombre_completo ?? 'Operador'),
  }));
}

export function codigoErrorPlaneacion(error: unknown): CodigoErrorPlaneacion {
  return error instanceof ErrorPlaneacion ? error.codigo : 'desconocido';
}

/** Mensajes estables para Server Actions; el detalle PostgreSQL queda en el log interno. */
export function mensajeErrorPlaneacion(error: unknown, accion: 'programar' | 'reprogramar' | 'preparar'): string {
  if (!(error instanceof ErrorPlaneacion)) {
    return 'No se pudo actualizar la programación';
  }

  switch (error.codigo) {
    case 'capacidad_insuficiente':
    case 'capacidad_no_disponible':
      return 'El recurso no tiene capacidad disponible en el turno seleccionado';
    case 'recurso_ocupado':
      return 'El recurso ya está ocupado en preparación o producción';
    case 'recurso_incompatible':
      return 'La máquina no pertenece al grupo de equipo de esta operación. Elige una máquina del grupo indicado en el ruteo o corrige el grupo del proceso en la propuesta';
    case 'programacion_conflicto':
      return 'La programación fue modificada por otro usuario. Recarga e inténtalo de nuevo';
    case 'programacion_no_reprogramable':
      return 'La operación ya está en preparación o en proceso. Pausa o finaliza su sesión en Producción para poder moverla';
    case 'transicion_preparacion_no_permitida':
      return 'La operación ya no se puede preparar. Actualiza los datos para ver su estado vigente';
    case 'sesion_activa_en_programacion':
      return 'La operación tiene una sesión activa o pausada. Pausa o finaliza la sesión en Producción antes de liberar la preparación';
    case 'recurso_inactivo':
      return 'La máquina seleccionada está inactiva. Elige otra máquina del grupo de la operación';
    case 'reprogramacion_invalida':
    case 'programacion_invalida':
      return 'Revisa la fecha, el turno, las horas y la prioridad de la programación';
    case 'programacion_inexistente':
    case 'partida_inexistente':
    case 'recurso_inexistente':
      return 'La programación o el recurso ya no están disponibles';
    case 'orden_partida_inconsistente':
      return 'La partida no pertenece a la orden seleccionada';
    case 'sin_permiso_planeacion':
      return 'Ya no tienes permiso para modificar la Planeación';
    case 'motivo_reprogramacion_requerido':
      return 'Indica el motivo de la reprogramación';
    case 'programacion_duplicada':
      return 'La partida ya tiene una programación equivalente';
    case 'meta_proceso_no_corresponde':
      return 'La operación elegida no pertenece a la partida';
    case 'proceso_previo_sin_piezas':
      return 'No hay piezas terminadas por el proceso anterior. Programa y produce primero esa operación o espera a que libere piezas; así esta no se bloqueará al iniciar';
    case 'programacion_continuacion_no_operable':
      return 'Ese día es una continuación de la operación. Inicia la preparación desde su primer día';
    default:
      return accion === 'programar'
        ? 'No se pudo programar la partida'
        : accion === 'reprogramar'
          ? 'No se pudo reprogramar la partida'
          : 'No se pudo activar la preparación';
  }
}
