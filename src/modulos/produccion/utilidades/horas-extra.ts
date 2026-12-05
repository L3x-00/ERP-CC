/**
 * Regla D2-A/C18/C20: al cerrar, se suman las horas netas de TODAS las sesiones
 * del operador en el día laboral de Tijuana (8 h corridas, comida descontada). Si el total
 * supera la jornada, la RPC exige autorización. Reanudar el mismo día no reinicia
 * el contador. El aviso es informativo: la base decide y consume la autorización.
 */
import { fechaLocalNegocio, sumarDiasFecha } from '@/compartido/utilidades/fecha-negocio';
import { fechaHoraLocalTallerAIso, ZONA_HORARIA_TALLER } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';
import { tiempoAcumuladoLegible } from '@/modulos/produccion/utilidades/formato-operador';

export const HORAS_JORNADA_PREDETERMINADA = 8;

/** Zona de la planta; el cierre siempre se guarda en este reloj. */
export const ZONA_HORARIA_PLANTA = ZONA_HORARIA_TALLER;

/** Horas transcurridas desde el inicio de la sesión, nunca negativas. */
export function horasTranscurridasSesion(fechaInicio: string, ahora: Date): number {
  const inicio = new Date(fechaInicio).getTime();
  if (!Number.isFinite(inicio)) return 0;
  return Math.max(0, (ahora.getTime() - inicio) / 3_600_000);
}

/**
 * C27: valor para un campo `datetime-local` con la hora local del dispositivo
 * (AAAA-MM-DDTHH:mm). Prellena la hora real de conclusión sin inventar un
 * instante distinto al reloj del taller.
 */
