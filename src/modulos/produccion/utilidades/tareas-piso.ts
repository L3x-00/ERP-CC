import type { ProcesoEspacioOperador as Proceso } from '../tipos/espacio-operador';
import type { LoteTablero } from '../tipos/corridas';

export type AvisoPiso = { id: string; titulo: string; mensaje: string; leida: boolean; enlace: string | null };
export interface TareaPiso {
  proceso: Proceso;
  lote?: LoteTablero;
  accion: string;
  motivo: string;
  avance: boolean;
}

/** La cola se deriva del tablero actual. Leer un aviso nunca completa el trabajo. */
export function tareasPiso(procesos: Proceso[], lotes: LoteTablero[], titular: string): TareaPiso[] {
  const tareas = new Map<string, TareaPiso>();
  for (const proceso of procesos) {
    const reserva = proceso.reclamo?.estado === 'activo' ? proceso.reclamo : null;
    const ultima = proceso.sesionActiva ?? proceso.ultimaSesion;
    const sesion = ultima && !ultima.sesionInvalida && !ultima.recursoLiberado &&
      ultima.estadoSesion !== 'finalizada' ? ultima : null;
    const lote = lotes.find(l => l.id === proceso.loteId);
    if (reserva && reserva.operadorId !== titular) continue;
    if (lote?.sesion && lote.sesion.operadorId !== titular) continue;
    if (!reserva && proceso.responsableId !== titular && sesion?.operadorId !== titular && lote?.sesion?.operadorId !== titular) continue;
    if (sesion && sesion.operadorId !== titular && !reserva?.reasignacionCorrelationId) continue;
    if (lote && ['COMPLETADA','CANCELADA'].includes(lote.estado)) continue;
    const propia = sesion?.operadorId === titular ? sesion : null;
    const avance = Boolean(lote?.sesion?.pendienteActualizacionAvance ?? propia?.pendienteActualizacionAvance);
    if (!avance && !propia && !lote?.sesion && (proceso.procesoCompleto || proceso.columna === 'lista')) continue;
    const clave = lote?.id ?? proceso.id;
    const pausa = lote ? lote.estado === 'PAUSADA' : propia?.estadoSesion === 'pausada';
    const marcha = lote ? lote.estado === 'EN_PROCESO' : propia?.estadoSesion === 'activa';
    const accion = avance ? 'Actualizar avance' : pausa ? 'Revisar pausa' : marcha ? 'Ver avance'
      : reserva?.reasignacionCorrelationId ? 'Revisar relevo' : 'Ver trabajo';
    const motivo = avance ? 'Terminó tu jornada. Confirma las piezas y el tiempo.'
      : pausa && (propia?.motivoPausa === 'PAUSA_ADMIN' || lote?.sesion?.motivoPausa === 'PAUSA_ADMIN')
        ? 'Espera la autorización de Planeación para reanudar.'
      : pausa ? propia?.motivoPausaNota || 'Trabajo en pausa'
      : marcha ? 'En curso' : proceso.equipoOcupadoPor ? 'Máquina ocupada'
      : proceso.piezasDisponibles === 0 ? 'En espera del proceso anterior'
      : proceso.programacion ? 'Programado para ' + proceso.programacion.fecha : 'Trabajo reservado';
    if (!tareas.has(clave) || avance) tareas.set(clave, { proceso, lote, accion, motivo, avance });
  }
  return [...tareas.values()].sort((a, b) => Number(b.avance) - Number(a.avance));
}
