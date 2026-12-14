/** C10: formato de fechas, horas y turnos del espacio de operador. */

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;
const DIAS_LARGOS = [
  'domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado',
] as const;
const MESES_CORTOS = [
  'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
] as const;
const MESES_LARGOS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const;

const TURNOS: Record<string, string> = {
  matutino: 'Matutino',
  vespertino: 'Vespertino',
  nocturno: 'Nocturno',
};

/**
 * Parsea `YYYY-MM-DD` a mediodía local: evita que la zona horaria del taller
 * desplace el día al formatear (documento 24 oct, no 23 oct).
 */
export function fechaDia(fecha: string): Date {
  return new Date(`${fecha.slice(0, 10)}T12:00:00`);
}

export function etiquetaDiaCorto(fecha: string): string {
  const dia = fechaDia(fecha);
  return `${DIAS_CORTOS[dia.getDay()]} ${dia.getDate()} ${MESES_CORTOS[dia.getMonth()]}`;
}

export function etiquetaDiaLargo(fecha: string): string {
  const dia = fechaDia(fecha);
  return `${DIAS_LARGOS[dia.getDay()]} ${dia.getDate()} de ${MESES_LARGOS[dia.getMonth()]}`;
}

/** Fecha y hora local de una marca de tiempo ISO (`2026-10-25T14:30:00Z`). */
export function etiquetaFechaHora(marca: string | null): string {
  if (!marca) return 'sin cierre';
  const fecha = new Date(marca);
  if (Number.isNaN(fecha.getTime())) return 'fecha inválida';
  return `${fecha.getDate()} ${MESES_CORTOS[fecha.getMonth()]} · ${String(fecha.getHours()).padStart(2, '0')}:${String(fecha.getMinutes()).padStart(2, '0')}`;
}

/**
 * C31/A1: fecha y hora en la zona de negocio (Tijuana). `etiquetaFechaHora`
 * usa la zona del navegador; un operador fuera de Tijuana vería otro día.
 */
export function etiquetaFechaHoraNegocio(marca: string | null): string {
  if (!marca) return 'sin fecha registrada';
  const fecha = new Date(marca);
  if (Number.isNaN(fecha.getTime())) return 'fecha inválida';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Tijuana',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(fecha).replace('.', '');
}

/** Horas con un decimal cuando hace falta (`8 h`, `1.5 h`, `0.25 h`). */
export function horasLegibles(horas: number): string {
  if (!Number.isFinite(horas)) return '—';
  const redondeado = Math.round(horas * 100) / 100;
  return `${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(redondeado)} h`;
}

/**
 * Duración real de un bloque de pausa, en horas, truncada a minutos completos.
 *
 * El servidor rechaza cualquier tiempo real mayor al que duró la sesión pausada
 * (`horas_reales_exceden_sesion`). El máximo sugerido debe quedar siempre por
 * debajo de esa duración: redondear hacia arriba producía un valor mayor al
 * bloque y «Ajustar a X h» volvía a fallar en bucle (caso O-1126_09).
 * Truncar a minutos completos pierde menos de un minuto y da un texto claro.
 */
export function horasBloquePausa(sesion: {
  fechaInicio: string;
  fechaFin: string | null;
}): number | null {
  if (!sesion.fechaFin) return null;
  const inicio = new Date(sesion.fechaInicio).getTime();
  const fin = new Date(sesion.fechaFin).getTime();
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) return null;
  return Math.floor((fin - inicio) / 60_000) / 60;
}

/**
 * C31/A8: un bloque de menos de un minuto trunca a 0 h. Mostrar `max={0}` deja
 * el campo inutilizable; se ofrece un minuto como techo visible sin inventar
 * tiempo real (el texto sigue diciendo «menos de 1 min»).
 */
export function maximoHorasVisiblesBloque(horas: number | null): number | undefined {
  if (horas === null) return undefined;
  return horas > 0 ? horas : 1 / 60;
}

/** Usa el tiempo neto, sin exceder los minutos completos del bloque original. */
export function horasInicialesAvance(sesion: {
  fechaInicio: string;
  fechaFin: string | null;
  horasNetas: number;
}): number {
  return Math.min(sesion.horasNetas, horasBloquePausa(sesion) ?? sesion.horasNetas);
}

/**
 * Tiempo real de un bloque en un solo texto `h:mm`.
 *
 * Se trunca a minutos completos, igual que `horasBloquePausa`: ofrecer un
 * minuto de más vuelve a chocar con el tope real de la pausa.
 */
export function textoTiempoAvance(horas: number): string {
  const totalMinutos = Number.isFinite(horas) ? Math.max(0, Math.floor(horas * 60 + 1e-9)) : 0;
  return `${Math.floor(totalMinutos / 60)}:${String(totalMinutos % 60).padStart(2, '0')}`;
}

/**
 * Máscara `h:mm` tolerante al teclado numérico de la tablet: solo dígitos y
 * dos puntos. Sin dos puntos, los últimos dos dígitos son minutos
 * (`130` → `1:30`); con dos puntos se respeta lo que escribió el operador.
 */
