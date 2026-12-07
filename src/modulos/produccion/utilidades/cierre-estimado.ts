/**
 * Regla de cierre por estimado: una sesión olvidada no debe inflar las horas
 * del día. El inicio es un dato del taller y no se edita; lo que se corrige es
 * la hora real de conclusión.
 *
 * El margen y el factor son los mismos en la interfaz y en PostgreSQL
 * (`privado.validar_cierre_estimado_sesion`). Cambiarlos aquí exige cambiar la
 * migración en la misma tanda.
 */
import { calcularHorasSesion } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';

/** Margen sobre el estimado antes de pedir la hora real de conclusión. */
export const MARGEN_CIERRE_ESTIMADO_HORAS = 1;

/** A partir de este múltiplo del estimado se exige aprobación de supervisor. */
export const FACTOR_APROBACION_EXCESO_ESTIMADO = 2;

/**
 * Piso absoluto del exceso para pedir aprobación. Con estimados por debajo de
 * una hora el doble se alcanza demasiado pronto (0.5 h para una operación de
 * 0.25 h), así que la aprobación solo se pide cuando el exceso real supera una
 * hora completa. El piso no relaja los estimados de una hora o más.
 */
export const PISO_APROBACION_EXCESO_HORAS = 1;

/**
 * Fracción del estimado a partir de la cual se ofrece corregir la hora real.
 * Antes de ese punto el cierre normal ya registra el tiempo correcto y el
 * enlace solo distrae al operador.
 */
export const FRACCION_MINIMA_CORRECCION_HORA = 0.5;

/**
 * Horas netas entre dos instantes, con la misma comida de 12 a 13 que descuenta
 * el servidor. Devuelve 0 si el rango no es válido para no romper la UI.
 */
export function horasNetasEntre(inicio: Date | string, fin: Date | string): number {
  const inicioFecha = inicio instanceof Date ? inicio : new Date(inicio);
  const finFecha = fin instanceof Date ? fin : new Date(fin);
  if (
    Number.isNaN(inicioFecha.getTime())
    || Number.isNaN(finFecha.getTime())
    || finFecha.getTime() < inicioFecha.getTime()
  ) {
    return 0;
  }
  return calcularHorasSesion(inicioFecha, finFecha).horasNetas;
}

/** `true` cuando el tiempo transcurrido ya obliga a declarar la hora real. */
export function excedeUmbralCierreEstimado(
  horasEstimadas: number,
  horasTranscurridas: number,
): boolean {
  if (!Number.isFinite(horasEstimadas) || horasEstimadas <= 0) return false;
  return horasTranscurridas > horasEstimadas + MARGEN_CIERRE_ESTIMADO_HORAS;
}

/**
 * `true` cuando ya pasó al menos la mitad del estimado. Solo ahí tiene sentido
 * ofrecer «Corregir hora real»: un cierre recién iniciado no acumuló tiempo de
 * más que valga la pena corregir.
 */
export function ameritaCorreccionHoraReal(
  horasEstimadas: number,
  horasTranscurridas: number,
): boolean {
  if (!Number.isFinite(horasEstimadas) || horasEstimadas <= 0) return false;
  return horasTranscurridas >= horasEstimadas * FRACCION_MINIMA_CORRECCION_HORA;
}

/**
 * `true` cuando la hora declarada es una corrección real: estrictamente
 * anterior al instante de referencia (el reloj del servidor al confirmar).
 * Dejar la hora actual no es una corrección y no debe etiquetarse como olvido.
 */
export function esCorreccionHoraReal(
  horaDeclarada: Date | string,
  ahora: Date | string,
): boolean {
  const declarada = horaDeclarada instanceof Date ? horaDeclarada : new Date(horaDeclarada);
  const referencia = ahora instanceof Date ? ahora : new Date(ahora);
  if (Number.isNaN(declarada.getTime()) || Number.isNaN(referencia.getTime())) return false;
  return declarada.getTime() < referencia.getTime();
}

/**
 * `true` cuando el tiempo declarado exige aprobación de supervisor: supera el
 * doble del estimado y, además, el exceso real supera una hora completa salvo
 * que el estimado ya sea de una hora o más. Misma regla que
 * `privado.requiere_aprobacion_exceso_estimado`.
 */
export function requiereAprobacionExcesoEstimado(
  horasEstimadas: number,
  horasDeclaradas: number,
): boolean {
  if (!Number.isFinite(horasEstimadas) || horasEstimadas <= 0) return false;
  if (horasDeclaradas <= horasEstimadas * FACTOR_APROBACION_EXCESO_ESTIMADO) return false;
  return horasEstimadas >= 1
    || horasDeclaradas > horasEstimadas + PISO_APROBACION_EXCESO_HORAS;
}

/** Hora de conclusión propuesta: inicio + estimado. */
export function horaFinSugerida(inicio: Date | string, horasEstimadas: number): Date {
  const inicioFecha = inicio instanceof Date ? inicio : new Date(inicio);
  const horas = Number.isFinite(horasEstimadas) ? Math.max(horasEstimadas, 0) : 0;
  return new Date(inicioFecha.getTime() + horas * 3_600_000);
}
