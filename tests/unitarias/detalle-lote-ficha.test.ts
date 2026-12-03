// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DetalleLoteFicha } from '@/modulos/produccion/componentes/detalle-lote-ficha';
import type { LoteTablero, SesionLote } from '@/modulos/produccion/tipos/indice';

afterEach(cleanup);

const SESION: SesionLote = {
  sesionId: 'sesion-1',
  partidaId: 'partida-1',
  programacionId: 'programacion-1',
  actualizadoEnEsperado: '2026-11-27T10:00:00.000Z',
  fechaInicio: '2026-11-27T15:00:00.000Z',
  estadoSesion: 'activa',
  horasNetas: 0.5,
  operadorId: 'operador-1',
  operadorNombre: 'Jorge Ramírez',
  motivoPausa: null,
  pendienteActualizacionAvance: false,
};

const LOTE: LoteTablero = {
  id: 'corrida-1',
  codigo: 'LAS14',
  estado: 'EN_PROCESO',
  ordenId: 'orden-1',
  folioOrden: 'OP-001251',
  clienteNombre: 'alex prueba',
  procesoNombre: 'CORTE LASER',
  areaCodigo: 'LASER',
  areaCodigos: ['LASER'],
  cantidadPlanificada: 180,
  limiteHoras: 0.58,
  sesion: SESION,
  items: [
    {
      id: null,
      partidaId: 'partida-1',
      codigoItem: 'IT01',
      cantidad: 100,
      descripcion: 'Soporte en Z',
      materialCodigo: 'LAM-CR-14',
      materialNombre: 'Acero calibre 14',
      pendientePiezas: 60,
      hechoPiezas: 40,
      primeraPiezaPendiente: false,
    },
    {
      id: null,
      partidaId: 'partida-2',
      codigoItem: 'IT02',
      cantidad: 80,
      descripcion: 'Placa base',
      primeraPiezaPendiente: true,
    },
  ],
  creadoEn: '2026-12-02T00:00:00.000Z',
};

describe('DetalleLoteFicha', () => {
  it('muestra la información del lote y su cronómetro', () => {
    render(createElement(DetalleLoteFicha, { lote: LOTE }));

    expect(screen.getByText('En proceso')).toBeTruthy();
    expect(screen.getByText('CORTE LASER')).toBeTruthy();
    expect(screen.getByText(/180 piezas en 2 ítems/)).toBeTruthy();
    expect(screen.getByTestId('item-lote-partida-1').textContent).toContain('Soporte en Z');
    expect(screen.getByTestId('material-lote-partida-1').textContent).toContain('LAM-CR-14');
    expect(screen.getByTestId('item-lote-partida-2').textContent).toContain('Primera pieza pendiente');
    expect(screen.getByTestId('tiempo-acumulado-lote').textContent).toContain('30 min');
    expect(screen.getByTestId('contador-sesion-lote')).toBeTruthy();
  });

  it('sin onAbrirItem es de solo lectura: no pinta botones', () => {
    render(createElement(DetalleLoteFicha, { lote: LOTE }));

    expect(screen.queryByTestId('ver-item-lote-partida-1')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('con onAbrirItem ofrece la ficha del ítem', () => {
    const onAbrirItem = () => undefined;
    render(createElement(DetalleLoteFicha, { lote: LOTE, onAbrirItem }));

    expect(screen.getByTestId('ver-item-lote-partida-1')).toBeTruthy();
  });

  it('con sufijo no duplica testids entre varias fichas', () => {
    render(createElement(DetalleLoteFicha, { lote: LOTE, sufijoTestId: '-corrida-1' }));

    expect(screen.getByTestId('item-lote-partida-1-corrida-1')).toBeTruthy();
    expect(screen.getByTestId('tiempo-acumulado-lote-corrida-1')).toBeTruthy();
    expect(screen.getByTestId('contador-sesion-lote-corrida-1')).toBeTruthy();
    expect(screen.queryByTestId('contador-sesion-lote')).toBeNull();
  });

  it('en pausa por jornada no muestra cronómetro vivo sino el corte', () => {
    render(createElement(DetalleLoteFicha, {
      lote: {
        ...LOTE,
        estado: 'PAUSADA',
        sesion: {
          ...SESION,
          estadoSesion: 'pausada',
          fechaFin: '2026-11-28T00:00:00.000Z',
          motivoPausa: 'FIN_JORNADA',
          pendienteActualizacionAvance: true,
        },
      },
    }));

    expect(screen.queryByTestId('contador-sesion-lote')).toBeNull();
    expect(screen.getByTestId('estado-pausa-lote').textContent).toContain('Pausada por jornada');
  });
});
