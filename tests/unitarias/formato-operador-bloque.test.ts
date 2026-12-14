import { describe, expect, it } from 'vitest';
import {
  avisoHorasComida,
  duracionLegible,
  horasBloquePausa,
  horasInicialesAvance,
  interpretarTiempoAvance,
  mascaraTiempoAvance,
  maximoHorasVisiblesBloque,
  normalizarTiempoAvance,
  textoTiempoAvance,
  tiempoAcumuladoLegible,
} from '@/modulos/produccion/utilidades/formato-operador';

describe('horasBloquePausa', () => {
  it('acota el tiempo neto redondeado al límite real y respeta el descanso', () => {
    const bloque = { fechaInicio: '2026-12-09T00:20:40Z', fechaFin: '2026-12-09T05:33:30Z' };
    expect(textoTiempoAvance(horasInicialesAvance({ ...bloque, horasNetas: 5.22 }))).toBe('5:12');
    expect(textoTiempoAvance(horasInicialesAvance({ ...bloque, horasNetas: 4.2 }))).toBe('4:12');
  });

  it('conserva cada minuto completo de la jornada al mostrarlo', () => {
    for (let n = 0; n <= 480; n++) {
      expect(textoTiempoAvance(n / 60)).toBe(Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'));
    }
  });
  it('trunca a minutos completos para no superar la duración real', () => {
    // 4 min 30 s: el servidor acepta como máximo 0.075 h. Redondear a dos
    // decimales daba 0.08 h y el reintento volvía a fallar.
    const horas = horasBloquePausa({
      fechaInicio: '2026-11-18T10:55:30.000Z',
      fechaFin: '2026-11-18T11:00:00.000Z',
    });

    expect(horas).not.toBeNull();
    expect(horas!).toBeCloseTo(4 / 60, 10);
    expect(horas!).toBeLessThanOrEqual(0.075);
  });

  it('conserva la duración exacta cuando son horas completas', () => {
    expect(horasBloquePausa({
      fechaInicio: '2026-11-18T09:00:00.000Z',
      fechaFin: '2026-11-18T11:00:00.000Z',
    })).toBe(2);
  });

  it('no inventa duración sin fecha de fin o con fechas invertidas', () => {
    expect(horasBloquePausa({
      fechaInicio: '2026-11-18T09:00:00.000Z',
      fechaFin: null,
    })).toBeNull();
    expect(horasBloquePausa({
      fechaInicio: '2026-11-18T11:00:00.000Z',
      fechaFin: '2026-11-18T09:00:00.000Z',
    })).toBeNull();
  });
});

describe('maximoHorasVisiblesBloque', () => {
  it('nunca devuelve 0 para un bloque de menos de un minuto', () => {
    expect(maximoHorasVisiblesBloque(0)).toBeCloseTo(1 / 60, 10);
    expect(maximoHorasVisiblesBloque(0)).toBeGreaterThan(0);
  });

  it('conserva el techo real cuando hay minutos completos y no inventa uno sin fecha', () => {
    expect(maximoHorasVisiblesBloque(1.5)).toBe(1.5);
    expect(maximoHorasVisiblesBloque(null)).toBeUndefined();
  });
});

describe('duracionLegible', () => {
  it('expresa bloques cortos en minutos', () => {
    expect(duracionLegible(4 / 60)).toBe('4 min');
    expect(duracionLegible(0.5)).toBe('30 min');
  });

  it('usa horas cuando el bloque pasa de una hora', () => {
    expect(duracionLegible(2)).toBe('2 h');
    expect(duracionLegible(1.5)).toBe('1.5 h');
  });

  it('avisa cuando el bloque no llega al minuto', () => {
    expect(duracionLegible(0)).toBe('menos de 1 min');
  });
});

describe('tiempoAcumuladoLegible', () => {
  it('expresa el acumulado en horas y minutos, sin decimales confusos', () => {
    expect(tiempoAcumuladoLegible(2.25)).toBe('2 h 15 min');
    expect(tiempoAcumuladoLegible(0.91)).toBe('55 min');
    expect(tiempoAcumuladoLegible(0)).toBe('0 min');
  });
});

describe('tiempo real de un bloque en un solo campo', () => {
  it('formatea horas decimales como h:mm truncando a minutos completos', () => {
    expect(textoTiempoAvance(1.5)).toBe('1:30');
    expect(textoTiempoAvance(2)).toBe('2:00');
    expect(textoTiempoAvance(0.075)).toBe('0:04');
    expect(textoTiempoAvance(0)).toBe('0:00');
  });

  it('enmascara solo dígitos y dos puntos', () => {
    expect(mascaraTiempoAvance('1a')).toBe('1');
    expect(mascaraTiempoAvance('130')).toBe('1:30');
    expect(mascaraTiempoAvance('1230')).toBe('12:30');
    expect(mascaraTiempoAvance('1:5')).toBe('1:5');
    expect(mascaraTiempoAvance('12:345')).toBe('12:34');
    expect(mascaraTiempoAvance('')).toBe('');
  });

  it('interpreta el texto como horas y minutos', () => {
    expect(interpretarTiempoAvance('1:30')).toEqual({ horas: 1, minutos: 30 });
    expect(interpretarTiempoAvance('130')).toEqual({ horas: 1, minutos: 30 });
    expect(interpretarTiempoAvance('12')).toEqual({ horas: 12, minutos: 0 });
    expect(interpretarTiempoAvance('1:5')).toEqual({ horas: 1, minutos: 5 });
    expect(interpretarTiempoAvance('')).toEqual({ horas: 0, minutos: 0 });
    expect(interpretarTiempoAvance('1:60')).toBeNull();
  });

  it('normaliza al salir del campo sin cambiar el tiempo declarado', () => {
    expect(normalizarTiempoAvance('5')).toBe('5:00');
    expect(normalizarTiempoAvance('130')).toBe('1:30');
    expect(normalizarTiempoAvance('1:5')).toBe('1:05');
    expect(normalizarTiempoAvance('1:60')).toBe('1:60');
  });
});

describe('avisoHorasComida', () => {
  it('explica las cero horas cuando el bloque cae dentro de la comida', () => {
    const aviso = avisoHorasComida({
      fechaInicio: '2026-11-20T20:15:48.000Z',
      fechaFin: '2026-11-20T20:48:44.000Z',
      horasBrutas: 0.55,
      horasNetas: 0,
    });

    expect(aviso).toContain('Este bloque coincidió con la comida, de 12:00 a 13:00');
    expect(aviso).toContain('Por eso aparecen 0 horas registradas');
    expect(aviso).toContain('corrige la hora de conclusión y vuelve a guardar');
  });

  it('no avisa si el bloque solo tocó la comida y registró horas', () => {
    expect(avisoHorasComida({
      fechaInicio: '2026-11-20T19:45:00.000Z',
      fechaFin: '2026-11-20T20:15:00.000Z',
      horasBrutas: 0.5,
      horasNetas: 0.25,
    })).toBeNull();
  });

  it('no avisa sin fechas o sin tiempo bruto', () => {
    expect(avisoHorasComida({
      fechaInicio: '2026-11-20T20:15:00.000Z',
      fechaFin: null,
      horasBrutas: 0.55,
      horasNetas: 0,
    })).toBeNull();
    expect(avisoHorasComida({
      fechaInicio: '2026-11-20T20:15:00.000Z',
      fechaFin: '2026-11-20T20:48:00.000Z',
      horasBrutas: 0,
      horasNetas: 0,
    })).toBeNull();
  });
});
