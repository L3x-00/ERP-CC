import { describe, expect, it } from 'vitest';

import {
  ahoraHoraInputNegocio,
  horaFinEsFutura,
  resolverHoraFinSesion,
} from '@/modulos/produccion/utilidades/horas-extra';
import {
  ErrorProduccion,
  mensajeErrorSesion,
} from '@/modulos/produccion/servicios/sesiones-servicio';

describe('A20.1 — hora de conclusión en zona del taller', () => {
  it('precarga la hora de Tijuana aunque el proceso esté en otra zona', () => {
    expect(ahoraHoraInputNegocio(new Date('2026-11-21T03:01:00.000Z'))).toBe('19:01');
    expect(ahoraHoraInputNegocio(new Date('2026-07-01T18:00:00.000Z'))).toBe('11:00');
  });

  it('detecta una hora adelantada más allá de los dos minutos de tolerancia', () => {
    const ahora = new Date('2026-11-21T03:01:00.000Z');
    expect(horaFinEsFutura('19:01', '2026-11-20', ahora)).toBe(false);
    expect(horaFinEsFutura('19:03', '2026-11-20', ahora)).toBe(false);
    expect(horaFinEsFutura('19:10', '2026-11-20', ahora)).toBe(true);
  });

  it('no marca como futura una hora de un día anterior', () => {
    expect(horaFinEsFutura('11:00', '2026-10-28', new Date('2026-11-20T20:00:00.000Z')))
      .toBe(false);
  });
});

describe('A20.4 — hora de fin contra una sesión concreta', () => {
  const inicioTarde = '2026-11-20T18:00:00.000Z'; // 10:00 en Tijuana
  const ahoraTarde = new Date('2026-11-20T21:00:00.000Z'); // 13:00 en Tijuana

  it('acepta una hora del mismo día entre el inicio y ahora', () => {
    expect(resolverHoraFinSesion('12:30', inicioTarde, ahoraTarde)).toEqual({
      valor: '2026-11-20T12:30',
      instante: new Date('2026-11-20T20:30:00.000Z'),
    });
  });

  it('rechaza una hora adelantada y una anterior al inicio', () => {
    expect(resolverHoraFinSesion('13:30', inicioTarde, ahoraTarde)).toBeNull();
    expect(resolverHoraFinSesion('09:00', inicioTarde, ahoraTarde)).toBeNull();
    expect(resolverHoraFinSesion('', inicioTarde, ahoraTarde)).toBeNull();
  });

  it('resuelve la madrugada de un turno nocturno con el día siguiente', () => {
    const inicioNoche = '2026-11-21T06:00:00.000Z'; // 22:00 del 20 en Tijuana
    const ahoraMadrugada = new Date('2026-11-21T14:00:00.000Z'); // 06:00 del 21

    expect(resolverHoraFinSesion('02:00', inicioNoche, ahoraMadrugada)).toEqual({
      valor: '2026-11-21T02:00',
      instante: new Date('2026-11-21T10:00:00.000Z'),
    });
    expect(resolverHoraFinSesion('23:00', inicioNoche, ahoraMadrugada)).toEqual({
      valor: '2026-11-20T23:00',
      instante: new Date('2026-11-21T07:00:00.000Z'),
    });
  });
});

describe('A20.3 — mensaje concreto para la hora adelantada', () => {
  it('explica qué pasó en lugar de mostrar el código o un texto corto', () => {
    expect(mensajeErrorSesion(new ErrorProduccion('fecha_fin_futura')))
      .toContain('La hora de conclusión está adelantada');
  });
});
