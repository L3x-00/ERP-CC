import type { Tables } from '@/compartido/tipos/supabase';
import {
  ESTADO_LEGACY_A_SII,
  type EstadoSiiOrden,
} from '@/modulos/ordenes/tipos/orden-sii';
import { esEstadoSiiOrden } from '@/modulos/ordenes/validaciones/orden-sii';

/** Contratos de dominio de Órdenes de Producción — Sub-fase 5.1. */

export const ESTADOS_ORDEN_PRODUCCION = [
  'borrador',
  'programada',
  'en_proceso',
  'pausada',
  'completada',
  'cancelada',
] as const;

export const PRIORIDADES_ORDEN_PRODUCCION = ['baja', 'normal', 'alta', 'urgente'] as const;
export const ACCIONES_TIEMPO_OPERADOR = ['inicio', 'pausa', 'fin'] as const;

/** ORD-06: condiciones admitidas para el trabajo heredado (mismas que Clientes). */
export const CONDICIONES_PAGO_ORDEN = ['contado', '15_dias', '30_dias', 'credito'] as const;

export type EstadoOrden = (typeof ESTADOS_ORDEN_PRODUCCION)[number];
export type PrioridadOrden = (typeof PRIORIDADES_ORDEN_PRODUCCION)[number];
export type AccionTiempoOperador = (typeof ACCIONES_TIEMPO_OPERADOR)[number];
export type CondicionPagoOrden = (typeof CONDICIONES_PAGO_ORDEN)[number];

