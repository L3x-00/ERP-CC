import { describe, expect, it } from 'vitest';

import {
  formatearCambio,
  formatearHoras,
  formatearPorcentaje,
  fraseTiempo,
  nivelDesviacion,
  porcentajeDesviacion,
  porcentajeMargen,
  promedio,
  UMBRAL_DESVIACION,
} from '@/modulos/cierres/utilidades/indice';

describe('cierre administrativo: cálculo de desviaciones', () => {
  it('calcula la desviación porcentual con signo y un decimal', () => {
    expect(porcentajeDesviacion(110, 100)).toBe(10);
    expect(porcentajeDesviacion(90, 100)).toBe(-10);
    expect(porcentajeDesviacion(5, 8)).toBe(-37.5);
    expect(porcentajeDesviacion(3, 0)).toBeNull();
    expect(porcentajeDesviacion(Number.NaN, 10)).toBeNull();
  });

  it('clasifica con el umbral de ±10 %', () => {
    expect(UMBRAL_DESVIACION).toBe(10);
    expect(nivelDesviacion(-10)).toBe('ahorro');
    expect(nivelDesviacion(-9.9)).toBe('neutro');
    expect(nivelDesviacion(0)).toBe('neutro');
    expect(nivelDesviacion(9.9)).toBe('neutro');
    expect(nivelDesviacion(10)).toBe('sobrecosto');
    expect(nivelDesviacion(null)).toBe('neutro');
  });

  it('calcula el margen sobre la venta', () => {
    expect(porcentajeMargen(1000, 800)).toBe(20);
    expect(porcentajeMargen(1000, 1200)).toBe(-20);
    expect(porcentajeMargen(0, 100)).toBeNull();
  });

  it('formatea porcentajes con coma decimal y signo', () => {
    expect(formatearPorcentaje(12.34)).toBe('+12,3 %');
    expect(formatearPorcentaje(-8)).toBe('-8,0 %');
    expect(formatearPorcentaje(null)).toBe('—');
  });

  it('explica el tiempo sin fórmulas ni signos', () => {
    expect(fraseTiempo(8, 5)).toContain('usaste 5,0 h');
    expect(fraseTiempo(8, 5)).toContain('37,5 % menos en tiempo');
    expect(fraseTiempo(5, 8)).toContain('60,0 % más en tiempo');
    expect(fraseTiempo(0, 8)).toContain('No hay horas planeadas');
  });

  it('convierte diferencias a lenguaje claro', () => {
    expect(formatearCambio(12.34)).toBe('12,3 % más');
    expect(formatearCambio(-8)).toBe('8,0 % menos');
    expect(formatearCambio(0)).toBe('Sin cambio');
    expect(formatearCambio(1303.6)).toBe('1303,6 % más');
    expect(formatearCambio(null)).toBe('Sin dato');
  });

  it('no aplana a «0,0 h» horas pequeñas pero no nulas (B-1)', () => {
    expect(formatearHoras(0)).toBe('0,0 h');
    expect(formatearHoras(0.01)).toBe('0,01 h');
    expect(formatearHoras(6.3)).toBe('6,3 h');
    expect(fraseTiempo(6.3, 0.01)).toContain('usaste 0,01 h');
  });

  it('promedia ignorando nulos', () => {
    expect(promedio([10, null, -5])).toBe(2.5);
    expect(promedio([null, null])).toBeNull();
  });
});