export function ahoraLocalDatetimeInput(ahora: Date = new Date()): string {
  const dos = (valor: number): string => String(valor).padStart(2, '0');
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`
    + `T${dos(ahora.getHours())}:${dos(ahora.getMinutes())}`;
}

/**
 * C31/A13: el operador solo teclea la hora. La fecha se deriva del día de
 * negocio (Tijuana) para no pedir día/mes que él no necesita decidir.
 */
export function ahoraHoraInput(ahora: Date = new Date()): string {
  const dos = (valor: number): string => String(valor).padStart(2, '0');
  return `${dos(ahora.getHours())}:${dos(ahora.getMinutes())}`;
}

/**
 * C31/A20: la hora del campo se interpreta en America/Tijuana, así que el valor
 * precargado debe venir de esa zona y no del reloj del dispositivo.
 */
export function ahoraHoraInputNegocio(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Tijuana',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ahora);
  const hora = partes.find((parte) => parte.type === 'hour')?.value ?? '00';
  const minuto = partes.find((parte) => parte.type === 'minute')?.value ?? '00';
  return `${hora}:${minuto}`;
}

/**
 * C31/A20: misma tolerancia de dos minutos que `registrar_hora_fin_sesion`.
 * Se comprueba antes de la RPC para no rechazar un cierre por una hora que el
 * navegador veía correcta pero que, en hora del taller, cae en el futuro.
 */
export function horaFinEsFutura(
  hora: string,
  fechaNegocio: string,
  ahora: Date = new Date(),
): boolean {
  if (!/^\d{2}:\d{2}$/u.test(hora)) return false;
  const marca = fechaHoraLocalTallerAIso(`${fechaNegocio.slice(0, 10)}T${hora.slice(0, 5)}`);
  return new Date(marca).getTime() > ahora.getTime() + 120_000;
}

/** Compone `AAAA-MM-DDTHH:mm` con la fecha de negocio de la sesión. */
export function fechaHoraNegocioDesdeHora(
  hora: string,
  fecha: string = fechaLocalNegocio(),
): string {
  return `${fecha.slice(0, 10)}T${hora.slice(0, 5)}`;
}

/**
 * C31/A20: resuelve una hora mural del taller contra una sesión concreta.
 * Prueba el día de inicio y el siguiente (turnos que cruzan medianoche) y
 * devuelve el primer instante que cae entre el inicio y la hora actual más la
 * tolerancia de dos minutos que aplica `registrar_hora_fin_sesion`.
 * Devuelve `null` si la hora no es válida para esa sesión.
 */
export function resolverHoraFinSesion(
  hora: string,
  fechaInicioSesion: string,
  ahora: Date = new Date(),
): { valor: string; instante: Date } | null {
  if (!/^\d{2}:\d{2}$/u.test(hora)) return null;
  const inicio = new Date(fechaInicioSesion);
  if (Number.isNaN(inicio.getTime())) return null;
  const fechaInicio = fechaLocalNegocio(inicio);
  const limite = ahora.getTime() + 120_000;
  for (const fecha of [fechaInicio, sumarDiasFecha(fechaInicio, 1)]) {
    const valor = `${fecha}T${hora.slice(0, 5)}`;
    const instante = new Date(fechaHoraLocalTallerAIso(valor));
    if (Number.isNaN(instante.getTime())) continue;
    if (instante.getTime() >= inicio.getTime() && instante.getTime() <= limite) {
      return { valor, instante };
    }
  }
  return null;
}

/** Motivos por los que una fecha y hora de fin no sirven para la sesión. */
export type MotivoFinSesionInvalido = 'formato' | 'anterior_inicio' | 'futuro';

export type AnalisisFinSesion =
  | { ok: true; valor: string; instante: Date }
  | { ok: false; motivo: MotivoFinSesionInvalido };

/**
 * C32: resuelve la fecha y la hora del taller que el operador declaró como fin.
 * A diferencia de `resolverHoraFinSesion`, respeta el día elegido: una sesión
 * que terminó el día anterior se cierra con su fecha real y no infla el tiempo
 * hasta hoy. Valida el mismo rango que `registrar_hora_fin_sesion`.
 */
export function analizarFinSesionEnPlanta(
  fecha: string,
  hora: string,
  fechaInicioSesion: string,
  ahora: Date = new Date(),
): AnalisisFinSesion {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(fecha) || !/^\d{2}:\d{2}$/u.test(hora)) {
    return { ok: false, motivo: 'formato' };
  }
  const inicio = new Date(fechaInicioSesion);
  if (Number.isNaN(inicio.getTime())) return { ok: false, motivo: 'formato' };
  const valor = `${fecha}T${hora.slice(0, 5)}`;
  let instante: Date;
  try {
    instante = new Date(fechaHoraLocalTallerAIso(valor));
  } catch {
    return { ok: false, motivo: 'formato' };
  }
  if (Number.isNaN(instante.getTime())) return { ok: false, motivo: 'formato' };
  if (instante.getTime() < inicio.getTime()) return { ok: false, motivo: 'anterior_inicio' };
  if (instante.getTime() > ahora.getTime() + 120_000) return { ok: false, motivo: 'futuro' };
  return { ok: true, valor, instante };
}

/** Valor `AAAA-MM-DDTHH:mm` del taller para un instante concreto. */
export function valorDatetimeLocalPlanta(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return '';
  return `${fechaLocalEnZona(fecha, ZONA_HORARIA_PLANTA)}T${horaEnZona(fecha, ZONA_HORARIA_PLANTA)}`;
}

/**
 * Fin que se precarga en el cierre: el corte de jornada si la sesión está
 * pausada, el inicio más el estimado si ese momento ya pasó, o el reloj actual.
 * Devuelve fecha y hora juntas para no perder el día cuando la sesión cruzó la
 * medianoche o quedó abierta de un día anterior.
 */
export function valorFinPrellenadoSesion(
  fechaInicioSesion: string,
  ahora: Date,
  limiteHoras: number,
  finJornada: Date | null,
): string {
  const inicio = new Date(fechaInicioSesion);
  if (finJornada && !Number.isNaN(finJornada.getTime())
    && (Number.isNaN(inicio.getTime()) || finJornada.getTime() >= inicio.getTime())) {
    return valorDatetimeLocalPlanta(finJornada);
  }
  if (Number.isNaN(inicio.getTime())) return '';
  const horas = Number.isFinite(limiteHoras) ? Math.max(limiteHoras, 0) : 0;
  const finEstimado = new Date(inicio.getTime() + horas * 3_600_000);
  const referencia = horas > 0 && finEstimado.getTime() <= ahora.getTime()
    ? finEstimado
    : ahora;
  return valorDatetimeLocalPlanta(referencia);
}

/**
 * `true` cuando la sesión ya alcanzó la jornada y probablemente el cierre pida
 * autorización. No garantiza el bloqueo: las pausas reducen las horas netas.
 */
export function sesionCercaDeJornada(
  fechaInicio: string,
  ahora: Date,
  jornada: number = HORAS_JORNADA_PREDETERMINADA,
): boolean {
  return horasTranscurridasSesion(fechaInicio, ahora) >= jornada;
}

/** Texto accionable que explica qué hacer si el cierre pide horas extra. */
export const AYUDA_HORAS_EXTRA =
  'La jornada es corrida de 8 horas (la comida de 12 a 1 no se cuenta). Si el tiempo neto acumulado del día supera esas 8 horas, el cierre te pedirá justificar el exceso o pedir aprobación en Producción → Horas extra. Reanudar el mismo día no reinicia el contador; la sesión también se pausa sola al cumplir la jornada.';

/** Desglose con el que se explica de dónde salen las horas de la jornada. */
export type DesgloseJornada = {
  jornadaHoras: number;
  horasPrevias: number;
  horasSesion: number;
};

/**
 * Texto único para el aviso de pausa y la cabecera del cierre. El operador
 * necesita ver que la jornada es del DÍA: lo ya trabajado en otros lotes más
 * lo de este lote, no un tope nuevo por lote.
 */
export function textoDesgloseJornada({
  jornadaHoras,
  horasPrevias,
  horasSesion,
}: DesgloseJornada): string {
  const jornada = tiempoAcumuladoLegible(jornadaHoras);
  const previas = tiempoAcumuladoLegible(horasPrevias);
  const sesion = tiempoAcumuladoLegible(horasSesion);
  if (horasPrevias >= jornadaHoras) {
    return `Jornada ${jornada} ya cubierta por ${previas} previas en otros lotes; este lote suma ${sesion} extra.`;
  }
  return `Jornada ${jornada} = ${previas} previas en otros lotes + ${sesion} de este lote.`;
}

type PartesZona = {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
};

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

function partesEnZona(fecha: Date, zona: string): PartesZona {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  const valor = (tipo: Intl.DateTimeFormatPartTypes): number => {
    const parte = partes.find((actual) => actual.type === tipo)?.value;
    if (!parte) throw new Error(`No se pudo leer la zona horaria ${zona}`);
    return Number(parte);
  };
  return {
    anio: valor('year'),
    mes: valor('month'),
    dia: valor('day'),
    hora: valor('hour'),
    minuto: valor('minute'),
    segundo: valor('second'),
  };
}

/**
 * Zona del dispositivo. Se prefiere la zona IANA que reporta el navegador; si
 * no está disponible (navegador antiguo o entorno de prueba), se asume la
 * planta para no mostrar avisos de conversión falsos.
 */
export function zonaHorariaDispositivo(): string {
  try {
    const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zona && zona.trim().length > 0 ? zona : ZONA_HORARIA_PLANTA;
  } catch {
    return ZONA_HORARIA_PLANTA;
  }
}

export function zonasEquivalentes(primera: string, segunda: string): boolean {
  return primera.trim().toLowerCase() === segunda.trim().toLowerCase();
}

/** Hora mural (`HH:mm`) de un instante en la zona indicada. */
export function horaEnZona(fecha: Date, zona: string): string {
  const partes = partesEnZona(fecha, zona);
  return `${dosDigitos(partes.hora)}:${dosDigitos(partes.minuto)}`;
}

/** Fecha mural (`AAAA-MM-DD`) de un instante en la zona indicada. */
export function fechaLocalEnZona(fecha: Date, zona: string): string {
  const partes = partesEnZona(fecha, zona);
  return `${partes.anio}-${dosDigitos(partes.mes)}-${dosDigitos(partes.dia)}`;
}

/**
 * Convierte una hora mural de la zona indicada al instante real y devuelve la
 * hora equivalente en la planta. Respeta el horario de verano de ambas zonas
 * porque el offset se resuelve con `Intl` en la fecha concreta.
 */
export function convertirHoraLocalAHoraPlanta(
  hora: string,
  fecha: string,
  zonaOrigen: string,
): { horaPlanta: string; valorPlanta: string; instante: Date } | null {
  if (!/^\d{2}:\d{2}$/u.test(hora)) return null;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(fecha.slice(0, 10));
  if (!coincidencia) return null;
  const mural = Date.UTC(
    Number(coincidencia[1]),
    Number(coincidencia[2]) - 1,
    Number(coincidencia[3]),
    Number(hora.slice(0, 2)),
    Number(hora.slice(3, 5)),
  );
  try {
    const aproximado = new Date(mural);
    const partes = partesEnZona(aproximado, zonaOrigen);
    const muralAproximado = Date.UTC(
      partes.anio,
      partes.mes - 1,
      partes.dia,
      partes.hora,
      partes.minuto,
      partes.segundo,
    );
    const instante = new Date(mural - (muralAproximado - mural));
    if (Number.isNaN(instante.getTime())) return null;
    const horaPlanta = horaEnZona(instante, ZONA_HORARIA_PLANTA);
    // La fecha del valor también es la de la planta: en zonas muy al este el
    // día local del operador puede ser distinto al de Tijuana.
    return {
      horaPlanta,
      valorPlanta: `${fechaLocalEnZona(instante, ZONA_HORARIA_PLANTA)}T${horaPlanta}`,
      instante,
    };
  } catch {
    return null;
  }
}

/**
 * Interpreta la hora que tecleó un operador en su zona y la resuelve contra una
 * sesión concreta. Prueba el día local del inicio y el siguiente (sesiones que
 * cruzan medianoche) y solo acepta instantes entre el inicio y la hora actual,
 * con la misma tolerancia de dos minutos del cierre.
 */
export function resolverHoraLocalEnSesion(
  hora: string,
  fechaInicioSesion: string,
  zonaOrigen: string,
  ahora: Date = new Date(),
): { horaPlanta: string; valorPlanta: string; instante: Date } | null {
  const inicio = new Date(fechaInicioSesion);
  if (Number.isNaN(inicio.getTime())) return null;
  const fechaBase = fechaLocalEnZona(inicio, zonaOrigen);
  const limite = ahora.getTime() + 120_000;
  for (const fecha of [fechaBase, sumarDiasFecha(fechaBase, 1)]) {
    const conversion = convertirHoraLocalAHoraPlanta(hora, fecha, zonaOrigen);
    if (!conversion) continue;
    const instante = conversion.instante.getTime();
    if (instante >= inicio.getTime() && instante <= limite) return conversion;
  }
  return null;
}

/**
 * C32: convierte la hora local del operador usando el día de la planta que él
 * eligió. La fecha local equivalente puede ser el día anterior o el siguiente
 * (por ejemplo, 22:50 del 3 en Tijuana son las 01:50 del 4 en Lima), así que se
 * prueban los días vecinos y se acepta solo la conversión que cae en la fecha
 * de la planta y dentro de la sesión.
 */
export function resolverHoraLocalEnFechaPlanta(
  hora: string,
  fechaPlanta: string,
  fechaInicioSesion: string,
  zonaOrigen: string,
  ahora: Date = new Date(),
): { horaPlanta: string; valorPlanta: string; instante: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(fechaPlanta)) return null;
  const inicio = new Date(fechaInicioSesion);
  if (Number.isNaN(inicio.getTime())) return null;
  const fechaInicioLocal = fechaLocalEnZona(inicio, zonaOrigen);
  const candidatas = new Set([
    fechaPlanta,
    sumarDiasFecha(fechaPlanta, -1),
    sumarDiasFecha(fechaPlanta, 1),
    fechaInicioLocal,
    sumarDiasFecha(fechaInicioLocal, 1),
  ]);
  const limite = ahora.getTime() + 120_000;
  for (const fecha of candidatas) {
    const conversion = convertirHoraLocalAHoraPlanta(hora, fecha, zonaOrigen);
    if (!conversion) continue;
    if (fechaLocalEnZona(conversion.instante, ZONA_HORARIA_PLANTA) !== fechaPlanta) continue;
    const instante = conversion.instante.getTime();
    if (instante >= inicio.getTime() && instante <= limite) return conversion;
  }
  return null;
}
