import type { Database, Tables } from '@/compartido/tipos/supabase';
import type { EstadoSiiOrden } from '@/modulos/ordenes/tipos/orden-sii';
import type { EstadoOrden } from '@/modulos/ordenes/tipos/ordenes';

/** Contratos de dominio de Planeación — Sub-fase 6.1. */

export const AREAS_PLANEACION = ['sheet_metal', 'taller', 'acabados', 'ext'] as const;

export const TURNOS_PLANEACION = ['matutino', 'vespertino', 'nocturno'] as const;

export const ESTADOS_PLANEACION = [
  'programada',
  'en_preparacion',
  'en_proceso',
  'bloqueada',
  'completada',
  'cancelada',
] as const;

export type AreaPlaneacion = (typeof AREAS_PLANEACION)[number];
export type TurnoPlaneacion = (typeof TURNOS_PLANEACION)[number];
export type EstadoPlaneacion = (typeof ESTADOS_PLANEACION)[number];

/**
 * C24: la carga de capacidad se calcula por equipo y día. `jornada` es la
 * etiqueta de esa fila diaria; los turnos siguen siendo válidos como etiqueta
 * visual de una programación. Nunca se usa para repartir capacidad.
 */
export const ETIQUETAS_CARGA_CAPACIDAD = [...TURNOS_PLANEACION, 'jornada'] as const;
export type EtiquetaCargaCapacidad = (typeof ETIQUETAS_CARGA_CAPACIDAD)[number];

