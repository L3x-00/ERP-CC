import { describe, expect, it } from 'vitest';
import {
  analizarFinSesionEnPlanta,
  convertirHoraLocalAHoraPlanta,
  resolverHoraLocalEnFechaPlanta,
  resolverHoraLocalEnSesion,
  textoDesgloseJornada,
  valorFinPrellenadoSesion,
} from '@/modulos/produccion/utilidades/horas-extra';

describe('conversión de zona horaria del operador', () => {
  it('convierte la hora de Perú a la hora de Tijuana en invierno', () => {
    const conversion = convertirHoraLocalAHoraPlanta(
      '10:50',
      '2026-12-04',
      'America/Lima',
    );

    expect(conversion?.horaPlanta).toBe('07:50');
    expect(conversion?.valorPlanta).toBe('2026-12-04T07:50');
    expect(conversion?.instante.toISOString()).toBe('2026-12-04T15:50:00.000Z');
  });

  it('respeta el horario de verano de Tijuana', () => {
    // En julio Tijuana está en UTC-7 y Lima en UTC-5: la diferencia es 2 h.
    const conversion = convertirHoraLocalAHoraPlanta(
      '10:50',
      '2026-07-15',
      'America/Lima',
    );

    expect(conversion?.horaPlanta).toBe('08:50');
  });

  it('no acepta una hora que cae antes del inicio de la sesión', () => {
    const ahora = new Date('2026-12-04T16:00:00.000Z');
    const conversion = resolverHoraLocalEnSesion(
      '09:00',
      '2026-12-04T14:30:00.000Z',
      'America/Lima',
      ahora,
    );

    // 09:00 en Lima = 06:00 en Tijuana, antes del inicio (06:30).
    expect(conversion).toBeNull();
  });

  it('acepta la hora local dentro del rango de la sesión', () => {
    const ahora = new Date('2026-12-04T16:00:00.000Z');
    const conversion = resolverHoraLocalEnSesion(
      '10:50',
      '2026-12-04T14:30:00.000Z',
      'America/Lima',
      ahora,
    );

    expect(conversion?.horaPlanta).toBe('07:50');
    expect(conversion?.instante.toISOString()).toBe('2026-12-04T15:50:00.000Z');
  });

  it('convierte la hora local con la fecha de la planta que eligió el operador', () => {
    const ahora = new Date('2026-12-05T18:00:00.000Z');
    // La sesión empieza el 3 dic a las 21:00 en Tijuana. El fin real es el
    // 3 dic a las 23:30 en Tijuana, que en Lima son las 02:30 del 4 dic.
    const conversion = resolverHoraLocalEnFechaPlanta(
      '02:30',
      '2026-12-03',
      '2026-12-04T05:00:00.000Z',
      'America/Lima',
      ahora,
    );

    expect(conversion?.horaPlanta).toBe('23:30');
    expect(conversion?.valorPlanta).toBe('2026-12-03T23:30');
    expect(conversion?.instante.toISOString()).toBe('2026-12-04T07:30:00.000Z');
  });
});

describe('fecha de conclusión del cierre', () => {
  const ahora = new Date('2026-12-05T18:00:00.000Z');

  it('acepta un fin en un día anterior dentro de la sesión', () => {
    const analisis = analizarFinSesionEnPlanta(
      '2026-12-03',
      '23:40',
      '2026-12-04T07:10:32.000Z',
      ahora,
    );

    expect(analisis.ok).toBe(true);
    if (analisis.ok) {
      expect(analisis.valor).toBe('2026-12-03T23:40');
      expect(analisis.instante.toISOString()).toBe('2026-12-04T07:40:00.000Z');
    }
  });

  it('detecta un fin anterior al inicio de la sesión', () => {
    const analisis = analizarFinSesionEnPlanta(
      '2026-12-03',
      '22:50',
      '2026-12-04T07:10:32.000Z',
      ahora,
    );

    expect(analisis).toEqual({ ok: false, motivo: 'anterior_inicio' });
  });

  it('detecta un fin en el futuro', () => {
    const analisis = analizarFinSesionEnPlanta(
      '2026-12-06',
      '10:00',
      '2026-12-04T07:10:32.000Z',
      ahora,
    );

    expect(analisis).toEqual({ ok: false, motivo: 'futuro' });
  });

  it('prellena el fin con la fecha del corte de jornada', () => {
    expect(valorFinPrellenadoSesion(
      '2026-12-04T07:10:32.000Z',
      ahora,
      new Date('2026-12-04T12:40:14.000Z'),
    )).toBe('2026-12-04T04:40');
  });

  it('prellena con el reloj actual y nunca con el fin estimado', () => {
    expect(valorFinPrellenadoSesion(
      '2026-12-04T07:10:32.000Z',
      ahora,
      null,
    )).toBe('2026-12-05T10:00');
  });
});

describe('texto del desglose de jornada', () => {
  it('explica las horas previas más las del lote', () => {
    expect(textoDesgloseJornada({
      jornadaHoras: 8,
      horasPrevias: 2.5,
      horasSesion: 5.5,
    })).toBe(
      'Jornada 8 h = 2 h 30 min previas en otros lotes + 5 h 30 min de este lote.',
    );
  });

  it('avisa cuando la jornada ya estaba cubierta', () => {
    expect(textoDesgloseJornada({
      jornadaHoras: 8,
      horasPrevias: 9,
      horasSesion: 1.5,
    })).toBe(
      'Jornada 8 h ya cubierta por 9 h previas en otros lotes; este lote suma 1 h 30 min extra.',
    );
  });
});
