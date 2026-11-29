import { describe, expect, it } from 'vitest';

import type { PartidaProgramablePlaneacion } from '@/modulos/planeacion/componentes/panel-asignacion-planeacion';
import { sugerenciasLotePlaneacion } from '@/modulos/planeacion/utilidades/sugerencias-lote-planeacion';

function partida(
  partidaId: string,
  etiqueta: string,
  extras: Partial<PartidaProgramablePlaneacion['operaciones'][number]> = {},
): PartidaProgramablePlaneacion {
  return {
    ordenId: 'orden-1',
    partidaId,
    etiqueta,
    secuenciaSugerida: 1,
    operaciones: [{
      metaProcesoId: `meta-${partidaId}`,
      secuencia: 1,
      nombre: 'CORTE LASER',
      programada: false,
      materialId: 'material-1',
      materialCodigo: 'LAM-CR-16',
      espesorMm: 1.6,
      pendientePiezas: 100,
      horasEstimadasSugeridas: 0.5,
      recursoIdSugerido: 'recurso-1',
      fechaProgramadaSugerida: '2026-11-30',
      ...extras,
    }],
  };
}

describe('sugerencias de lote en Planeación', () => {
  it('agrupa dos ítems elegibles de la misma orden', () => {
    const sugerencias = sugerenciasLotePlaneacion([
      partida('p1', 'IT01'),
      partida('p2', 'IT02'),
    ]);
    expect(sugerencias).toHaveLength(1);
    expect(sugerencias[0]!.items).toHaveLength(2);
    expect(sugerencias[0]!.items[0]!.cantidad).toBe(100);
  });

  it('no sugiere lote con una sola operación posterior o una sola partida', () => {
    expect(sugerenciasLotePlaneacion([partida('p1', 'IT01')])).toEqual([]);
    expect(sugerenciasLotePlaneacion([
      partida('p1', 'IT01'),
      partida('p2', 'IT02', { secuencia: 2 }),
    ])).toEqual([]);
  });

  it('excluye operaciones reclamadas, con sesión, en lote o sin horas', () => {
    expect(sugerenciasLotePlaneacion([
      partida('p1', 'IT01'),
      partida('p2', 'IT02', { reclamada: true }),
    ])).toEqual([]);
    expect(sugerenciasLotePlaneacion([
      partida('p1', 'IT01'),
      partida('p2', 'IT02', { horasEstimadasSugeridas: null }),
    ])).toEqual([]);
    expect(sugerenciasLotePlaneacion([
      partida('p1', 'IT01'),
      partida('p2', 'IT02', { loteId: 'lote-1' }),
    ])).toEqual([]);
  });
});