export interface Orden {
  id: string;
  folio: string;
  clienteId: string;
  cotizacionId: string | null;
  /**
   * RFQ-10: folio comercial (CNC-…) de la cotización de origen, cuando el
   * listado la embebe; `undefined` en rutas que no la cargan.
   */
  folioCotizacionCnc?: string | null;
  estado: EstadoOrden;
  /** SII-B5.3: estado derivado del avance; el legacy `estado` sigue en paralelo. */
  estadoSii: EstadoSiiOrden;
  /** SII-B5.2: O-MMYY_XX / OI-MMYY_XX; null en históricos OP-######. */
  folioSii: string | null;
  prioridad: PrioridadOrden;
  /** Espejo legacy de la fecha operativa (C4.2); la promesa al cliente es `fechaCompromisoComercial`. */
  fechaCompromiso: string;
  /** C4.2/DC-10: promesa original al cliente (fecha); null en órdenes internas o anteriores al flujo SII. */
  fechaCompromisoComercial?: string | null;
  /** C4.2/DC-10: fecha interna que Planeación puede reprogramar con historial. */
  fechaOperativa?: string;
  fechaInicio: string | null;
  fechaFin: string | null;
  motivoCancelacion: string | null;
  /** DAS-01/RFQ-09: la orden es un trabajo interno (TI). */
  esInterna: boolean;
  /** OBS-21: fecha de archivo automático al completar la entrega; null activa. */
  archivadaEn: string | null;
  /** ORD-06: ID del sistema anterior; su presencia marca un trabajo heredado. */
  idHistorico: string | null;
  /** ORD-06: referencia externa capturada para el trabajo heredado. */
  referenciaExterna: string | null;
  condicionPago: CondicionPagoOrden | null;
  montoSinIva: number | null;
  montoIva: number | null;
  notas: string | null;
  fechaTrabajo: string | null;
  horasEstimadas: number | null;
  /** CLI-08: orden de origen cuando este trabajo es una repetición. */
  ordenOrigenId: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

/**
 * Orden sin condición de pago ni montos; contrato serializable a Operación.
 *
 * C19: `cerradaAdminEn` viaja en la proyección operativa porque la cola de
 * Órdenes distingue el cierre administrativo pendiente sin abrir la ficha. Es
 * opcional a propósito: así la entidad completa `Orden` sigue siendo asignable
 * a este contrato y sus fixtures no cambian.
 */
export type OrdenOperativa = Omit<Orden, 'condicionPago' | 'montoSinIva' | 'montoIva'> & {
  cerradaAdminEn?: string | null;
};

export interface Partida {
  id: string;
  ordenId: string;
  codigoPieza: string;
  descripcion: string | null;
  cantidadSolicitada: number;
  cantidadProducida: number;
  /** AUD-05: piezas conformes y entregables. */
  cantidadConforme?: number;
  cantidadScrap: number;
  unidadMedida: string;
  materialId: string | null;
  tiempoEstimadoMinutos: number;
  tiempoRealMinutos: number;
  maquinaAsignada: string | null;
  operadorAsignadoId: string | null;
  /** OBS-14/OBS-09: código del área/subárea/proceso del catálogo de taller. */
  areaTrabajoCodigo?: string | null;
  /** OBS-14/OBS-09: procesos solicitados de la línea de cotización. */
  procesos?: string[];
  /** ORD-07: metas configuradas en borrador; vacías en trabajos históricos sin desglose. */
  metasProceso?: { id: string; secuencia: number; nombre: string; metaPiezas: number }[];
  creadoEn: string;
  actualizadoEn: string;
}

export interface RegistroTiempo {
  id: string;
  partidaId: string;
  operadorId: string;
  accion: AccionTiempoOperador;
  fechaRegistro: string;
  notas: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

/** Consumo real asociado a una partida; los nuevos usan la unidad canónica. */
export interface RegistroConsumoMaterial {
  id: string;
  partidaId: string;
  materialId: string;
  cantidadUsada: number;
  cantidadScrap: number;
  costoUnitarioMomento: number;
  creadoEn: string;
}

/** Evento inmutable de producción buena y scrap por operador. */
export interface RegistroAvancePartida {
  id: string;
  partidaId: string;
  operadorId: string;
  cantidadProducida: number;
  cantidadScrap: number;
  creadoEn: string;
}

/** Filas crudas snake_case derivadas directamente de Supabase local. */
export type FilaOrden = Tables<'ordenes_produccion'>;
export type FilaOrdenOperativa = Pick<
  FilaOrden,
  | 'id'
  | 'folio'
  | 'cliente_id'
  | 'cotizacion_id'
  | 'estado'
  | 'estado_sii'
  | 'folio_sii'
  | 'prioridad'
  | 'fecha_compromiso'
  | 'fecha_compromiso_comercial'
  | 'fecha_operativa'
  | 'fecha_inicio'
  | 'fecha_fin'
  | 'motivo_cancelacion'
  | 'es_interna'
  | 'archivada_en'
  | 'id_historico'
  | 'referencia_externa'
  | 'notas'
  | 'fecha_trabajo'
  | 'horas_estimadas'
  | 'orden_origen_id'
  | 'creado_en'
  | 'actualizado_en'
  | 'cerrada_admin_en'
>;

/** Lista positiva compartida por Órdenes y Producción; nunca usar `select('*')`. */
export const COLUMNAS_ORDEN_OPERATIVA = 'id, folio, cliente_id, cotizacion_id, estado, estado_sii, folio_sii, prioridad, fecha_compromiso, fecha_compromiso_comercial, fecha_operativa, fecha_inicio, fecha_fin, motivo_cancelacion, es_interna, archivada_en, id_historico, referencia_externa, notas, fecha_trabajo, horas_estimadas, orden_origen_id, creado_en, actualizado_en, cerrada_admin_en';
/**
 * DB-06: columnas que consume `filaAPartida` (y el tablero de Producción).
 * `select('*')` traía además `metadata` y demás columnas de auditoría que
 * ninguna vista lee.
 */
export const COLUMNAS_PARTIDA_OPERATIVA =
  'id, orden_id, codigo_pieza, descripcion, cantidad_solicitada, cantidad_producida, cantidad_conforme, cantidad_scrap, unidad_medida, catalogo_material_id, material_id, tiempo_estimado_minutos, tiempo_real_minutos, maquina_asignada, operador_asignado_id, area_trabajo_codigo, procesos, es_externo, proveedor_externo, creado_en, actualizado_en';
export type FilaPartida = Tables<'partidas_orden_produccion'>;
/** Columnas que consume `filaAPartida` (coinciden con `COLUMNAS_PARTIDA_OPERATIVA`). */
export type FilaPartidaOperativa = Pick<
  Tables<'partidas_orden_produccion'>,
  | 'id'
  | 'orden_id'
  | 'codigo_pieza'
  | 'descripcion'
  | 'cantidad_solicitada'
  | 'cantidad_producida'
  | 'cantidad_conforme'
  | 'cantidad_scrap'
  | 'unidad_medida'
  | 'catalogo_material_id'
  | 'material_id'
  | 'tiempo_estimado_minutos'
  | 'tiempo_real_minutos'
  | 'maquina_asignada'
  | 'operador_asignado_id'
  | 'area_trabajo_codigo'
  | 'procesos'
  | 'es_externo'
  | 'proveedor_externo'
  | 'creado_en'
  | 'actualizado_en'
>;
export type FilaRegistroTiempo = Tables<'registros_tiempo_operador'>;
export type FilaRegistroConsumoMaterial = Pick<
  Tables<'registros_consumo_material'>,
  | 'id'
  | 'partida_id'
  | 'catalogo_material_id'
  | 'material_id'
  | 'cantidad_usada'
  | 'cantidad_scrap'
  | 'costo_unitario_momento'
  | 'creado_en'
>;
export type FilaRegistroAvancePartida = Tables<'registros_avance_partida'>;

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

export function filaAOrden(fila: FilaOrden): Orden {
  const estado = validarValorEnumerado(fila.estado, ESTADOS_ORDEN_PRODUCCION, 'estado de orden');
  return {
    id: fila.id,
    folio: fila.folio,
    clienteId: fila.cliente_id,
    cotizacionId: fila.cotizacion_id,
    estado,
    estadoSii: esEstadoSiiOrden(fila.estado_sii)
      ? fila.estado_sii
      : ESTADO_LEGACY_A_SII[estado],
    folioSii: fila.folio_sii,
    prioridad: validarValorEnumerado(
      fila.prioridad,
      PRIORIDADES_ORDEN_PRODUCCION,
      'prioridad de orden',
    ),
    fechaCompromiso: fila.fecha_compromiso,
    fechaCompromisoComercial: fila.fecha_compromiso_comercial,
    fechaOperativa: fila.fecha_operativa,
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    motivoCancelacion: fila.motivo_cancelacion,
    esInterna: fila.es_interna,
    archivadaEn: fila.archivada_en,
    idHistorico: fila.id_historico,
    referenciaExterna: fila.referencia_externa,
    condicionPago: fila.condicion_pago === null
      ? null
      : validarValorEnumerado(fila.condicion_pago, CONDICIONES_PAGO_ORDEN, 'condición de pago'),
    montoSinIva: fila.monto_sin_iva === null ? null : Number(fila.monto_sin_iva),
    montoIva: fila.monto_iva === null ? null : Number(fila.monto_iva),
    notas: fila.notas,
    fechaTrabajo: fila.fecha_trabajo,
    horasEstimadas: fila.horas_estimadas === null ? null : Number(fila.horas_estimadas),
    ordenOrigenId: fila.orden_origen_id,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

/** Mapea solo columnas operativas y evita materializar finanzas en el proceso. */
export function filaAOrdenOperativa(fila: FilaOrdenOperativa): OrdenOperativa {
  const estado = validarValorEnumerado(fila.estado, ESTADOS_ORDEN_PRODUCCION, 'estado de orden');
  return {
    id: fila.id,
    folio: fila.folio,
    clienteId: fila.cliente_id,
    cotizacionId: fila.cotizacion_id,
    estado,
    estadoSii: esEstadoSiiOrden(fila.estado_sii)
      ? fila.estado_sii
      : ESTADO_LEGACY_A_SII[estado],
    folioSii: fila.folio_sii,
    prioridad: validarValorEnumerado(
      fila.prioridad,
      PRIORIDADES_ORDEN_PRODUCCION,
      'prioridad de orden',
    ),
    fechaCompromiso: fila.fecha_compromiso,
    fechaCompromisoComercial: fila.fecha_compromiso_comercial,
    fechaOperativa: fila.fecha_operativa,
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    motivoCancelacion: fila.motivo_cancelacion,
    esInterna: fila.es_interna,
    archivadaEn: fila.archivada_en,
    idHistorico: fila.id_historico,
    referenciaExterna: fila.referencia_externa,
    notas: fila.notas,
    fechaTrabajo: fila.fecha_trabajo,
    horasEstimadas: fila.horas_estimadas === null ? null : Number(fila.horas_estimadas),
    ordenOrigenId: fila.orden_origen_id,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    cerradaAdminEn: fila.cerrada_admin_en,
  };
}

export function filaAPartida(fila: FilaPartidaOperativa): Partida {
  return {
    id: fila.id,
    ordenId: fila.orden_id,
    codigoPieza: fila.codigo_pieza,
    descripcion: fila.descripcion,
    cantidadSolicitada: Number(fila.cantidad_solicitada),
    cantidadProducida: Number(fila.cantidad_producida),
    cantidadConforme: Number(fila.cantidad_conforme ?? fila.cantidad_producida),
    cantidadScrap: Number(fila.cantidad_scrap),
    unidadMedida: fila.unidad_medida,
    materialId: fila.catalogo_material_id ?? fila.material_id,
    tiempoEstimadoMinutos: Number(fila.tiempo_estimado_minutos),
    tiempoRealMinutos: Number(fila.tiempo_real_minutos),
    maquinaAsignada: fila.maquina_asignada,
    operadorAsignadoId: fila.operador_asignado_id,
    areaTrabajoCodigo: fila.area_trabajo_codigo,
    procesos: fila.procesos ?? [],
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

export function filaARegistroTiempo(fila: FilaRegistroTiempo): RegistroTiempo {
  return {
    id: fila.id,
    partidaId: fila.partida_id,
    operadorId: fila.operador_id,
    accion: validarValorEnumerado(fila.accion, ACCIONES_TIEMPO_OPERADOR, 'acción de tiempo'),
    fechaRegistro: fila.fecha_registro,
    notas: fila.notas,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

export function filaARegistroConsumoMaterial(
  fila: FilaRegistroConsumoMaterial,
): RegistroConsumoMaterial {
  return {
    id: fila.id,
    partidaId: fila.partida_id,
    materialId: fila.catalogo_material_id ?? fila.material_id ?? '',
    cantidadUsada: Number(fila.cantidad_usada),
    cantidadScrap: Number(fila.cantidad_scrap),
    costoUnitarioMomento: Number(fila.costo_unitario_momento),
    creadoEn: fila.creado_en,
  };
}

export function filaARegistroAvancePartida(
  fila: FilaRegistroAvancePartida,
): RegistroAvancePartida {
  return {
    id: fila.id,
    partidaId: fila.partida_id,
    operadorId: fila.operador_id,
    cantidadProducida: Number(fila.cantidad_producida),
    cantidadScrap: Number(fila.cantidad_scrap),
    creadoEn: fila.creado_en,
  };
}
