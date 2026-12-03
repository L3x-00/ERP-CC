import { describe, expect, it } from 'vitest';
import {
  FACTOR_APROBACION_EXCESO_ESTIMADO,
  MARGEN_CIERRE_ESTIMADO_HORAS,
  excedeUmbralCierreEstimado,
  horaFinSugerida,
  horasNetasEntre,
  requiereAprobacionExcesoEstimado,
} from '@/modulos/produccion/utilidades/cierre-estimado';

describe('cierre por estimado', () => {
  it('mantiene los umbrales del plan y del trigger', () => {
    expect(MARGEN_CIERRE_ESTIMADO_HORAS).toBe(1);
    expect(FACTOR_APROBACION_EXCESO_ESTIMADO).toBe(2);
  });

  it('abre el campo solo cuando el transcurrido supera el estimado + 1 h', () => {
    expect(excedeUmbralCierreEstimado(2, 3)).toBe(false);
    expect(excedeUmbralCierreEstimado(2, 3.01)).toBe(true);
    expect(excedeUmbralCierreEstimado(0.25, 1.25)).toBe(false);
    expect(excedeUmbralCierreEstimado(0.25, 1.26)).toBe(true);
  });

  it('no aplica la regla sin estimado válido', () => {
    expect(excedeUmbralCierreEstimado(0, 10)).toBe(false);
    expect(excedeUmbralCierreEstimado(Number.NaN, 10)).toBe(false);
    expect(requiereAprobacionExcesoEstimado(0, 10)).toBe(false);
    expect(requiereAprobacionExcesoEstimado(-1, 10)).toBe(false);
  });

  it('exige supervisor solo por encima del doble del estimado', () => {
    expect(requiereAprobacionExcesoEstimado(2, 4)).toBe(false);
    expect(requiereAprobacionExcesoEstimado(2, 4.01)).toBe(true);
    expect(requiereAprobacionExcesoEstimado(0.25, 0.5)).toBe(false);
    expect(requiereAprobacionExcesoEstimado(0.25, 0.51)).toBe(true);
  });

  it('sugiere el fin como inicio más el estimado', () => {
    const inicio = new Date('2026-11-21T15:00:00.000Z');
    expect(horaFinSugerida(inicio, 1.5).toISOString()).toBe('2026-11-21T16:30:00.000Z');
    expect(horaFinSugerida(inicio.toISOString(), 0).toISOString()).toBe(inicio.toISOString());
  });

  it('mide horas netas y descuenta la comida igual que el servidor', () => {
    // 09:00 a 15:00 en Tijuana: 6 h de reloj menos la comida de 12 a 13.
    const netas = horasNetasEntre(
      '2026-11-21T17:00:00.000Z',
      '2026-11-21T23:00:00.000Z',
    );
    expect(netas).toBeCloseTo(5, 2);
  });

  it('devuelve 0 si el rango no es válido', () => {
    expect(horasNetasEntre('2026-11-21T18:00:00.000Z', '2026-11-21T17:00:00.000Z')).toBe(0);
    expect(horasNetasEntre('no-es-fecha', '2026-11-21T17:00:00.000Z')).toBe(0);
  });
});
