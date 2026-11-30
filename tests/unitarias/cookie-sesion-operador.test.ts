import { describe, expect, it } from 'vitest';
import {
  DIAS_COOKIE_SESION_OPERADOR,
  SEGUNDOS_COOKIE_SESION_OPERADOR,
} from '@/nucleo/autenticacion/constantes';
import {
  crearOpcionesCookieSesionPin,
  debeRespaldarSesionPin,
  sesionRespaldadaEsRestaurable,
} from '@/nucleo/autenticacion/cookie-sesion-operador';
import type { SesionOperador } from '@/modulos/autenticacion/tipos/indice';

const AHORA = new Date('2026-11-30T12:00:00.000Z');

function crearSesion(sobrescribir?: Partial<SesionOperador>): SesionOperador {
  return {
    usuarioId: '00000000-0000-4000-8000-000000000002',
    nombreUsuario: 'Operador Uno',
    iniciadaEn: '2026-11-30T06:00:00.000Z',
    ultimaActividadEn: '2026-11-30T06:00:00.000Z',
    timeoutMinutos: 15,
    modo: 'pin',
    ...sobrescribir,
  };
}

describe('cookie de la terminal PIN', () => {
  it('persiste 400 días y conserva las protecciones de la cookie', () => {
    const opciones = crearOpcionesCookieSesionPin(AHORA);

    expect(DIAS_COOKIE_SESION_OPERADOR).toBe(400);
    expect(opciones.maxAge).toBe(SEGUNDOS_COOKIE_SESION_OPERADOR);
    expect(opciones.expires.getTime() - AHORA.getTime()).toBe(
      SEGUNDOS_COOKIE_SESION_OPERADOR * 1000,
    );
    expect(opciones.httpOnly).toBe(true);
    expect(opciones.sameSite).toBe('lax');
    expect(opciones.path).toBe('/');
  });
});

describe('respaldo de la vista delegada', () => {
  it('respalda solo una sesión PIN y solo si aún no hay respaldo', () => {
    expect(debeRespaldarSesionPin(crearSesion(), false, AHORA)).toBe(true);
    expect(debeRespaldarSesionPin(crearSesion(), true, AHORA)).toBe(false);
    expect(debeRespaldarSesionPin(null, false, AHORA)).toBe(false);
    expect(debeRespaldarSesionPin(crearSesion({ modo: 'delegada' }), false, AHORA)).toBe(false);
  });

  it('restaura únicamente un respaldo PIN vigente', () => {
    expect(sesionRespaldadaEsRestaurable(crearSesion(), AHORA)).toBe(true);
    expect(sesionRespaldadaEsRestaurable(null, AHORA)).toBe(false);
    expect(sesionRespaldadaEsRestaurable(crearSesion({ modo: 'delegada' }), AHORA)).toBe(false);
    // Una delegación vencida tampoco es un respaldo restaurable.
    expect(sesionRespaldadaEsRestaurable(crearSesion({
      modo: 'delegada',
      administradorId: '00000000-0000-4000-8000-000000000003',
      nombreAdministrador: 'Administradora',
      motivoDelegacion: 'Revisión',
      expiraEn: '2026-11-30T11:00:00.000Z',
    }), AHORA)).toBe(false);
  });
});
