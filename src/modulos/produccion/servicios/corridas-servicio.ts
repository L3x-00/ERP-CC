import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '@/compartido/tipos/supabase';
import { corridaDesdeJson, type Corrida, type EstadoCorrida } from '@/modulos/produccion/tipos/corridas';
import type {
  CrearCorridaInput,
  EstadoCorridaInput,
} from '@/modulos/produccion/validaciones/corridas';
import { lanzarErrorProduccion } from '@/modulos/produccion/servicios/sesiones-servicio';

type Admin = SupabaseClient<Database>;

export type ResultadoEstadoCorrida = { id: string; estado: EstadoCorrida };

export type ReclamacionRecurso = {
  sesionId: string;
  recursoId: string;
  ordenId: string;
  partidaId: string;
  motivoPausaCodigo: string | null;
  pausadaDesde: string | null;
  /** C31/A1: true cuando la llamada es un replay de una liberación ya hecha. */
  yaAplicado: boolean;
  /** C31/A1: cuántos reclamos se cerraron (0 en el caso heredado sin reclamo). */
  reclamosLiberados: number;
  liberadoPor: string | null;
  liberadoPorNombre: string | null;
  liberadoEn: string | null;
};

export type ResultadoCerrarJornada = { fecha: string; sesionesCerradas: number };

export type SesionJornadaPausada = {
  sesionId: string;
  ordenId: string;
  programacionId: string;
  horasNetas: number;
  /** Jornada del día según el recurso; 0 si la RPC no la devolvió. */
  jornadaHoras: number;
  /** Horas netas ya cerradas en otros lotes del mismo día. */
  horasPreviasDia: number;
};

export type AutorizacionHorasExtraRegistrada = {
  id: string;
  ordenId: string;
  sesionId: string | null;
  horasAutorizadas: number;
  estado: string;
};

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor : '';
}

function textoNulo(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null;
}

function numero(valor: unknown): number {
  const convertido = Number(valor);
  return Number.isFinite(convertido) ? convertido : 0;
}

function estadoCorridaDesde(valor: unknown): EstadoCorrida {
  const estados: readonly EstadoCorrida[] = [
    'PLANIFICADA', 'EN_PROCESO', 'PAUSADA', 'COMPLETADA', 'CANCELADA',
  ];
  const estado = texto(valor) as EstadoCorrida;
  return estados.includes(estado) ? estado : 'PLANIFICADA';
}

/** Crea una corrida con ítems compatibles; devuelve la corrida creada. */
export async function crearCorridaServicio(
  admin: Admin,
  entrada: CrearCorridaInput & { actorId: string },
): Promise<Corrida> {
  const { data, error } = await admin.rpc('crear_corrida', {
    p_orden_id: entrada.ordenId,
    p_proceso_id: entrada.procesoId,
    p_items: entrada.items.map((item) => ({
      partida_id: item.partidaId,
      ...(item.cantidad !== undefined ? { cantidad: item.cantidad } : {}),
    })),
    p_actor_id: entrada.actorId,
    ...(entrada.corridaOrigenId ? { p_corrida_origen_id: entrada.corridaOrigenId } : {}),
  });
  if (error) lanzarErrorProduccion(error.message);

  const corrida = corridaDesdeJson(data);
  if (!corrida) throw new Error('Respuesta inválida al crear la corrida');
  return corrida;
}

/** Cambia el estado de la corrida con la acción indicada (iniciar/completar/cancelar). */
export async function cambiarEstadoCorridaServicio(
  admin: Admin,
  entrada: EstadoCorridaInput & { actorId: string; correlationId?: string },
): Promise<ResultadoEstadoCorrida> {
  const args = {
    p_corrida_id: entrada.corridaId,
    p_actor_id: entrada.actorId,
    ...(entrada.correlationId ? { p_correlation_id: entrada.correlationId } : {}),
  };

  const respuesta = entrada.accion === 'iniciar'
    ? await admin.rpc('iniciar_corrida', { ...args, p_verificacion: entrada.verificacion! })
    : entrada.accion === 'completar'
      ? await admin.rpc('completar_corrida', args)
      : await admin.rpc('cancelar_corrida', { ...args, p_motivo: entrada.motivo! });

  if (respuesta.error) lanzarErrorProduccion(respuesta.error.message);
  const fila = (respuesta.data ?? {}) as Record<string, unknown>;
  return { id: texto(fila.id) || entrada.corridaId, estado: estadoCorridaDesde(fila.estado) };
}

