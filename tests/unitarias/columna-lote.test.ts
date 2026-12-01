import { describe, expect, it } from 'vitest';
import { columnaAdminLote, columnaOperadorLote } from '@/modulos/produccion/utilidades/columna-lote';

describe('columna del tablero según el estado de la corrida', () => {
  it('pone un lote recién creado en Bandeja, no en En proceso', () => {
    expect(columnaOperadorLote('PLANIFICADA')).toBe('bandeja');
    expect(columnaAdminLote('PLANIFICADA')).toBe('bandeja');
  });

  it('mueve el lote a En proceso solo cuando ya se inició', () => {
    expect(columnaOperadorLote('EN_PROCESO')).toBe('en_proceso');
    expect(columnaAdminLote('EN_PROCESO')).toBe('en_proceso');
  });

  it('manda el lote pendiente de avance a Actualizar avance aunque esté pausado', () => {
    expect(columnaOperadorLote('PAUSADA', true)).toBe('actualizar_avance');
    expect(columnaOperadorLote('EN_PROCESO', true)).toBe('actualizar_avance');
    expect(columnaOperadorLote('PAUSADA', false)).toBe('pausada');
  });

  it('no reabre la columna de una corrida cerrada por un pendiente rezagado', () => {
    expect(columnaOperadorLote('COMPLETADA', true)).toBeNull();
    expect(columnaOperadorLote('CANCELADA', true)).toBeNull();
  });

  it('conserva la columna Pausada y oculta las corridas cerradas', () => {
    expect(columnaOperadorLote('PAUSADA')).toBe('pausada');
    expect(columnaAdminLote('PAUSADA')).toBe('pausada');
    expect(columnaOperadorLote('COMPLETADA')).toBeNull();
    expect(columnaOperadorLote('CANCELADA')).toBeNull();
    expect(columnaAdminLote('COMPLETADA')).toBeNull();
    expect(columnaAdminLote('CANCELADA')).toBeNull();
  });

  it('lleva el lote pendiente por jornada a Pausada en el tablero admin', () => {
    expect(columnaAdminLote('PAUSADA', true)).toBe('pausada');
    expect(columnaAdminLote('EN_PROCESO', true)).toBe('pausada');
    expect(columnaAdminLote('PLANIFICADA', true)).toBe('pausada');
    expect(columnaAdminLote('COMPLETADA', true)).toBeNull();
    expect(columnaAdminLote('CANCELADA', true)).toBeNull();
  });
});
