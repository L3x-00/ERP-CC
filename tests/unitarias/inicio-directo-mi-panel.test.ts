// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mocks = vi.hoisted(() => ({
  consultarOcupacionInicioAccion: vi.fn(async () => ({ exito: true, datos: null })),
  validarOcupacionInicioAccion: vi.fn(async () => ({ exito: true, datos: null })),
  validarDisponibilidadInicioAccion: vi.fn(async () => ({ exito: true, datos: { disponible: true } })),
  iniciarProcesoDirectoAccion: vi.fn<
    () => Promise<{ exito: true } | { exito: false; error: string; codigo?: string }>
  >(async () => ({ exito: true })),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/operador/mi-panel',
}));

vi.mock('@/modulos/produccion/acciones/espacio-operador', () => ({
  consultarOcupacionInicioAccion: mocks.consultarOcupacionInicioAccion,
  validarOcupacionInicioAccion: mocks.validarOcupacionInicioAccion,
  iniciarProcesoDirectoAccion: mocks.iniciarProcesoDirectoAccion,
  reclamarProcesoAccion: vi.fn(),
  moverReclamoAccion: vi.fn(),
  liberarReclamoAccion: vi.fn(),
}));

vi.mock('@/modulos/produccion/acciones/validar-disponibilidad-inicio', () => ({
  validarDisponibilidadInicioAccion: mocks.validarDisponibilidadInicioAccion,
}));

import { PaginaMiPanelOperador } from '@/modulos/produccion/componentes/pagina-mi-panel-operador';
import {
  fechaInicioSugerida,
  turnoInicioSugerido,
} from '@/modulos/produccion/utilidades/mi-panel-operador';
import type {
  ProcesoEspacioOperador,
} from '@/modulos/produccion/tipos/espacio-operador';

const HOY = '2026-11-30';
const PROGRAMADA = '2026-12-01';

afterEach(cleanup);
beforeEach(() => {
  mocks.consultarOcupacionInicioAccion.mockClear();
  mocks.validarOcupacionInicioAccion.mockClear();
  mocks.validarDisponibilidadInicioAccion.mockClear();
  mocks.iniciarProcesoDirectoAccion.mockClear();
  mocks.iniciarProcesoDirectoAccion.mockResolvedValue({ exito: true });
});

function jornada(
  reclamo: { fecha: string; turno: string; actualizadoEn: string } | null,
  programacion: { fecha: string; turno: string; actualizadoEn: string } | null,
) {
  return {
    reclamo,
    programacion,
  } as unknown as Pick<ProcesoEspacioOperador, 'reclamo' | 'programacion'>;
}

function proceso(): ProcesoEspacioOperador {
  return {
    id: 'p1',
    ordenId: 'orden-1',
    partidaId: 'partida-1',
    folioOrden: 'OP-001',
    fechaCompromiso: '2026-12-15',
    clienteNombre: 'Cliente Prueba',
    urgencia: 'normal',
    prioridad: 'normal',
    notas: null,
    codigoPieza: 'IT01',
    descripcion: 'Soporte',
    procesoNombre: 'Corte láser',
    areaNombre: 'Corte láser',
    areaMacro: null,
    columna: 'bandeja',
    porcentaje: 0,
    reclamo: {
      id: 'reclamo-1',
      operadorId: 'operador-1',
      fecha: PROGRAMADA,
      turno: 'matutino',
      horasEstimadas: 2,
      estado: 'activo',
      actualizadoEn: '2026-11-29T11:00:00.000Z',
    },
    reclamadoPorMi: true,
    piezasDisponibles: null,
    procesoPrevioNombre: null,
    puedeIniciar: true,
    puedeReanudar: false,
    motivoNoInicia: null,
    sesionActiva: null,
    ultimaSesion: null,
    sesiones: [],
    pendienteActualizacionAvance: false,
    programacion: {
      id: 'prog-1',
      fecha: PROGRAMADA,
      turno: 'matutino',
      estadoPlaneacion: 'en_proceso',
      horasEstimadas: 2,
      recursoId: 'recurso-1',
      recursoCodigo: 'LASER-01',
      recursoNombre: 'Láser 1',
      actualizadoEn: '2026-11-29T10:00:00.000Z',
    },
    hechoPiezas: 0,
    metaPiezas: 5,
    pendientePiezas: 5,
  } as unknown as ProcesoEspacioOperador;
}

function conConsultas(nodo: ReactNode) {
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(createElement(QueryClientProvider, { client: consultas }, nodo));
}

function montarPanel() {
  conConsultas(createElement(PaginaMiPanelOperador, {
    nombreOperador: 'Operador Prueba',
    operadorId: 'operador-1',
    procesos: [proceso()],
    ordenes: [],
    materiales: [],
    areas: [],
    motivosPausa: [],
    hoy: HOY,
    horasReclamadasHoy: 0,
    consumos: [],
  }));
}

describe('fecha y turno sugeridos desde Planeación', () => {
  it('prefiere el registro con actualizadoEn más reciente', () => {
    const p = jornada(
      { fecha: '2026-12-02', turno: 'vespertino', actualizadoEn: '2026-11-29T12:00:00.000Z' },
      { fecha: PROGRAMADA, turno: 'matutino', actualizadoEn: '2026-11-28T12:00:00.000Z' },
    );
    expect(fechaInicioSugerida(p, HOY)).toBe('2026-12-02');
    expect(turnoInicioSugerido(p)).toBe('vespertino');
  });

  it('una fecha vencida se sustituye por hoy para no reprogramar al pasado', () => {
    const p = jornada(null,
      { fecha: '2026-11-20', turno: 'matutino', actualizadoEn: '2026-11-29T12:00:00.000Z' });
    expect(fechaInicioSugerida(p, HOY)).toBe(HOY);
  });

  it('sin reserva ni programación usa hoy y matutino', () => {
    expect(fechaInicioSugerida(jornada(null, null), HOY)).toBe(HOY);
    expect(turnoInicioSugerido(jornada(null, null))).toBe('matutino');
  });
});

describe('Iniciar proceso desde el panel de Mis procesos', () => {
  it('abre el checklist directamente, sin la ficha de gestión', async () => {
    montarPanel();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Iniciar proceso' }));
    });

    expect(screen.getByTestId('checklist-inicio')).toBeTruthy();
    expect(screen.getByTestId('checklist-jornada').textContent).toContain('1 de diciembre');
    expect(screen.queryByRole('heading', { name: /Gestionar proceso/ })).toBeNull();
    expect(mocks.consultarOcupacionInicioAccion).toHaveBeenCalled();
  });

  it('si el servidor rechaza por equipo ocupado, mantiene el checklist y no abre otro modal', async () => {
    mocks.iniciarProcesoDirectoAccion.mockResolvedValue({
      exito: false,
      error: 'El equipo está ocupado',
      codigo: 'recurso_ocupado',
    });
    montarPanel();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Iniciar proceso' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Marcar todos'));
      fireEvent.click(screen.getByRole('button', { name: 'Iniciar con checklist' }));
    });

    expect(screen.getByTestId('checklist-inicio')).toBeTruthy();
    expect(screen.getAllByText('El equipo está ocupado').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('error-equipo-ocupado')).toBeNull();
  });
});
