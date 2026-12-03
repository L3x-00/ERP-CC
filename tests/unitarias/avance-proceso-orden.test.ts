import { describe, expect, it } from 'vitest';

import {
  avanceProcesoDePartida,
  avancesPorProceso,
} from '@/modulos/produccion/utilidades/avance-proceso';

function meta(nombre: string, secuencia: number, hechoPiezas: number, metaPiezas: number) {
  return { nombre, secuencia, hechoPiezas, metaPiezas };
}

describe('avance por proceso', () => {
  it('suma el avance de todas las partidas por nombre de proceso', () => {
    const partidas = [
      {
        metasProceso: [
          meta('CORTE LASER', 1, 100, 100),
          meta('DOB', 2, 0, 100),
        ],
      },
      {
        metasProceso: [
          meta('CORTE LASER', 1, 80, 80),
          meta('DOB', 2, 0, 80),
        ],
      },
    ];

    expect(avancesPorProceso(partidas)).toEqual([
      { nombre: 'CORTE LASER', secuencia: 1, hechoPiezas: 180, metaPiezas: 180, porcentaje: 100 },
      { nombre: 'DOB', secuencia: 2, hechoPiezas: 0, metaPiezas: 180, porcentaje: 0 },
    ]);
  });

  it('conserva el orden de la ruta y agrupa sin distinguir caja ni espacios', () => {
    const partidas = [
      { metasProceso: [meta(' doblez ', 2, 10, 20), meta('Corte laser', 1, 20, 20)] },
      { metasProceso: [meta('CORTE LASER', 1, 5, 5)] },
    ];

    expect(avancesPorProceso(partidas)).toEqual([
      { nombre: 'Corte laser', secuencia: 1, hechoPiezas: 25, metaPiezas: 25, porcentaje: 100 },
      { nombre: 'doblez', secuencia: 2, hechoPiezas: 10, metaPiezas: 20, porcentaje: 50 },
    ]);
  });

  it('no inventa procesos cuando la partida es histórica y no tiene metas', () => {
    expect(avancesPorProceso([{}, { metasProceso: [] }])).toEqual([]);
  });

  it('limita el porcentaje a 100 si el avance supera la meta', () => {
    const [proceso] = avancesPorProceso([{ metasProceso: [meta('CORTE LASER', 1, 120, 100)] }]);
    expect(proceso.porcentaje).toBe(100);
  });

  it('encuentra el avance de la partida en el proceso de la corrida', () => {
    const partida = {
      metasProceso: [meta('CORTE LASER', 1, 100, 100), meta('DOB', 2, 40, 100)],
    };

    expect(avanceProcesoDePartida(partida, ' corte laser ')).toEqual({
      hechoPiezas: 100,
      metaPiezas: 100,
    });
    expect(avanceProcesoDePartida(partida, 'DOB')).toEqual({
      hechoPiezas: 40,
      metaPiezas: 100,
    });
  });

  it('devuelve null si la partida no tiene el proceso de la corrida', () => {
    const partida = { metasProceso: [meta('DOB', 2, 0, 100)] };
    expect(avanceProcesoDePartida(partida, 'CORTE LASER')).toBeNull();
    expect(avanceProcesoDePartida({}, 'CORTE LASER')).toBeNull();
  });
});
