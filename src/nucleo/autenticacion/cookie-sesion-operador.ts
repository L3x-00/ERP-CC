import {
  SEGUNDOS_COOKIE_SESION_OPERADOR,
} from './constantes';
import {
  sesionOperadorEsDelegada,
  sesionOperadorExpirada,
  sesionOperadorVencidaAbsoluta,
} from './sesion';
import type { SesionOperador } from '@/modulos/autenticacion/tipos/indice';

/**
 * Opciones de la cookie de la terminal PIN.
 *
 * C10 (decisión del PO, 2026-11-30): en una fábrica pequeña la sesión de piso
 * no caduca por inactividad. La cookie es persistente para sobrevivir al cierre
 * o reinicio del navegador/tablet; el servidor sigue revocándola al rotar el PIN
 * o desactivar la cuenta. Solo usa APIs estándar para funcionar también en Edge.
 */
export function crearOpcionesCookieSesionPin(ahora: Date = new Date()): {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: '/';
  maxAge: number;
  expires: Date;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SEGUNDOS_COOKIE_SESION_OPERADOR,
    expires: new Date(ahora.getTime() + SEGUNDOS_COOKIE_SESION_OPERADOR * 1000),
  };
}

/**
 * Decides si la vista delegada debe respaldar la cookie actual antes de
 * reemplazarla: solo si hay una sesión PIN vigente y aún no existe respaldo.
 * Nunca respalda otra delegación ni pisa un respaldo anterior.
 */
export function debeRespaldarSesionPin(
  sesionActual: SesionOperador | null,
  hayRespaldo: boolean,
  ahora: Date = new Date(),
): boolean {
  return !hayRespaldo && sesionRespaldadaEsRestaurable(sesionActual, ahora);
}

/**
 * El respaldo solo se restaura si sigue siendo una sesión PIN vigente. Así una
 * cookie vieja no resucita a un operador anterior.
 */
export function sesionRespaldadaEsRestaurable(
  sesionRespaldada: SesionOperador | null,
  ahora: Date = new Date(),
): boolean {
  return sesionRespaldada !== null
    && !sesionOperadorEsDelegada(sesionRespaldada)
    && !sesionOperadorExpirada(sesionRespaldada, ahora)
    && !sesionOperadorVencidaAbsoluta(sesionRespaldada, ahora);
}
