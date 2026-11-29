/**
 * CUELLOS §9: la jornada laboral es 0 h el domingo y 4 h el sábado. En un día
 * cerrado `reclamar_proceso_operador` rechaza el inicio con
 * `proceso_excede_jornada`, así que una prueba que se conforme con el día del
 * dispositivo falla solo cuando la suite corre en fin de semana.
 *
 * El operador puede elegir el día de la jornada, así que las pruebas eligen el
 * siguiente día laboral (lunes a viernes) para no depender de la fecha del CI.
 */
export function diaDeJornada(): string {
  const hoy = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tijuana',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // Mediodía UTC: el desplazamiento de días nunca cruza el cambio de fecha.
  const fecha = new Date(`${hoy}T12:00:00Z`);
  while (fecha.getUTCDay() === 0 || fecha.getUTCDay() === 6) {
    fecha.setUTCDate(fecha.getUTCDate() + 1);
  }
  return fecha.toISOString().slice(0, 10);
}