export function mascaraTiempoAvance(texto: string): string {
  const dosPuntos = texto.indexOf(':');
  if (dosPuntos >= 0) {
    const horas = texto.slice(0, dosPuntos).replace(/\D/g, '').slice(0, 2);
    const minutos = texto.slice(dosPuntos + 1).replace(/\D/g, '').slice(0, 2);
    return `${horas === '' ? '0' : horas}:${minutos}`;
  }
  const digitos = texto.replace(/\D/g, '').slice(0, 4);
  if (digitos.length <= 2) return digitos;
  return `${digitos.slice(0, -2)}:${digitos.slice(-2)}`;
}

/**
 * Interpreta lo escrito en el campo único. Un texto vacío equivale a 0:00;
 * cualquier minuto fuera de 0–59 es inválido.
 */
export function interpretarTiempoAvance(
  texto: string,
): { horas: number; minutos: number } | null {
  const enmascarado = mascaraTiempoAvance(texto.trim());
  if (enmascarado === '') return { horas: 0, minutos: 0 };
  const [horasTexto, minutosTexto] = enmascarado.split(':');
  const horas = Number(horasTexto || 0);
  const minutos = Number(minutosTexto || 0);
  if (!Number.isInteger(horas) || !Number.isInteger(minutos) || minutos > 59) return null;
  return { horas, minutos };
}

/** Completa la captura a `h:mm` al salir del campo, sin inventar minutos. */
export function normalizarTiempoAvance(texto: string): string {
  const partes = interpretarTiempoAvance(texto);
  if (!partes) return texto;
  return textoTiempoAvance(partes.horas + partes.minutos / 60);
}

/**
 * C31/A15: tiempo acumulado en lenguaje de reloj, sin decimales que se puedan
 * leer como «0 horas con 91 minutos».
 */
export function tiempoAcumuladoLegible(horas: number): string {
  if (!Number.isFinite(horas) || horas <= 0) return '0 min';
  const minutos = Math.round(horas * 60);
  const horasEnteras = Math.floor(minutos / 60);
  const minutosSobrantes = minutos % 60;
  if (horasEnteras === 0) return `${minutosSobrantes} min`;
  if (minutosSobrantes === 0) return `${horasEnteras} h`;
  return `${horasEnteras} h ${minutosSobrantes} min`;
}

/** Duración corta y en lenguaje del piso: `4 min`, `1.5 h`, `menos de 1 min`. */
export function duracionLegible(horas: number): string {
  if (!Number.isFinite(horas) || horas <= 0) return 'menos de 1 min';
  const minutos = Math.round(horas * 60);
  if (minutos < 60) return `${minutos} min`;
  // Evitar que una fracción redondeada oculte el límite real del formulario.
  if (minutos % 6 !== 0) return Math.floor(minutos / 60) + ' h ' + (minutos % 60) + ' min';
  return horasLegibles(minutos / 60);
}

/**
 * C31/A16: la jornada descuenta la comida de 12:00 a 13:00 en hora de Tijuana.
 * Un bloque que cae ahí puede durar media hora y registrar cero horas netas.
 * El texto lo explica y da la salida real: corregir la hora de conclusión.
 */
const AVISO_COMIDA_SIN_HORAS =
  'Este bloque coincidió con la comida, de 12:00 a 13:00, que no se cuenta como tiempo de trabajo. Por eso aparecen 0 horas registradas. Si trabajaste durante la comida, corrige la hora de conclusión y vuelve a guardar.';

function minutosEnTijuana(marca: string): number | null {
  const fecha = new Date(marca);
  if (Number.isNaN(fecha.getTime())) return null;
  const partes = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Tijuana',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  const hora = Number(partes.find((parte) => parte.type === 'hour')?.value);
  const minuto = Number(partes.find((parte) => parte.type === 'minute')?.value);
  if (!Number.isFinite(hora) || !Number.isFinite(minuto)) return null;
  return hora * 60 + minuto;
}

export function avisoHorasComida(sesion: {
  fechaInicio: string;
  fechaFin: string | null;
  horasBrutas?: number | null;
  horasNetas: number;
}): string | null {
  if (!sesion.fechaFin || sesion.horasBrutas == null
    || sesion.horasBrutas <= 0 || sesion.horasNetas !== 0) return null;
  const inicio = minutosEnTijuana(sesion.fechaInicio);
  const fin = minutosEnTijuana(sesion.fechaFin);
  if (inicio === null || fin === null) return null;
  // Un bloque que cruza medianoche termina en número menor al de inicio.
  const finDelDia = fin < inicio ? fin + 24 * 60 : fin;
  return inicio < 13 * 60 && finDelDia > 12 * 60 ? AVISO_COMIDA_SIN_HORAS : null;
}

export function turnoLegible(turno: string): string {
  return TURNOS[turno] ?? turno;
}

export function tamanoLegible(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Texto de compromiso relativo a hoy: `vence hoy`, `en 3 días`, `vencida 2 días`. */
export function textoCompromiso(fechaCompromiso: string, hoy: string): string {
  const dias = Math.round(
    (fechaDia(fechaCompromiso).getTime() - fechaDia(hoy).getTime()) / 86_400_000,
  );
  if (dias === 0) return 'vence hoy';
  if (dias === 1) return 'vence mañana';
  if (dias > 1) return `en ${dias} días`;
  if (dias === -1) return 'vencida ayer';
  return `vencida hace ${Math.abs(dias)} días`;
}
