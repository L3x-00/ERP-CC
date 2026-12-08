/**
 * Horas de una operación: programación vigente o reparto del tiempo estimado.
 *
 * La estimación de una sola operación nunca baja de 0.25 h: es el piso que ya
 * usan Planeación (`bolsa-planeacion-servicio`) y el cierre individual
 * (`privado.horas_estimadas_sesion`). Se conserva aquí para que el tablero de
 * lotes y el espacio del operador no diverjan.
 */
export function estimarHorasProceso(
  partida: { tiempo_estimado_minutos: number | string | null },
  programacion: { horasEstimadas: number } | null,
  totalMetas: number,
  tieneMeta: boolean,
): number {
  if (programacion && programacion.horasEstimadas > 0) {
    return Math.round(programacion.horasEstimadas * 100) / 100;
  }
  const horasPartida = Number(partida.tiempo_estimado_minutos ?? 0) / 60;
  const horas = tieneMeta ? horasPartida / Math.max(totalMetas, 1) : horasPartida;
  return Math.max(Math.round(horas * 100) / 100, 0.25);
}