/** Marca `recurso_liberado` en la sesión pausada ≥60 min con motivo liberable. */
export async function reclamarRecursoLiberadoServicio(
  admin: Admin,
  entrada: { recursoId: string; sesionId?: string; actorId: string; correlationId?: string },
): Promise<ReclamacionRecurso> {
  const { data, error } = await admin.rpc('reclamar_recurso_liberado', {
    p_recurso_id: entrada.recursoId,
    p_actor_id: entrada.actorId,
    ...(entrada.correlationId ? { p_correlation_id: entrada.correlationId } : {}),
    ...(entrada.sesionId ? { p_sesion_id: entrada.sesionId } : {}),
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = (data ?? {}) as Record<string, unknown>;
  if (!texto(fila.sesion_id)) throw new Error('Respuesta inválida al reclamar el recurso');
  return {
    sesionId: texto(fila.sesion_id),
    recursoId: texto(fila.recurso_id),
    ordenId: texto(fila.orden_id),
    partidaId: texto(fila.partida_id),
    motivoPausaCodigo: typeof fila.motivo_pausa_codigo === 'string' ? fila.motivo_pausa_codigo : null,
    pausadaDesde: typeof fila.pausada_desde === 'string' ? fila.pausada_desde : null,
    yaAplicado: fila.ya_aplicado === true,
    reclamosLiberados: numero(fila.reclamos_liberados),
    liberadoPor: textoNulo(fila.liberado_por),
    liberadoPorNombre: textoNulo(fila.liberado_por_nombre),
    liberadoEn: textoNulo(fila.liberado_en),
  };
}

/** Cierra las sesiones activas del día con FIN_JORNADA (sin cruzar de fecha). */
export async function cerrarJornadaServicio(
  admin: Admin,
  entrada: { fecha: string; actorId: string; correlationId?: string },
): Promise<ResultadoCerrarJornada> {
  const { data, error } = await admin.rpc('cerrar_jornada', {
    p_fecha: entrada.fecha,
    p_actor_id: entrada.actorId,
    ...(entrada.correlationId ? { p_correlation_id: entrada.correlationId } : {}),
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = (data ?? {}) as Record<string, unknown>;
  return {
    fecha: texto(fila.fecha) || entrada.fecha,
    sesionesCerradas: numero(fila.sesiones_cerradas),
  };
}

/** Registra una autorización VIGENTE de horas extra (Management/Admin). */
export async function autorizarHorasExtraServicio(
  admin: Admin,
  entrada: {
    ordenId: string;
    sesionId?: string | null;
    horas: number;
    motivo: string;
    actorId: string;
    correlationId?: string;
  },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('autorizar_horas_extra', {
    p_orden_id: entrada.ordenId,
    p_sesion_id: entrada.sesionId ?? null,
    p_horas: entrada.horas,
    p_motivo: entrada.motivo,
    p_actor_id: entrada.actorId,
    ...(entrada.correlationId ? { p_correlation_id: entrada.correlationId } : {}),
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = (data ?? {}) as Record<string, unknown>;
  if (!texto(fila.id)) throw new Error('Respuesta inválida al autorizar horas extra');
  return {
    id: texto(fila.id),
    ordenId: texto(fila.orden_id),
    sesionId: typeof fila.sesion_id === 'string' ? fila.sesion_id : null,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado) || 'VIGENTE',
  };
}

/** C12: deja pendiente la solicitud de horas extra de una sesión que ya excedió la jornada. */
export async function solicitarHorasExtraOperadorServicio(
  admin: Admin,
  entrada: { sesionId: string; operadorId: string },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('solicitar_horas_extra_operador', {
    p_sesion_id: entrada.sesionId,
    p_operador_id: entrada.operadorId,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al solicitar horas extra');
  return {
    id: texto(fila.id),
    ordenId: texto(fila.orden_id),
    sesionId: typeof fila.sesion_id === 'string' ? fila.sesion_id : null,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado) || 'SOLICITADA',
  };
}

/**
 * C15: pausa automática de las sesiones del operador que ya alcanzaron la
 * jornada del turno. Es idempotente: las sesiones ya pausadas no se tocan.
 */
export async function pausarSesionesJornadaExcedidaServicio(
  admin: Admin,
  entrada: { operadorId: string | null },
): Promise<SesionJornadaPausada[]> {
  const { data, error } = await admin.rpc('pausar_sesiones_jornada_excedida', {
    p_operador_id: entrada.operadorId,
  });
  if (error) lanzarErrorProduccion(error.message);

  return ((data ?? []) as Record<string, unknown>[]).map((fila) => ({
    sesionId: texto(fila.sesion_id),
    ordenId: texto(fila.orden_id),
    programacionId: texto(fila.programacion_id),
    horasNetas: numero(fila.horas_netas),
    jornadaHoras: numero(fila.jornada_horas),
    horasPreviasDia: numero(fila.horas_previas_dia),
  }));
}

/**
 * C15: el operador justifica el exceso de su propia sesión. La autorización
 * queda atada a esa sesión y el cierre la consume en el siguiente intento.
 */
export async function justificarHorasExtraOperadorServicio(
  admin: Admin,
  entrada: { sesionId: string; operadorId: string; motivo: string },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('justificar_horas_extra_operador', {
    p_sesion_id: entrada.sesionId,
    p_operador_id: entrada.operadorId,
    p_motivo: entrada.motivo,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al justificar horas extra');
  return {
    id: texto(fila.id),
    ordenId: texto(fila.orden_id),
    sesionId: typeof fila.sesion_id === 'string' ? fila.sesion_id : null,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado) || 'JUSTIFICADA',
  };
}

export type JustificacionCierreRegistrada = {
  autorizacionId: string | null;
  estado: string | null;
  exceso: number;
};

/**
 * Cierre de lote: prepara la autorización del exceso del día con la hora real
 * declarada. El operador dueño la deja JUSTIFICADA; un administrador, VIGENTE.
 * Sin exceso devuelve `autorizacionId = null` y el cierre sigue normal.
 */
export async function registrarJustificacionCierreSesionServicio(
  admin: Admin,
  entrada: { sesionId: string; operadorId: string; actorId: string; motivo: string },
): Promise<JustificacionCierreRegistrada> {
  const { data, error } = await admin.rpc('registrar_justificacion_cierre_sesion', {
    p_sesion_id: entrada.sesionId,
    p_operador_id: entrada.operadorId,
    p_actor_id: entrada.actorId,
    p_motivo: entrada.motivo,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  return {
    autorizacionId: typeof fila.autorizacion_id === 'string' ? fila.autorizacion_id : null,
    estado: typeof fila.estado === 'string' ? fila.estado : null,
    exceso: numero(fila.exceso),
  };
}

/** C12: Admin/Management aprueba (VIGENTE) o rechaza (RECHAZADA) una solicitud pendiente. */
export async function resolverSolicitudHorasExtraServicio(
  admin: Admin,
  entrada: { id: string; aprobar: boolean; autorizadorId: string },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('resolver_solicitud_horas_extra', {
    p_id: entrada.id,
    p_aprobar: entrada.aprobar,
    p_autorizador_id: entrada.autorizadorId,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al resolver horas extra');
  return {
    id: texto(fila.id),
    ordenId: '',
    sesionId: null,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado),
  };
}

/**
 * Cierre guiado por el estimado: crea o reabre la solicitud cuando el tiempo
 * declarado supera el doble del estimado. La RPC mide la sesión en el servidor,
 * salvo que el flujo ya tenga las horas declaradas (corrección de avance).
 */
export async function solicitarAprobacionExcesoEstimadoServicio(
  admin: Admin,
  entrada: { sesionId: string; actorId: string; horasDeclaradas?: number },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('solicitar_aprobacion_exceso_estimado', {
    p_sesion_id: entrada.sesionId,
    p_actor_id: entrada.actorId,
    ...(entrada.horasDeclaradas !== undefined
      ? { p_horas_declaradas: entrada.horasDeclaradas }
      : {}),
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al solicitar la aprobación del exceso');
  return {
    id: texto(fila.id),
    ordenId: '',
    sesionId: entrada.sesionId,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado),
  };
}

/** Supervisor/Admin autoriza directamente el exceso y habilita el cierre. */
export async function autorizarExcesoEstimadoServicio(
  admin: Admin,
  entrada: { sesionId: string; actorId: string },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('autorizar_exceso_estimado', {
    p_sesion_id: entrada.sesionId,
    p_actor_id: entrada.actorId,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al autorizar el exceso');
  return {
    id: texto(fila.id),
    ordenId: '',
    sesionId: entrada.sesionId,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado),
  };
}

/** Aprueba o rechaza una solicitud de exceso de estimado desde Horas extra. */
export async function resolverExcesoEstimadoServicio(
  admin: Admin,
  entrada: { id: string; aprobar: boolean; autorizadorId: string },
): Promise<AutorizacionHorasExtraRegistrada> {
  const { data, error } = await admin.rpc('resolver_exceso_estimado', {
    p_id: entrada.id,
    p_aprobar: entrada.aprobar,
    p_autorizador_id: entrada.autorizadorId,
  });
  if (error) lanzarErrorProduccion(error.message);

  const fila = ((data ?? []) as Record<string, unknown>[])[0] ?? {};
  if (!texto(fila.id)) throw new Error('Respuesta inválida al resolver el exceso de estimado');
  return {
    id: texto(fila.id),
    ordenId: '',
    sesionId: null,
    horasAutorizadas: numero(fila.horas_autorizadas),
    estado: texto(fila.estado),
  };
}
