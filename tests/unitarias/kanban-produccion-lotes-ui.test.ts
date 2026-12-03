// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { KanbanProduccion } from '@/modulos/produccion/componentes/kanban-produccion';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';

afterEach(cleanup);

const LOTE: LoteTablero = {
  id: 'corrida-1',
  codigo: 'LAS02',
  estado: 'PLANIFICADA',
  ordenId: 'orden-1',
  folioOrden: 'O-1126_02',
  clienteNombre: 'Manufacturing Group',
  procesoNombre: 'CORTE LASER',
  areaCodigo: 'LASER',
  areaCodigos: ['LASER'],
  cantidadPlanificada: 180,
  items: [
    { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 60 },
    { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 120 },
  ],
  creadoEn: '2026-11-26T00:09:51.000Z',
};

describe('Kanban de Producción con lotes', () => {
  it('muestra el lote recién creado en Bandeja y abre su ficha', () => {
    const onSeleccionarOrden = vi.fn();
    const onAbrirLote = vi.fn();
    render(createElement(KanbanProduccion, {
      ordenes: [],
      lotes: [LOTE],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden,
      onAbrirLote,
      onAlternarEstado: vi.fn(),
    }));

    const columna = screen.getByRole('region', { name: 'Bandeja' });
    const tarjeta = columna.querySelector('[data-testid="tarjeta-lote-produccion-corrida-1"]');
    expect(tarjeta).not.toBeNull();
    expect(tarjeta!.textContent).toContain('Lote LAS02');
    expect(tarjeta!.textContent).toContain('LAS02');
    expect(tarjeta!.textContent).toContain('Planificada');
    expect(tarjeta!.textContent).toContain('CORTE LASER');
    expect(tarjeta!.textContent).toContain('IT01');
    expect(tarjeta!.textContent).toContain('IT02');
    fireEvent.click(tarjeta!);
    expect(onAbrirLote).toHaveBeenCalledWith(LOTE);
    expect(onSeleccionarOrden).not.toHaveBeenCalled();
  });

  it('no pinta tarjetas de lote en otras columnas', () => {
    render(createElement(KanbanProduccion, {
      ordenes: [],
      lotes: [LOTE],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden: vi.fn(),
      onAlternarEstado: vi.fn(),
    }));

    for (const nombre of ['En proceso', 'Pausada', 'Lista', 'Entregada']) {
      const columna = screen.getByRole('region', { name: nombre });
      expect(columna.querySelector('[data-testid^="tarjeta-lote-"]')).toBeNull();
    }
  });

  it('muestra en En proceso el lote cuya corrida ya se inició', () => {
    render(createElement(KanbanProduccion, {
      ordenes: [],
      lotes: [{ ...LOTE, id: 'corrida-2', codigo: 'LAS03', estado: 'EN_PROCESO' }],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden: vi.fn(),
      onAlternarEstado: vi.fn(),
    }));

    expect(screen.getByRole('region', { name: 'En proceso' })
      .querySelector('[data-testid="tarjeta-lote-produccion-corrida-2"]')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Bandeja' })
      .querySelector('[data-testid="tarjeta-lote-produccion-corrida-2"]')).toBeNull();
  });

  it('pinta solo el lote pendiente en Pausada y oculta la tarjeta duplicada de la orden', () => {
    const ordenPausada = {
      id: 'orden-1',
      folio: 'O-1126_02',
      estadoKanban: 'pausada',
      esInterna: false,
      clienteNombre: 'Manufacturing Group',
      partidas: [],
      sesiones: [],
      notasEntrega: [],
      fechaCompromiso: '2026-12-05',
    } as never;
    render(createElement(KanbanProduccion, {
      ordenes: [ordenPausada],
      lotes: [{
        ...LOTE,
        id: 'corrida-pausada',
        codigo: 'LAS09',
        estado: 'EN_PROCESO',
        ordenId: 'orden-1',
        sesion: {
          sesionId: 'sesion-1',
          partidaId: 'partida-1',
          programacionId: 'programacion-1',
          actualizadoEnEsperado: '2026-11-27T10:00:00.000Z',
          fechaInicio: '2026-11-27T15:00:00.000Z',
          fechaFin: '2026-11-27T22:00:00.000Z',
          estadoSesion: 'pausada',
          horasNetas: 6,
          operadorId: 'operador-1',
          operadorNombre: 'Jorge Ramírez',
          motivoPausa: 'FIN_JORNADA',
          pendienteActualizacionAvance: true,
        },
      }],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden: vi.fn(),
      onAlternarEstado: vi.fn(),
    }));

    const pausada = screen.getByRole('region', { name: 'Pausada' });
    const tarjetaLote = pausada.querySelector('[data-testid="tarjeta-lote-produccion-corrida-pausada"]');
    expect(tarjetaLote).not.toBeNull();
    expect(tarjetaLote!.textContent).toContain('Pausada');
    expect(pausada.querySelector('[data-testid="tarjeta-produccion-orden-1"]')).toBeNull();
    expect(screen.getByRole('region', { name: 'En proceso' })
      .querySelector('[data-testid="tarjeta-lote-produccion-corrida-pausada"]')).toBeNull();
  });

  it('deja una tarjeta por orden en En proceso y mueve el lote a su línea con cronómetro', () => {
    const ordenEnProceso = {
      id: 'orden-1',
      folio: 'OP-001251',
      estadoKanban: 'en_proceso',
      esInterna: false,
      clienteNombre: 'alex prueba',
      partidas: [],
      sesiones: [],
      notasEntrega: [],
      fechaCompromiso: '2026-12-10',
    } as never;
    const loteActivo: LoteTablero = {
      ...LOTE,
      id: 'corrida-activa',
      codigo: 'LAS14',
      estado: 'EN_PROCESO',
      ordenId: 'orden-1',
      folioOrden: 'OP-001251',
      clienteNombre: 'alex prueba',
      cantidadPlanificada: 180,
      limiteHoras: 0.25,
      items: [
        { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 100 },
        { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 80 },
      ],
      sesion: {
        sesionId: 'sesion-1',
        partidaId: 'partida-1',
        programacionId: 'programacion-1',
        actualizadoEnEsperado: '2026-12-02T10:00:00.000Z',
        fechaInicio: '2026-12-02T15:00:00.000Z',
        estadoSesion: 'activa',
        horasNetas: 0.5,
        operadorId: 'operador-alex',
        operadorNombre: 'alex',
        motivoPausa: null,
        pendienteActualizacionAvance: false,
      },
    };

    render(createElement(KanbanProduccion, {
      ordenes: [ordenEnProceso],
      lotes: [loteActivo],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden: vi.fn(),
      onAbrirLote: vi.fn(),
      onAlternarEstado: vi.fn(),
    }));

    const columna = screen.getByRole('region', { name: 'En proceso' });
    expect(columna.querySelector('[data-testid="tarjeta-lote-produccion-corrida-activa"]')).toBeNull();
    const tarjetaOrden = screen.getByTestId('tarjeta-produccion-orden-1');
    expect(tarjetaOrden.textContent).toContain('En proceso por lotes');
    expect(tarjetaOrden.textContent).toContain('LAS14');
    expect(tarjetaOrden.textContent).toContain('2 ítems');
    expect(screen.getByTestId('lotes-orden-orden-1')).toBeTruthy();
    expect(screen.getByTestId('contador-lote-orden-corrida-activa')).toBeTruthy();
    expect(screen.getByTestId('conteo-columna-en_proceso').textContent).toBe('1');
    expect(screen.getByText(/1 órdenes visibles/)).toBeTruthy();
  });

  it('conserva la tarjeta del lote en En proceso cuando no hay tarjeta de orden', () => {
    render(createElement(KanbanProduccion, {
      ordenes: [],
      lotes: [{ ...LOTE, id: 'corrida-huerfana', codigo: 'LAS16', estado: 'EN_PROCESO' }],
      ordenSeleccionadaId: null,
      estadosActivos: [],
      actualizando: false,
      onSeleccionarOrden: vi.fn(),
      onAlternarEstado: vi.fn(),
    }));

    const columna = screen.getByRole('region', { name: 'En proceso' });
    expect(columna.querySelector('[data-testid="tarjeta-lote-produccion-corrida-huerfana"]')).not.toBeNull();
    expect(screen.getByTestId('conteo-columna-en_proceso').textContent).toBe('1');
    expect(screen.getByText(/0 órdenes y 1 lotes visibles/)).toBeTruthy();
  });
});
