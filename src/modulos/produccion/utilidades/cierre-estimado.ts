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

/** `true` cuando el tiempo declarado supera el doble del estimado. */
export function requiereAprobacionExcesoEstimado(
  horasEstimadas: number,
  horasDeclaradas: number,
): boolean {
  if (!Number.isFinite(horasEstimadas) || horasEstimadas <= 0) return false;
  return horasDeclaradas > horasEstimadas * FACTOR_APROBACION_EXCESO_ESTIMADO;
}

/** Hora de conclusión propuesta: inicio + estimado. */
export function horaFinSugerida(inicio: Date | string, horasEstimadas: number): Date {
  const inicioFecha = inicio instanceof Date ? inicio : new Date(inicio);
  const horas = Number.isFinite(horasEstimadas) ? Math.max(horasEstimadas, 0) : 0;
  return new Date(inicioFecha.getTime() + horas * 3_600_000);
}
