import type {
  ColumnaEspacioOperador,
  EstadoCorrida,
  EstadoKanbanProduccion,
} from '@/modulos/produccion/tipos/indice';

/**
 * Un lote recién creado queda en PLANIFICADA: todavía no se inició con el
 * checklist, así que pertenece a Bandeja. Mostrarlo en «En proceso» daba un
 * falso positivo al operador. Las corridas terminadas o canceladas ya no son
 * trabajo activo del tablero.
 */
const COLUMNA_OPERADOR: Partial<Record<EstadoCorrida, ColumnaEspacioOperador>> = {
  PLANIFICADA: 'bandeja',
  EN_PROCESO: 'en_proceso',
  PAUSADA: 'pausada',
};

const COLUMNA_ADMIN: Partial<Record<EstadoCorrida, EstadoKanbanProduccion>> = {
  PLANIFICADA: 'bandeja',
  EN_PROCESO: 'en_proceso',
  PAUSADA: 'pausada',
};

/**
 * Columna del tablero del operador para una corrida; null si ya no está activa.
 * Una pausa automática por jornada deja el lote pendiente de declarar avance:
 * ese pendiente manda sobre el estado de la corrida para que la tarjeta del
 * lote caiga en «Actualizar avance» y no en «Pausada».
 */
export function columnaOperadorLote(
  estado: EstadoCorrida,
  pendienteActualizacionAvance = false,
): ColumnaEspacioOperador | null {
  if (
    pendienteActualizacionAvance
    && estado !== 'COMPLETADA'
    && estado !== 'CANCELADA'
  ) {
    return 'actualizar_avance';
  }
  return COLUMNA_OPERADOR[estado] ?? null;
}

/**
 * Columna del tablero de producción para una corrida; null si ya no está activa.
 * Una pausa automática por jornada deja el lote pendiente de declarar avance:
 * ese pendiente manda sobre el estado de la corrida para que la tarjeta del
 * lote caiga en «Pausada» y no quede un lote «En proceso» con cronómetro vivo.
 */
export function columnaAdminLote(
  estado: EstadoCorrida,
  pendienteActualizacionAvance = false,
): EstadoKanbanProduccion | null {
  if (
    pendienteActualizacionAvance
    && estado !== 'COMPLETADA'
    && estado !== 'CANCELADA'
  ) {
    return 'pausada';
  }
  return COLUMNA_ADMIN[estado] ?? null;
}
