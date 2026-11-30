/** Minutos de vigencia de la vista delegada de un administrador en piso. */
export const TIMEOUT_SESION_OPERADOR_MINUTOS = 15;

/**
 * Días que dura la cookie de la terminal PIN. La sesión no caduca por tiempo:
 * el servidor solo la revoca al rotar el PIN o desactivar la cuenta. 400 es el
 * tope que aceptan los navegadores basados en Chromium.
 */
export const DIAS_COOKIE_SESION_OPERADOR = 400;

/** Segundos equivalentes a `DIAS_COOKIE_SESION_OPERADOR`. */
export const SEGUNDOS_COOKIE_SESION_OPERADOR = DIAS_COOKIE_SESION_OPERADOR * 24 * 60 * 60;

/**
 * Vigencia máxima absoluta de una sesión de operador, contada desde
 * `iniciadaEn`. Aunque la sesión se renueve cada 15 minutos, no puede
 * heredarse entre turnos ni prolongarse indefinidamente.
 */
export const MAXIMO_SESION_OPERADOR_MINUTOS = 8 * 60;

/** Horas de vigencia de sesión admin/ventas/gerente. */
export const TIMEOUT_SESION_ADMIN_HORAS = 24;

/** Longitud exacta del PIN de operador: seis dígitos. */
export const PIN_LONGITUD = 6;

/** Longitud mínima del PIN de operador (igual a la exacta). */
export const PIN_LONGITUD_MINIMA = PIN_LONGITUD;

/** Longitud máxima del PIN de operador (igual a la exacta). */
export const PIN_LONGITUD_MAXIMA = PIN_LONGITUD;

/** Intentos máximos de login antes de bloqueo temporal. */
export const INTENTOS_LOGIN_MAXIMOS = 5;

/** Minutos de bloqueo tras alcanzar INTENTOS_LOGIN_MAXIMOS. */
export const BLOQUEO_LOGIN_MINUTOS = 15;

/** Nombre de la cookie de sesión de operador (httpOnly). */
export const COOKIE_SESION_OPERADOR = 'sesion_operador';

/**
 * Cookie que guarda la sesión PIN previa mientras un administrador usa la vista
 * delegada en la misma terminal. Se restaura al cerrar o vencer la delegación.
 */
export const COOKIE_SESION_OPERADOR_RESPALDO = 'sesion_operador_respaldo';

/** Rondas de sal para hash bcrypt del PIN. */
export const RONDAS_SAL_BCRYPT = 10;