/** Recurso de capacidad finita (máquina, celda o proveedor externo) de un área. */
export interface RecursoPlaneacion {
  id: string;
  codigo: string;
  nombre: string;
  area: AreaPlaneacion;
  activo: boolean;
  /** Grupo de equipo al que pertenece el recurso (C11: etiqueta de equipo). */
  grupoEquipoId?: string | null;
  grupoEquipoNombre?: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

/** Horas disponibles de un recurso en un turno; la llave es recurso + turno. */
export interface CapacidadRecursoTurno {
  recursoId: string;
  turno: TurnoPlaneacion;
  horasCapacidad: number;
  creadoEn: string;
  actualizadoEn: string;
}

/** Excepción de capacidad para mantenimiento, feriado o turno extraordinario. */
export interface ExcepcionCapacidadRecurso {
  id: string;
  recursoId: string;
  fecha: string;
  turno: TurnoPlaneacion;
  horasCapacidad: number;
  motivo: string;
  creadoEn: string;
  actualizadoEn: string;
}

/** Asignación de una partida a un recurso en una fecha y turno concretos. */
export interface ProgramacionArea {
  id: string;
  ordenId: string;
  partidaId: string;
  recursoId: string;
  secuencia: number;
  fechaProgramada: string;
  turno: TurnoPlaneacion;
  horasEstimadas: number;
  ordenPrioridad: number;
  estadoPlaneacion: EstadoPlaneacion;
  creadoEn: string;
  actualizadoEn: string;
  /** C9.0: operación del ruteo programada; `null` en las filas heredadas por área. */
  metaProcesoId: string | null;
  /** C16: día adicional que solo reserva capacidad; la producción usa la fila principal. */
  esContinuacion?: boolean;
  /** C9.0: nombre de la operación para rótulos; `null`/ausente en heredadas. */
  operacionNombre?: string | null;
  /** PLA-06: contexto de la orden para las acciones de la tarjeta (opcional). */
  ordenFolio?: string;
  ordenEstado?: EstadoOrden;
  /** SII-B5.3: estado derivado del avance; gobierna las acciones de la tarjeta. */
  ordenEstadoSii?: EstadoSiiOrden;
  ordenActualizadoEn?: string;
  ordenEsInterna?: boolean;
}

/**
 * Compromiso comercial ya aceptado que todavía no tiene filas de programación.
 * Se pinta en el calendario sobre la fecha prometida para que Planeación lo vea
 * sin fingir una reserva de capacidad (no tiene recurso ni turno).
 */
export interface CompromisoPlaneacion {
  partidaId: string;
  ordenId: string;
  folio: string;
  codigoPieza: string;
  fechaCompromiso: string;
  areaCodigo: string | null;
  procesos: string[];
  horas: number;
  estimadoMinutos: number;
  /** La partida ya fue asignada a un operador desde Producción. */
  asignadoA?: string | null;
  /** La reserva tiene operación y puede materializarse al abrir la tarjeta. */
  asignacionMaterializable?: boolean;
}

/**
 * C9.0/P-01 B: operación del ruteo de una partida con su estado de programación.
 * La UI la usa para elegir «Secuencia · Operación» en lugar de teclear un número.
 */
/** Reserva creada por una reasignación administrativa, proyectada a Planeación. */
export interface AsignacionOperadorPlaneacion {
  reclamoId: string;
  partidaId: string;
  ordenId: string;
  metaProcesoId: string | null;
  operadorId: string;
  operadorNombre: string;
  reasignadaEn: string;
  correlationId: string;
  fecha: string;
  turno: string;
  horas: number;
  programacionId: string | null;
  materializable: boolean;
  motivo: string | null;
}

export interface OperacionProgramablePartida {
  metaProcesoId: string;
  secuencia: number;
  nombre: string;
  /** Ya existe una fila de programación vigente (no cancelada) para la operación. */
  programada: boolean;
  /** Recurso elegido explícitamente en el ruteo de la propuesta, si existe. */
  recursoIdSugerido?: string | null;
  /** Grupo de equipo capturado en el ruteo de la propuesta para esta operación. */
  grupoEquipoId?: string | null;
  /** Nombre legible del grupo, resuelto por el servidor cuando está disponible. */
  grupoEquipoNombre?: string | null;
  /** Compromiso comercial de la orden; orienta, no reserva capacidad. */
  fechaProgramadaSugerida?: string | null;
  /** Duración total del ruteo de esta operación, si es programable en un turno. */
  horasEstimadasSugeridas?: number | null;
  /** Piezas del proceso previo disponibles; null en la primera operación o si falló la consulta. */
  piezasDisponibles?: number | null;
  /** La consulta de disponibilidad falló: no se puede afirmar que haya piezas. */
  disponibilidadError?: boolean;
  /** Identificadores y calibre del material, para detectar lotes posibles. */
  materialId?: string | null;
  materialCodigo?: string | null;
  espesorMm?: number | null;
  /** Piezas pendientes de la meta, bases para la cantidad del lote. */
  pendientePiezas?: number;
  sesionActiva?: boolean;
  reclamada?: boolean;
  loteId?: string | null;
}

/**
 * Desglose de negocio de una partida programable (OBS-08): qué se solicita,
 * material, área/procesos, avance y tiempo estimado. Los campos sin captura
 * llegan en `null`/vacío y la UI los declara "Por definir".
 */
export interface DesglosePartidaPlaneacion {
  partidaId: string;
  ordenId: string;
  folio: string;
  codigoPieza: string;
  /** C9.1/P-04: ítem del catálogo de la partida; `null` se declara "Por definir". */
  codigoItem: string | null;
  descripcion: string | null;
  areaCodigo: string | null;
  areaNombre: string | null;
  procesos: string[];
  esExterno: boolean;
  proveedorExterno: string | null;
  maquinaAsignada: string | null;
  materialNombre: string | null;
  cantidadSolicitada: number;
  cantidadProducida: number;
  cantidadScrap: number;
  unidadMedida: string;
  tiempoEstimadoMinutos: number;
  operadorAsignadoId: string | null;
}

/** Resumen de PostgreSQL por equipo y día; el turno es solo una etiqueta. */
export interface CargaCapacidadDiaria {
  recursoId: string;
  area: AreaPlaneacion;
  fechaProgramada: string;
  turno: EtiquetaCargaCapacidad;
  horasCapacidad: number;
  horasProgramadas: number;
  horasReales: number;
  horasExceso: number;
  horasDisponibles: number;
  porcentajeOcupacion: number;
  sobrecargado: boolean;
}

/** Estado legible anterior o nuevo de una reprogramación; nunca expone IDs internos. */
export interface EstadoHistorialProgramacion {
  recurso: string;
  fechaProgramada: string;
  turno: string;
  horasEstimadas: number;
  ordenPrioridad: number;
}

export interface HistorialReprogramacion {
  creadoEn: string;
  actorNombre: string;
  motivo: string;
  anterior: EstadoHistorialProgramacion;
  nuevo: EstadoHistorialProgramacion;
}

/** Proyección explícita del detalle C9.3; excluye UUID y JSON crudo de auditoría. */
export interface DetalleProgramacion {
  responsableNombre: string;
  recursoNombre: string;
  grupoEquipoNombre: string | null;
  horasEstimadas: number;
  horasReales: number;
  horasExceso: number;
  recursoLiberado: boolean;
  /** PLAN-3: la última sesión está pausada por administración y espera aprobación. */
  pausaAdministrativaPendiente: boolean;
  /** Cierre del módulo: datos de la sesión en marcha, ya presentes en el sistema. */
  operacionEnCurso: {
    operadorNombre: string;
    horaInicio: string;
    horasTranscurridas: number;
    piezasProducidas: number;
    metaPiezas: number;
    porcentajeAvance: number;
  } | null;
  historial: HistorialReprogramacion[];
}

/** Filas crudas snake_case derivadas directamente de los tipos generados de Supabase. */
export type FilaRecursoPlaneacion = Tables<'recursos_planeacion'>;
export type FilaRecursoPlaneacionOperativo = Pick<
  FilaRecursoPlaneacion,
  'id' | 'codigo' | 'nombre' | 'area' | 'activo' | 'grupo_equipo_id' | 'creado_en' | 'actualizado_en'
>;
export const COLUMNAS_RECURSO_PLANEACION_OPERATIVO =
  'id, codigo, nombre, area, activo, grupo_equipo_id, creado_en, actualizado_en';
export type FilaCapacidadRecursoTurno = Tables<'capacidades_recurso_turno'>;
export type FilaExcepcionCapacidadRecurso = Tables<'excepciones_capacidad_recurso'>;
export type FilaProgramacionArea = Pick<
  Tables<'programacion_areas'>,
  | 'id'
  | 'orden_id'
  | 'partida_id'
  | 'recurso_id'
  | 'secuencia'
  | 'fecha_programada'
  | 'turno'
  | 'horas_estimadas'
  | 'orden_prioridad'
  | 'estado_planeacion'
  | 'creado_en'
  | 'actualizado_en'
  | 'meta_proceso_id'
  | 'es_continuacion'
>;
export type FilaCargaCapacidadDiaria =
  Database['public']['Functions']['obtener_carga_capacidad_diaria']['Returns'][number];

/**
 * Las columnas de enumeración viajan como `text` en los tipos generados: un valor
 * fuera del contrato debe romper el mapeo en vez de propagarse como estado inválido.
 */
function validarValorEnumerado<T extends string>(
  valor: string,
  valores: readonly T[],
  campo: string,
): T {
  if (!valores.includes(valor as T)) {
    throw new Error(`Valor inválido en ${campo}: ${valor}`);
  }

  return valor as T;
}

export function filaARecursoPlaneacion(
  fila: FilaRecursoPlaneacionOperativo,
  nombrePorGrupo: ReadonlyMap<string, string> = new Map(),
): RecursoPlaneacion {
  return {
    id: fila.id,
    codigo: fila.codigo,
    nombre: fila.nombre,
    area: validarValorEnumerado(fila.area, AREAS_PLANEACION, 'área de recurso'),
    activo: fila.activo,
    grupoEquipoId: fila.grupo_equipo_id,
    grupoEquipoNombre: fila.grupo_equipo_id
      ? (nombrePorGrupo.get(fila.grupo_equipo_id) ?? null)
      : null,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

export function filaACapacidadRecursoTurno(
  fila: FilaCapacidadRecursoTurno,
): CapacidadRecursoTurno {
  return {
    recursoId: fila.recurso_id,
    turno: validarValorEnumerado(fila.turno, TURNOS_PLANEACION, 'turno de capacidad'),
    horasCapacidad: Number(fila.horas_capacidad),
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

export function filaAExcepcionCapacidadRecurso(
  fila: FilaExcepcionCapacidadRecurso,
): ExcepcionCapacidadRecurso {
  return {
    id: fila.id,
    recursoId: fila.recurso_id,
    fecha: fila.fecha,
    turno: validarValorEnumerado(fila.turno, TURNOS_PLANEACION, 'turno de excepción'),
    horasCapacidad: Number(fila.horas_capacidad),
    motivo: fila.motivo,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

/** DB-06: columnas que consume `filaAProgramacionArea`. */
export const COLUMNAS_PROGRAMACION_AREA =
  'id, orden_id, partida_id, recurso_id, secuencia, fecha_programada, turno, horas_estimadas, orden_prioridad, estado_planeacion, creado_en, actualizado_en, meta_proceso_id, es_continuacion';

export function filaAProgramacionArea(fila: FilaProgramacionArea): ProgramacionArea {
  return {
    id: fila.id,
    ordenId: fila.orden_id,
    partidaId: fila.partida_id,
    recursoId: fila.recurso_id,
    secuencia: Number(fila.secuencia),
    fechaProgramada: fila.fecha_programada,
    turno: validarValorEnumerado(fila.turno, TURNOS_PLANEACION, 'turno de programación'),
    horasEstimadas: Number(fila.horas_estimadas),
    ordenPrioridad: Number(fila.orden_prioridad),
    estadoPlaneacion: validarValorEnumerado(
      fila.estado_planeacion,
      ESTADOS_PLANEACION,
      'estado de planeación',
    ),
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    metaProcesoId: fila.meta_proceso_id,
    esContinuacion: fila.es_continuacion,
  };
}

/** Fila de calendario con el embed de la operación del ruteo (C9.0). */
export type FilaProgramacionAreaConOperacion = FilaProgramacionArea & {
  metas_proceso_partida: { nombre: string } | null;
};

export function filaAProgramacionAreaConOperacion(
  fila: FilaProgramacionAreaConOperacion,
): ProgramacionArea {
  return {
    ...filaAProgramacionArea(fila),
    operacionNombre: fila.metas_proceso_partida?.nombre ?? null,
  };
}

export function filaACargaCapacidadDiaria(
  fila: FilaCargaCapacidadDiaria,
): CargaCapacidadDiaria {
  return {
    recursoId: fila.recurso_id,
    area: validarValorEnumerado(fila.area, AREAS_PLANEACION, 'área de carga'),
    fechaProgramada: fila.fecha_programada,
    turno: validarValorEnumerado(fila.turno, ETIQUETAS_CARGA_CAPACIDAD, 'turno de carga'),
    horasCapacidad: Number(fila.horas_capacidad),
    horasProgramadas: Number(fila.horas_programadas),
    horasReales: Number(fila.horas_reales),
    horasExceso: Number(fila.horas_exceso),
    horasDisponibles: Number(fila.horas_disponibles),
    porcentajeOcupacion: Number(fila.porcentaje_ocupacion),
    sobrecargado: fila.sobrecargado,
  };
}
