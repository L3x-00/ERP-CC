// @vitest-environment jsdom
// Nota de convención: los componentes usan JSX, pero `vitest.config.ts` solo
// incluye `tests/**/*.test.ts` (sin `.tsx`), así que este archivo usa
// `createElement` en vez de JSX para mantener la extensión `.test.ts`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { empujarRutaMock } = vi.hoisted(() => ({
  empujarRutaMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: empujarRutaMock, refresh: vi.fn() }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [], isLoading: false, isError: false }),
}));

import { PanelOperadorProduccion } from '@/modulos/produccion/componentes/panel-operador-produccion';

const BASE = {
  orden: null,
  sesionActiva: null,
  operadorDisponible: false,
  procesando: false,
  motivosPausa: [],
  materiales: [],
  onIniciar: vi.fn().mockResolvedValue({ exito: true }),
  onReanudar: vi.fn().mockResolvedValue({ exito: true }),
  onCerrar: vi.fn().mockResolvedValue({ exito: true }),
  responsables: {},
};

afterEach(cleanup);

describe('PanelOperadorProduccion — vista de administrador (sin PIN)', () => {
  it('muestra la orden asignada al operador y la pausa deshabilitada sin sesión', () => {
    const ordenAsignada = {
      id: 'orden-1',
      folio: 'O-1126_17',
      estadoKanban: 'bandeja',
      sesiones: [],
      partidas: [{
        id: 'partida-1',
        codigoPieza: 'IT01',
        operadorAsignadoId: 'operador-1',
        programaciones: [],
        metasProceso: [],
      }],
    } as never;
    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      esAdmin: true,
      orden: ordenAsignada,
      responsables: { 'operador-1': 'alex' },
    }));

    expect(screen.getByTestId('orden-asignada-operador').textContent).toContain('alex');
    expect(screen.queryByTestId('ir-planeacion-preparar')).toBeNull();
    const pausa = screen.getByTestId('pausa-administrativa-asignada') as HTMLButtonElement;
    expect(pausa.disabled).toBe(true);
    expect(screen.getByText(/Requiere sesión de trabajo iniciada/)).toBeDefined();
  });

  it('ofrece el piso en solo lectura y no manda al PIN', () => {
    render(createElement(PanelOperadorProduccion, { ...BASE, esAdmin: true }));
    fireEvent.click(screen.getByTestId('alternar-panel-operador'));

    const boton = screen.getByRole('button', { name: 'Ver piso (solo lectura)' });
    expect(boton).toBeDefined();
    expect(screen.queryByRole('button', { name: /Abrir terminal de operador/ })).toBeNull();
    expect(screen.getByText(/sin PIN/i)).toBeDefined();

    fireEvent.click(boton);
    expect(empujarRutaMock).toHaveBeenCalledWith('/produccion-piso');
  });

  it('sin vista de administrador mantiene el acceso por terminal PIN', () => {
    render(createElement(PanelOperadorProduccion, { ...BASE, esAdmin: false }));

    const boton = screen.getByRole('button', { name: /Abrir terminal de operador/ });
    fireEvent.click(boton);
    expect(empujarRutaMock).toHaveBeenCalledWith('/operador');
    expect(screen.queryByRole('button', { name: 'Ver piso (solo lectura)' })).toBeNull();
  });

  it('envía el consumo obligatorio y muestra el resumen al finalizar', async () => {
    const cerrarSesion = vi.fn().mockResolvedValue({
      exito: true,
      datos: {
        id: 'sesion-1',
        estadoSesion: 'finalizada',
        horasBrutas: 1.5,
        horasNetas: 1.25,
        piezasProducidas: 3,
        cantidadProducidaPartida: 3,
        estadoOrden: 'en_proceso',
        estadoPlaneacion: 'en_proceso',
        actualizadoEn: '2026-10-27T00:00:00.000Z',
      },
    });
    const ordenActiva = {
      id: 'orden-1',
      folio: 'OP-000001',
      estadoKanban: 'en_proceso',
      sesiones: [],
      partidas: [{ id: 'partida-1', codigoPieza: 'PZA-01', programaciones: [], metasProceso: [] }],
    } as never;

    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      orden: ordenActiva,
      sesionActiva: {
        id: 'sesion-1', ordenId: 'orden-1', partidaId: 'partida-1', programacionId: 'programacion-1',
      },
      operadorDisponible: true,
      materiales: [{ id: 'material-1', codigo: 'MAT-01', nombre: 'Lámina', unidadBase: 'pieza' }],
      onCerrar: cerrarSesion,
    }));

    fireEvent.change(screen.getByLabelText('Piezas producidas ahora'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Material'), { target: { value: 'material-1' } });
    fireEvent.change(screen.getByLabelText('Usado'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Merma'), { target: { value: '0.25' } });
    fireEvent.change(screen.getByTestId('motivo-consumo'), {
      target: { value: 'Consumo de producción' },
    });
    fireEvent.submit(screen.getByTestId('cerrar-sesion-produccion').closest('form')!);

    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(cerrarSesion).toHaveBeenCalledWith(expect.objectContaining({
      sesionId: 'sesion-1',
      piezasProducidas: 3,
      consumo: {
        materialId: 'material-1',
        cantidadUsada: 2,
        cantidadScrap: 0.25,
        motivo: 'Consumo de producción',
      },
    }));
    expect(screen.getByTestId('resumen-cierre-sesion').textContent).toContain('Material usado');
    expect(screen.getByTestId('resumen-cierre-sesion').textContent).toContain('MAT-01');
  });

  it('permite al administrador finalizar sin producir una sesión abandonada (regresión QA)', async () => {
    const onCerrarComoSupervisor = vi.fn().mockResolvedValue({ exito: true });
    const ordenConSesion = {
      id: 'orden-1',
      folio: 'OP-000001',
      estadoKanban: 'en_proceso',
      sesiones: [{
        id: 'sesion-1',
        partidaId: 'partida-1',
        programacionId: 'programacion-1',
        operadorId: 'operador-1',
        fechaInicio: '2026-11-15T22:19:00.000Z',
        estadoSesion: 'activa',
      }],
      partidas: [{
        id: 'partida-1',
        codigoPieza: 'IT01',
        programaciones: [{ id: 'programacion-1', metaProcesoId: 'meta-1' }],
        metasProceso: [{ id: 'meta-1', nombre: 'Corte laser' }],
      }],
    } as never;

    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      esAdmin: true,
      orden: ordenConSesion,
      onCerrarComoSupervisor,
      responsables: { 'operador-1': 'Jorge Ramírez' },
    }));

    fireEvent.click(screen.getByTestId('finalizar-sesion-supervisor-sesion-1'));
    expect(screen.getByText(/Finalizar sesión de/)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/^Notas/), {
      target: { value: 'El operador olvidó cerrar al terminar el turno.' },
    });
    fireEvent.submit(screen.getByTestId('confirmar-supervisor-sesion').closest('form')!);

    await waitFor(() => expect(onCerrarComoSupervisor).toHaveBeenCalledWith(expect.objectContaining({
      sesionId: 'sesion-1',
      piezasProducidas: 0,
      estadoDestino: 'finalizada',
      notas: 'El operador olvidó cerrar al terminar el turno.',
    })));
  });

  it('muestra la pausa de otro proceso aunque la orden esté en_proceso', () => {
    const ordenConPausa = {
      id: 'orden-1',
      folio: 'OP-000001',
      estadoKanban: 'en_proceso',
      sesiones: [{
        id: 'sesion-pausada-1',
        partidaId: 'partida-1',
        programacionId: 'programacion-1',
        operadorId: 'operador-1',
        fechaInicio: '2026-11-15T22:19:00.000Z',
        estadoSesion: 'pausada',
      }],
      partidas: [{ id: 'partida-1', codigoPieza: 'IT01', programaciones: [], metasProceso: [] }],
    } as never;

    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      esAdmin: true,
      orden: ordenConPausa,
      onCerrarComoSupervisor: vi.fn().mockResolvedValue({ exito: true }),
      responsables: {},
    }));

    const fila = screen.getByTestId('sesion-supervisor-sesion-pausada-1');
    expect(fila.textContent).toContain('En pausa');
    expect(screen.queryByTestId('finalizar-sesion-supervisor-sesion-pausada-1')).toBeNull();
    expect(screen.queryByTestId('pausar-sesion-supervisor-sesion-pausada-1')).toBeNull();
  });

  it('conserva la pausa superada en el historial sin contarla como trabajo en piso', () => {
    const base = { partidaId: 'p1', programacionId: 'programa', operadorId: 'op' };
    const orden = {
      id: 'o1', folio: 'O-QA', estadoKanban: 'en_proceso',
      partidas: [{ id: 'p1', codigoPieza: 'IT01', programaciones: [], metasProceso: [] }],
      sesiones: [
        { ...base, id: 'anterior', fechaInicio: '2026-12-13T10:00Z', estadoSesion: 'pausada' },
        { ...base, id: 'nueva', fechaInicio: '2026-12-13T11:00Z', estadoSesion: 'finalizada' },
      ],
    } as never;
    render(createElement(PanelOperadorProduccion, { ...BASE, esAdmin: true, orden }));
    expect(screen.queryByTestId('operadores-en-piso')).toBeNull();
  });

  it('permite reasignar responsable mientras la orden sigue en piso', () => {
    const ordenActiva = {
      id: 'orden-1',
      folio: 'OP-000001',
      estadoKanban: 'en_proceso',
      sesiones: [],
      partidas: [{ id: 'partida-1', codigoPieza: 'IT01', programaciones: [], metasProceso: [] }],
    } as never;

    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      esAdmin: true,
      // El administrador ve el bloque con la identidad de piso confirmada; con
      // `operadorDisponible` falso el panel muestra el resumen administrativo.
      operadorDisponible: true,
      orden: ordenActiva,
      puedeReasignar: true,
      responsables: { 'operador-1': 'Jorge Ramírez' },
    }));

    expect(screen.getByTestId('reasignar-partida-boton')).toBeTruthy();
  });

  it('oculta la reasignación cuando la orden ya está lista o entregada', () => {
    for (const estadoKanban of ['lista', 'entregada'] as const) {
      const ordenConcluida = {
        id: `orden-${estadoKanban}`,
        folio: 'OP-000001',
        estadoKanban,
        sesiones: [],
        partidas: [{ id: 'partida-1', codigoPieza: 'IT01', programaciones: [], metasProceso: [] }],
      } as never;

      render(createElement(PanelOperadorProduccion, {
        ...BASE,
        esAdmin: true,
        operadorDisponible: true,
        orden: ordenConcluida,
        puedeReasignar: true,
        responsables: { 'operador-1': 'Jorge Ramírez' },
      }));

      expect(screen.queryByTestId('reasignar-partida-boton')).toBeNull();
      cleanup();
    }
  });

  it('mantiene la pausa con motivo desde el panel del administrador', async () => {
    const onCerrarComoSupervisor = vi.fn().mockResolvedValue({ exito: true });
    const ordenConSesion = {
      id: 'orden-1',
      folio: 'OP-000001',
      estadoKanban: 'en_proceso',
      sesiones: [{
        id: 'sesion-2',
        partidaId: 'partida-1',
        programacionId: 'programacion-1',
        operadorId: 'operador-1',
        fechaInicio: '2026-11-15T22:19:00.000Z',
        estadoSesion: 'activa',
      }],
      partidas: [{ id: 'partida-1', codigoPieza: 'IT01', programaciones: [], metasProceso: [] }],
    } as never;

    render(createElement(PanelOperadorProduccion, {
      ...BASE,
      esAdmin: true,
      orden: ordenConSesion,
      motivosPausa: [{ codigo: 'DUDA', nombre: 'Duda', requiereNota: false, liberaMaquina: false }],
      onCerrarComoSupervisor,
      responsables: {},
    }));

    fireEvent.click(screen.getByTestId('pausar-sesion-supervisor-sesion-2'));
    fireEvent.submit(screen.getByTestId('confirmar-supervisor-sesion').closest('form')!);

    await waitFor(() => expect(onCerrarComoSupervisor).toHaveBeenCalledWith(expect.objectContaining({
      sesionId: 'sesion-2',
      estadoDestino: 'pausada',
      motivoPausa: 'DUDA',
    })));
  });
});
