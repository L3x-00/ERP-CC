// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  CargaCapacidadDiaria,
  DesglosePartidaPlaneacion,
} from '@/modulos/planeacion/tipos/indice';
import type { DatosCalendarioPlaneacion } from '@/modulos/planeacion/servicios/indice';
import {
  PanelAsignacionPlaneacion,
  type PartidaProgramablePlaneacion,
} from '@/modulos/planeacion/componentes/panel-asignacion-planeacion';
import { TarjetaCompromisoPlaneacion } from '@/modulos/planeacion/componentes/tarjeta-compromiso-planeacion';

const {
  activarPreparacionMock,
  obtenerCalendarioMock,
  obtenerDetalleMock,
  programarMock,
  programarOperacionMultidiaMock,
  proponerHuecoMock,
  proponerPlanMultidiaMock,
  reprogramarMock,
} = vi.hoisted(() => ({
  activarPreparacionMock: vi.fn(),
  obtenerCalendarioMock: vi.fn(),
  obtenerDetalleMock: vi.fn(),
  programarMock: vi.fn(),
  programarOperacionMultidiaMock: vi.fn(),
  proponerHuecoMock: vi.fn(),
  proponerPlanMultidiaMock: vi.fn(),
  reprogramarMock: vi.fn(),
}));

const { empujarRutaMock, refrescarRutaMock } = vi.hoisted(() => ({
  empujarRutaMock: vi.fn(),
  refrescarRutaMock: vi.fn(),
}));

const { obtenerDetalleConcluidaMock, generarNotaEntregaMock } = vi.hoisted(() => ({
  obtenerDetalleConcluidaMock: vi.fn(),
  generarNotaEntregaMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: empujarRutaMock, refresh: refrescarRutaMock }),
}));

vi.mock('@/modulos/planeacion/acciones/indice', () => ({
  activarModoPreparacionAccion: (...args: unknown[]) => activarPreparacionMock(...args),
  aprobarPausaAdministrativaAccion: vi.fn(async () => ({ exito: true, datos: { aprobada: true } })),
  obtenerCalendarioPlaneacionAccion: (...args: unknown[]) => obtenerCalendarioMock(...args),
  obtenerDetalleProgramacionAccion: (...args: unknown[]) => obtenerDetalleMock(...args),
  programarPartidaRecursoAccion: (...args: unknown[]) => programarMock(...args),
  programarOperacionMultidiaAccion: (...args: unknown[]) => programarOperacionMultidiaMock(...args),
  proponerHuecoReprogramacionAccion: (...args: unknown[]) => proponerHuecoMock(...args),
  proponerPlanMultidiaAccion: (...args: unknown[]) => proponerPlanMultidiaMock(...args),
  reprogramarPartidaRecursoAccion: (...args: unknown[]) => reprogramarMock(...args),
}));
vi.mock('@/modulos/planeacion/componentes/sincronizador-planeacion-realtime', () => ({
  SincronizadorPlaneacionRealtime: () => null,
}));
vi.mock('@/modulos/produccion/acciones/indice', () => ({
  obtenerDetalleOrdenConcluidaAccion: (...args: unknown[]) => obtenerDetalleConcluidaMock(...args),
  generarNotaEntregaAccion: (...args: unknown[]) => generarNotaEntregaMock(...args),
}));
vi.mock('@/modulos/produccion/componentes/detalle-orden-concluida', () => ({
  DetalleOrdenConcluida: () => null,
}));

import { usarTiendaPlaneacion } from '@/estado/uso-tienda-planeacion';
import { OperacionPlaneacion } from '@/modulos/planeacion/componentes/operacion-planeacion';
import { AccionesTarjetaOrden } from '@/modulos/planeacion/componentes/acciones-tarjeta-orden';
import { PanelBolsaPlaneacion } from '@/modulos/planeacion/componentes/panel-bolsa-planeacion';
import { TarjetaOrdenPlaneacion } from '@/modulos/planeacion/componentes/tarjeta-orden-planeacion';
import type { CompatibilidadRecursosPlaneacion } from '@/modulos/planeacion/utilidades/compatibilidad';

afterEach(() => cleanup());

const DATOS: DatosCalendarioPlaneacion = {
  recursos: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      codigo: 'CNC-01',
      nombre: 'CNC principal',
      area: 'taller',
      activo: true,
      creadoEn: '2026-09-01T12:00:00.000Z',
      actualizadoEn: '2026-09-01T12:00:00.000Z',
    },
  ],
  cargas: [
    {
      recursoId: '11111111-1111-4111-8111-111111111111',
      area: 'taller',
      fechaProgramada: '2026-09-15',
      turno: 'matutino',
      horasCapacidad: 8,
      horasProgramadas: 4,
      horasReales: 0,
      horasExceso: 0,
      horasDisponibles: 4,
      porcentajeOcupacion: 50,
      sobrecargado: false,
    },
    {
      recursoId: '11111111-1111-4111-8111-111111111111',
      area: 'taller',
      fechaProgramada: '2026-09-16',
      turno: 'matutino',
      horasCapacidad: 8,
      horasProgramadas: 8,
      horasReales: 0,
      horasExceso: 0,
      horasDisponibles: 0,
      porcentajeOcupacion: 100,
      sobrecargado: false,
    },
  ],
  programaciones: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '44444444-4444-4444-8444-444444444444',
      recursoId: '11111111-1111-4111-8111-111111111111',
      secuencia: 1,
      fechaProgramada: '2026-09-15',
      turno: 'matutino',
      horasEstimadas: 4,
      ordenPrioridad: 2,
      estadoPlaneacion: 'programada',
      creadoEn: '2026-09-01T12:00:00.000Z',
      actualizadoEn: '2026-09-01T12:00:00+00:00',
      metaProcesoId: null,
    },
  ],
  compromisos: [],
};

const DESGLOSE: DesglosePartidaPlaneacion = {
  partidaId: '44444444-4444-4444-8444-444444444444',
  ordenId: '33333333-3333-4333-8333-333333333333',
  folio: 'OP-000001',
  codigoPieza: 'PIEZA-E2E',
  codigoItem: 'ITM-000001',
  descripcion: 'Partida temporal',
  areaCodigo: null,
  areaNombre: null,
  procesos: [],
  esExterno: false,
  proveedorExterno: null,
  maquinaAsignada: null,
  materialNombre: null,
  cantidadSolicitada: 2,
  cantidadProducida: 1,
  cantidadScrap: 0,
  unidadMedida: 'pieza',
  tiempoEstimadoMinutos: 0,
  operadorAsignadoId: null,
};

function crearWrapper(cliente: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: cliente }, children);
  };
}

const PARTIDAS_POR_DEFECTO: PartidaProgramablePlaneacion[] = [
  {
    ordenId: '33333333-3333-4333-8333-333333333333',
    partidaId: '55555555-5555-4555-8555-555555555555',
    etiqueta: 'OP-000001 · PIEZA-E2E',
    secuenciaSugerida: 1,
    operaciones: [],
  },
];

interface ExtrasRenderizadoOperacion {
  partidasTotal?: number;
  compatibilidad?: CompatibilidadRecursosPlaneacion;
  datosIniciales?: DatosCalendarioPlaneacion;
}

function renderizarOperacion(
  cliente: QueryClient,
  partidas: PartidaProgramablePlaneacion[] = PARTIDAS_POR_DEFECTO,
  extras: ExtrasRenderizadoOperacion = {},
): void {
  const { datosIniciales, ...restoExtras } = extras;
  render(
    createElement(OperacionPlaneacion, {
      datosIniciales: datosIniciales ?? DATOS,
      rangoInicial: { fechaInicio: '2026-09-15', fechaFin: '2026-09-21' },
      partidasProgramables: partidas,
      desglosePartidas: [DESGLOSE],
      ...restoExtras,
    }),
    { wrapper: crearWrapper(cliente) },
  );
}

describe('operación de Planeación en cliente', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usarTiendaPlaneacion.setState({
      rango: null,
      area: null,
      recursoId: null,
      turnos: [],
      estados: [],
      programacionSeleccionadaId: null,
    });
    obtenerCalendarioMock.mockResolvedValue({ exito: true, datos: DATOS });
    obtenerDetalleMock.mockResolvedValue({
      exito: true,
      datos: {
        responsableNombre: 'Ana Planeación',
        recursoNombre: 'CNC-01 · CNC principal',
        grupoEquipoNombre: 'CNC · Centros de maquinado',
        horasEstimadas: 4,
        horasReales: 5,
        horasExceso: 1,
        recursoLiberado: false,
        pausaAdministrativaPendiente: false,
        historial: [{
          creadoEn: '2026-09-14T10:00:00.000Z',
          actorNombre: 'Bruno Planeación',
          motivo: 'Ajuste de turno',
          anterior: {
            recurso: 'CNC-02 · CNC respaldo',
            fechaProgramada: '2026-09-14',
            turno: 'matutino',
            horasEstimadas: 4,
            ordenPrioridad: 2,
          },
          nuevo: {
            recurso: 'CNC-01 · CNC principal',
            fechaProgramada: '2026-09-15',
            turno: 'matutino',
            horasEstimadas: 4,
            ordenPrioridad: 1,
          },
        }],
      },
    });
    programarMock.mockResolvedValue({ exito: true, datos: { id: 'nueva' } });
    reprogramarMock.mockResolvedValue({ exito: true, datos: { id: DATOS.programaciones[0].id } });
    proponerHuecoMock.mockResolvedValue({
      exito: true,
      datos: {
        fecha: '2026-09-21',
        turno: 'matutino',
        horasCapacidad: 8,
        horasProgramadas: 0,
        horasDisponibles: 8,
        holguraHoras: 8,
      },
    });
    activarPreparacionMock.mockResolvedValue({ exito: true, datos: { id: DATOS.programaciones[0].id } });
  });

  it('rechaza prioridad cero antes de invocar la acción de reprogramación', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });
    fireEvent.change(screen.getByLabelText('Prioridad'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    expect(await screen.findByText('La prioridad debe ser un entero mayor a 0')).toBeTruthy();
    expect(reprogramarMock).not.toHaveBeenCalled();
  });

  it('reprograma con la marca Postgres de compare-and-set e invalida la caché', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const invalidarSpy = vi.spyOn(cliente, 'invalidateQueries');
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });
    fireEvent.change(screen.getByLabelText('Motivo de la reprogramación'), {
      target: { value: 'Cambio de capacidad' },
    });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    await waitFor(() => expect(reprogramarMock).toHaveBeenCalledTimes(1));
    expect(reprogramarMock).toHaveBeenCalledWith(
      expect.objectContaining({
        programacionId: DATOS.programaciones[0].id,
        actualizadoEnEsperado: '2026-09-01T12:00:00+00:00',
        fechaProgramada: '2026-09-16',
        motivo: 'Cambio de capacidad',
      }),
    );
    expect(invalidarSpy).toHaveBeenCalledWith({ queryKey: ['planeacion', 'calendario'] });
    expect(invalidarSpy).toHaveBeenCalledWith({ queryKey: ['planeacion', 'detalle-programacion'] });
  });

  it('carga el detalle al seleccionar y muestra responsable, grupo, horas e historial', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    expect(screen.queryByTestId('detalle-programacion-planeacion')).toBeNull();
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));

    const detalle = await screen.findByTestId('detalle-programacion-planeacion');
    await waitFor(() => expect(obtenerDetalleMock).toHaveBeenCalledWith({
      programacionId: DATOS.programaciones[0].id,
    }));
    expect(detalle.textContent).toContain('Ana Planeación');
    expect(detalle.textContent).toContain('CNC · Centros de maquinado');
    expect(detalle.textContent).toContain('5 h');
    expect(detalle.textContent).toContain('1 h');
    expect(detalle.textContent).toContain('Horas estimadas (Planeación)');
    expect(detalle.textContent).toContain('Horas reales (Producción)');
    expect(detalle.textContent).toContain('Historial de cambios');
    expect(detalle.textContent).toContain('Ajuste de turno');
    expect(detalle.textContent).toContain('Bruno Planeación');
  });

  it('PLAN-3: no ofrece aprobar reanudación en una operación en marcha sin pausa', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));

    const detalle = await screen.findByTestId('detalle-programacion-planeacion');
    await waitFor(() => expect(detalle.textContent).toContain('Ana Planeación'));
    expect(within(detalle).queryByTestId('aprobar-pausa-administrativa')).toBeNull();
  });

  it('PLAN-3: ofrece aprobar solo cuando hay pausa administrativa pendiente', async () => {
    obtenerDetalleMock.mockResolvedValue({
      exito: true,
      datos: {
        responsableNombre: 'Ana Planeación',
        recursoNombre: 'CNC-01 · CNC principal',
        grupoEquipoNombre: null,
        horasEstimadas: 4,
        horasReales: 4,
        horasExceso: 0,
        recursoLiberado: false,
        pausaAdministrativaPendiente: true,
        historial: [],
      },
    });
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));

    const detalle = await screen.findByTestId('detalle-programacion-planeacion');
    expect(await within(detalle).findByTestId('aprobar-pausa-administrativa')).toBeTruthy();
    expect(detalle.textContent).toContain('Autoriza al operador a reanudarla');
  });

  it('el clic en el bloque abre el panel con el contexto de la operación (P05)', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    expect(screen.queryByTestId('detalle-programacion-planeacion')).toBeNull();
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));

    const detalle = await screen.findByTestId('detalle-programacion-planeacion');
    await waitFor(() => expect(detalle.textContent).toContain('Ana Planeación'));
    expect(screen.getByTestId('panel-asignacion-planeacion')).toBeTruthy();
  });

  it('ofrece reintentar cuando el detalle falla', async () => {
    obtenerDetalleMock
      .mockResolvedValueOnce({ exito: false, error: 'Fallo temporal' })
      .mockResolvedValueOnce({
        exito: true,
        datos: {
          responsableNombre: 'Ana Planeación',
          recursoNombre: 'CNC-01 · CNC principal',
          grupoEquipoNombre: null,
          horasEstimadas: 4,
          horasReales: 0,
          horasExceso: 0,
          recursoLiberado: false,
          historial: [],
        },
      });
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    const contenedor = await screen.findByTestId('detalle-programacion-planeacion');
    const alerta = await within(contenedor).findByRole('alert');
    expect(alerta.textContent).toContain('No se pudo cargar el detalle');
    fireEvent.click(within(alerta).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Sin cambios registrados.')).toBeTruthy();
    expect(obtenerDetalleMock).toHaveBeenCalledTimes(2);
  });

  it('activa preparación solo desde una programación seleccionada', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    expect(screen.queryByTestId('activar-preparacion-planeacion')).toBeNull();
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });
    fireEvent.click(await screen.findByTestId('activar-preparacion-planeacion'));

    await waitFor(() => expect(activarPreparacionMock).toHaveBeenCalledTimes(1));
    expect(activarPreparacionMock).toHaveBeenCalledWith({
      programacionId: DATOS.programaciones[0].id,
      actualizadoEnEsperado: '2026-09-01T12:00:00+00:00',
    });
  });

  it('muestra el desglose de la partida con "Por definir" y el resumen antes de guardar', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-15' } });

    const desglose = await screen.findByTestId('desglose-partida-planeacion');
    expect(desglose.textContent).toContain('OP-000001 · PIEZA-E2E');
    expect(desglose.textContent).toContain('Por definir');
    expect(desglose.textContent).toContain('1/2 pieza');

    const resumen = screen.getByTestId('resumen-programacion-planeacion');
    expect(resumen.textContent).toContain('Reprogramar en CNC-01');
    expect(resumen.textContent).toContain('2026-09-15');
    expect(resumen.textContent).toContain('Capacidad tras guardar');
  });

  it('bloquea la previsualización por capacidad y propone el siguiente día hábil', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });

    expect(await screen.findByTestId('aviso-capacidad-insuficiente')).toBeTruthy();
    fireEvent.click(screen.getByTestId('buscar-hueco-planeacion'));

    await waitFor(() => expect(proponerHuecoMock).toHaveBeenCalledTimes(1));
    expect(proponerHuecoMock).toHaveBeenCalledWith({
      recursoId: DATOS.programaciones[0].recursoId,
      turno: 'matutino',
      horasEstimadas: 4,
      desdeFecha: '2026-09-16',
    });

    const sugerencia = await screen.findByTestId('hueco-sugerido-planeacion');
    expect(sugerencia.textContent).toContain('2026-09-21');
    fireEvent.click(screen.getByTestId('usar-hueco-sugerido-planeacion'));
    expect((screen.getByLabelText('Fecha programada') as HTMLInputElement).value).toBe('2026-09-21');
  });

  it('el arrastre abre confirmación con resumen y reprograma solo al confirmar', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const tarjeta = screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`);
    const columna = screen.getByTestId('columna-2026-09-16');
    fireEvent.dragStart(tarjeta, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent.drop(columna, {
      dataTransfer: { getData: () => DATOS.programaciones[0].id },
    });

    const dialogo = await screen.findByTestId('dialogo-reprogramacion-planeacion');
    expect(dialogo.textContent).toContain('Reprogramar por arrastre');
    expect(dialogo.textContent).toContain('OP-000001 · PIEZA-E2E');
    expect(reprogramarMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Motivo de la reprogramación'), {
      target: { value: 'Cambio de capacidad' },
    });
    fireEvent.click(screen.getByTestId('confirmar-reprogramacion-planeacion'));
    await waitFor(() =>
      expect(reprogramarMock).toHaveBeenCalledWith(
        expect.objectContaining({
          programacionId: DATOS.programaciones[0].id,
          fechaProgramada: '2026-09-16',
          motivo: 'Cambio de capacidad',
        }),
      ),
    );
  });

  it('al arrastrar a un día sin capacidad ofrece la guía y cierra el diálogo al navegar', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const tarjeta = screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`);
    const columna = screen.getByTestId('columna-2026-09-17');
    fireEvent.dragStart(tarjeta, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent.drop(columna, {
      dataTransfer: { getData: () => DATOS.programaciones[0].id },
    });

    const dialogo = screen.getByTestId('dialogo-reprogramacion-planeacion');
    expect(dialogo.textContent).toContain('no tiene turnos configurados');
    fireEvent.click(within(dialogo).getByRole('button', { name: '¿Cómo lo configuro?' }));

    const guia = screen.getByTestId('guia-capacidad');
    fireEvent.click(within(guia).getByRole('link', { name: /Abrir Capacidad instalada/ }));

    // Navegar a la misma página no debe dejar el diálogo de reprogramación encima.
    expect(screen.queryByTestId('dialogo-reprogramacion-planeacion')).toBeNull();
  });

  it('abre el detalle de una orden concluida en lugar de reprogramar y bloquea el arrastre', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const programacionConcluida = {
      ...DATOS.programaciones[0],
      estadoPlaneacion: 'completada' as const,
      ordenEstado: 'completada' as const,
      ordenEstadoSii: 'PRODUCCION_COMPLETADA' as const,
    };
    obtenerDetalleConcluidaMock.mockResolvedValue({
      exito: true,
      datos: {
        orden: { folio: 'OP-000001' },
        areas: [],
        responsables: {},
        recursos: [],
        puedeEntregar: true,
      },
    });
    // El calendario se refresca al montar, así que el mock debe devolver la
    // misma programación concluida que el snapshot inicial.
    obtenerCalendarioMock.mockResolvedValue({
      exito: true,
      datos: { ...DATOS, programaciones: [programacionConcluida] },
    });
    renderizarOperacion(cliente, PARTIDAS_POR_DEFECTO, {
      datosIniciales: { ...DATOS, programaciones: [programacionConcluida] },
    });

    const tarjeta = screen.getByTestId(`programacion-${programacionConcluida.id}`);
    expect(tarjeta.getAttribute('draggable')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Seleccionar' })).toBeNull();

    fireEvent.click(tarjeta);

    expect(await screen.findByTestId('panel-detalle-orden-concluida')).toBeTruthy();
    await waitFor(() => expect(obtenerDetalleConcluidaMock).toHaveBeenCalledWith({
      ordenId: programacionConcluida.ordenId,
    }));
    expect(screen.queryByTestId('panel-programar-partida')).toBeNull();
    expect(screen.queryByTestId('detalle-programacion-planeacion')).toBeNull();

    fireEvent.drop(screen.getByTestId('columna-2026-09-16'), {
      dataTransfer: { getData: () => programacionConcluida.id },
    });
    expect(screen.queryByTestId('dialogo-reprogramacion-planeacion')).toBeNull();
  });

  it('muestra Completada cuando la orden ya terminó aunque la programación tenga un estado viejo (C31)', () => {
    const programacionBloqueada = {
      ...DATOS.programaciones[0],
      estadoPlaneacion: 'bloqueada' as const,
      ordenEstado: 'completada' as const,
    };
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{ programacion: programacionBloqueada, desglose: DESGLOSE }],
        programacionSeleccionadaId: null,
      }),
    );

    const fila = screen.getByTestId(`programacion-${programacionBloqueada.id}`);
    expect(within(fila).getByText('Completada')).toBeTruthy();
    expect(within(fila).queryByText('Bloqueada')).toBeNull();
  });

  it('programa por operación del ruteo preseleccionando la pendiente (C9.0)', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente, [
      {
        ordenId: '33333333-3333-4333-8333-333333333333',
        partidaId: '55555555-5555-4555-8555-555555555555',
        etiqueta: 'OP-000001 · PIEZA-E2E',
        secuenciaSugerida: 2,
        operaciones: [
          {
            metaProcesoId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            secuencia: 1,
            nombre: 'Corte',
            programada: true,
          },
          {
            metaProcesoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            secuencia: 2,
            nombre: 'Doblez',
            programada: false,
          },
        ],
      },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Programar operación' }));
    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: '55555555-5555-4555-8555-555555555555' },
    });
    const selectorOperacion = screen.getByLabelText('Operación') as HTMLSelectElement;
    expect(selectorOperacion.value).toBe('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(screen.queryByLabelText('Secuencia')).toBeNull();

    fireEvent.change(screen.getAllByLabelText('Recurso').at(-1)!, {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('Fecha programada'), {
      target: { value: '2026-09-17' },
    });
    fireEvent.change(screen.getByLabelText('Horas estimadas'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    await waitFor(() => expect(programarMock).toHaveBeenCalledTimes(1));
    expect(programarMock).toHaveBeenCalledWith(
      expect.objectContaining({
        partidaId: '55555555-5555-4555-8555-555555555555',
        secuencia: null,
        metaProcesoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      }),
    );
  });

  it('bloquea la operación posterior mientras no haya piezas del proceso previo', () => {
    const partida = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '55555555-5555-4555-8555-555555555555',
      etiqueta: 'OP-000001 · PIEZA-E2E',
      secuenciaSugerida: 1,
      operaciones: [
        {
          metaProcesoId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          secuencia: 1,
          nombre: 'Corte',
          programada: false,
          piezasDisponibles: null,
          disponibilidadError: false,
        },
        {
          metaProcesoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          secuencia: 2,
          nombre: 'Doblez',
          programada: false,
          piezasDisponibles: 0,
          disponibilidadError: false,
        },
      ],
    } satisfies PartidaProgramablePlaneacion;
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [partida],
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), { target: { value: partida.partidaId } });
    const selector = screen.getByLabelText('Operación') as HTMLSelectElement;
    expect(selector.value).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect((selector.options[2] as HTMLOptionElement).disabled).toBe(true);
    expect(selector.options[2]!.textContent).toContain('sin piezas de Corte');
  });

  it('ofrece crear el lote detectado por el servidor', async () => {
    const partida = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '55555555-5555-4555-8555-555555555555',
      etiqueta: 'OP-000001 · PIEZA-E2E',
      secuenciaSugerida: 1,
      operaciones: [{
        metaProcesoId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        secuencia: 1,
        nombre: 'CORTE LASER',
        programada: false,
        materialId: 'material-1',
        materialCodigo: 'LAM-CR-16',
        espesorMm: 1.6,
        pendientePiezas: 100,
        horasEstimadasSugeridas: 0.5,
        recursoIdSugerido: DATOS.recursos[0].id,
        fechaProgramadaSugerida: '2026-11-30',
      }],
    } satisfies PartidaProgramablePlaneacion;
    const onCrearLote = vi.fn(async () => null);
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [partida],
        onEnviar: async () => ({ exito: true as const }),
        onCrearLote,
        sugerenciasLote: [{
          clave: 'orden-1|material-1|1.6|corte',
          ordenId: partida.ordenId,
          procesoNombre: 'CORTE LASER',
          materialCodigo: 'LAM-CR-16',
          espesorMm: 1.6,
          items: [{ partidaId: partida.partidaId, etiqueta: partida.etiqueta, cantidad: 100 }],
          mensaje: '2 ítems comparten CORTE LASER',
        }],
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), { target: { value: partida.partidaId } });
    const boton = screen.getByTestId(/crear-lote-planeacion-/u);
    fireEvent.click(boton);
    await waitFor(() => expect(onCrearLote).toHaveBeenCalledTimes(1));
  });

  it('al elegir una operación completa los datos confirmados del ruteo y el compromiso comercial', () => {
    const avisoFecha = vi.fn();
    const partida = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '55555555-5555-4555-8555-555555555555',
      etiqueta: 'OP-000001 · PIEZA-E2E',
      secuenciaSugerida: 1,
      operaciones: [
        {
          metaProcesoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          secuencia: 1,
          nombre: 'Corte',
          programada: false,
          recursoIdSugerido: DATOS.recursos[0].id,
          fechaProgramadaSugerida: '2026-10-29',
          horasEstimadasSugeridas: 2.5,
        },
      ],
    } satisfies PartidaProgramablePlaneacion;

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [partida],
        onCambiarFecha: avisoFecha,
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partida.partidaId },
    });

    expect((screen.getByLabelText('Recurso') as HTMLSelectElement).value).toBe(
      DATOS.recursos[0].id,
    );
    expect((screen.getByLabelText('Fecha programada') as HTMLInputElement).value).toBe(
      '2026-10-29',
    );
    expect(screen.getByTestId('planeacion-horas-fijas').textContent).toContain('2.5');
    expect(screen.getByTestId('sugerencias-ruteo-planeacion').textContent).toContain(
      'no reserva el recurso',
    );
    expect(avisoFecha).toHaveBeenCalledWith('2026-10-29');
  });

  it('impide crear una segunda programación de una operación ya programada (C22)', () => {
    const partida = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '66666666-6666-4666-8666-666666666666',
      etiqueta: 'OP-000002 · PIEZA-C22',
      secuenciaSugerida: 1,
      operaciones: [
        {
          metaProcesoId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          secuencia: 1,
          nombre: 'Corte',
          programada: true,
          recursoIdSugerido: DATOS.recursos[0].id,
          fechaProgramadaSugerida: '2026-10-29',
          horasEstimadasSugeridas: 2.5,
        },
      ],
    } satisfies PartidaProgramablePlaneacion;
    const enviar = vi.fn();

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [partida],
        onCambiarFecha: vi.fn(),
        onEnviar: enviar,
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partida.partidaId },
    });

    expect(screen.getByTestId('operacion-ya-programada-planeacion').textContent)
      .toContain('Reprogramar');
    const guardar = screen.getByTestId('guardar-asignacion-planeacion') as HTMLButtonElement;
    expect(guardar.disabled).toBe(true);
    fireEvent.click(guardar);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('pinta el resumen de carga semanal antes de los filtros, con ocupadas/capacidad y libre (C9.1)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const resumen = screen.getByTestId('resumen-carga-semanal');
    expect(resumen.textContent).toContain('CNC-01 · CNC principal');
    expect(resumen.textContent).toContain('4.0/8 h');
    expect(resumen.textContent).toContain('Libre');
    expect(screen.getByTestId('libre-CNC-01').textContent).toBe('4 h');

    const insignia = within(resumen).getByTestId('insignia-saturacion-saturado');
    expect(insignia.getAttribute('aria-label')).toBe('Saturado: 8.0/8 h');

    const fechaInicial = screen.getByLabelText('Fecha inicial');
    expect(resumen.compareDocumentPosition(fechaInicial) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('muestra el domingo con solo horas reales en la matriz, sin un 0/0 (día sin jornada)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const domingo = {
      ...DATOS.cargas[0],
      fechaProgramada: '2026-09-20',
      horasCapacidad: 0,
      horasProgramadas: 0,
      horasReales: 2.5,
      horasDisponibles: 0,
      porcentajeOcupacion: 0,
      sobrecargado: false,
    };
    renderizarOperacion(cliente, PARTIDAS_POR_DEFECTO, {
      datosIniciales: { ...DATOS, cargas: [...DATOS.cargas, domingo] },
    });

    const reales = screen.getByTestId('reales-CNC-01-2026-09-20');
    expect(reales.textContent).toContain('2.5 h trabajadas');
    expect(screen.getByTestId('resumen-carga-semanal').textContent).not.toContain('0/0 h');
  });

  it('muestra el tiempo trabajado dentro del chip y sin línea aparte', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const trabajado = {
      ...DATOS.cargas[0],
      fechaProgramada: '2026-09-18',
      horasCapacidad: 8,
      horasProgramadas: 0,
      horasReales: 4.34,
    };
    renderizarOperacion(cliente, PARTIDAS_POR_DEFECTO, {
      datosIniciales: { ...DATOS, cargas: [...DATOS.cargas, trabajado] },
    });

    const chip = screen.getByTestId('reales-CNC-01-2026-09-18');
    expect(chip.textContent).toContain('4.34/8 h');
    expect(chip.textContent).not.toContain('trabajadas');
    expect(screen.getByTestId('resumen-carga-semanal').textContent)
      .not.toContain('4.34 h trabajadas');
  });

  it('mientras la capacidad carga no declara «Sin capacidad configurada» (C9.1)', () => {
    obtenerCalendarioMock.mockImplementation(() => new Promise(() => {}));
    usarTiendaPlaneacion.setState({
      rango: { fechaInicio: '2026-09-15', fechaFin: '2026-09-21' },
    });
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    expect(screen.getByText('Cargando capacidad…')).toBeTruthy();
    expect(screen.queryByText('Sin capacidad configurada')).toBeNull();
  });

  it('las vistas y la navegación se pintan antes que los filtros del calendario (C9.1/P-02)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const navegacion = screen.getByRole('group', { name: 'Navegación del calendario' });
    const fechaInicial = screen.getByLabelText('Fecha inicial');
    expect(
      navegacion.compareDocumentPosition(fechaInicial) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('Área y Turnos viven en «Más filtros», cerrado sin filtros activos (C9.1/P-02)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const pliegue = screen.getByTestId('mas-filtros-planeacion') as HTMLDetailsElement;
    expect(pliegue.open).toBe(false);
    expect(within(pliegue).getByLabelText('Área')).toBeTruthy();
    expect(within(pliegue).getByText('Turnos')).toBeTruthy();
  });

  it('con área activa el pliegue abre (C9.1/P-02)', () => {
    usarTiendaPlaneacion.setState({ area: 'taller' });
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const pliegue = screen.getByTestId('mas-filtros-planeacion') as HTMLDetailsElement;
    expect(pliegue.open).toBe(true);
  });

  it('la opción de recurso incluye su área (C9.1/P-02)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    const selectorRecurso = screen.getAllByLabelText('Recurso')[0] as HTMLElement;
    expect(within(selectorRecurso).getByText('CNC-01 · CNC principal (Taller)')).toBeTruthy();
  });

  it('Limpiar filtros vuelve a la vista Semana (C9.1/P-02)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId('vista-planeacion-mes'));
    expect(screen.getByTestId('vista-mes')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(screen.getByTestId('vista-semana')).toBeTruthy();
  });

  it('el calendario agrupa en una tarjeta los ítems de la misma orden', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const segunda = {
      ...DATOS.programaciones[0],
      id: '88888888-8888-4888-8888-888888888888',
      partidaId: '99999999-9999-4999-8999-999999999999',
      secuencia: 2,
      operacionNombre: 'Corte',
    };
    renderizarOperacion(cliente, PARTIDAS_POR_DEFECTO, {
      datosIniciales: { ...DATOS, programaciones: [DATOS.programaciones[0], segunda] },
    });

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    expect(within(tarjeta).getAllByTestId(/^programacion-/u)).toHaveLength(2);
    expect(within(tarjeta).getByText('2 ítems')).toBeTruthy();
  });

  it('agrupa los ítems de una misma orden en una sola tarjeta', () => {    const segunda = {
      ...DATOS.programaciones[0],
      id: '66666666-6666-4666-8666-666666666666',
      partidaId: '77777777-7777-4777-8777-777777777777',
      secuencia: 2,
      operacionNombre: 'Corte',
      horasEstimadas: 2,
    };
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [
          { programacion: DATOS.programaciones[0], desglose: DESGLOSE },
          { programacion: segunda, desglose: { ...DESGLOSE, codigoItem: 'ITM-000002' } },
        ],
        programacionSeleccionadaId: null,
        compacta: true,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    expect(within(tarjeta).getAllByTestId(/^programacion-/u)).toHaveLength(2);
    expect(within(tarjeta).getByText('2 ítems')).toBeTruthy();
    expect(within(tarjeta).getByText('OP-000001')).toBeTruthy();
  });

  it('cuenta partidas, no filas, aunque convivan operaciones y una fila heredada', () => {
    const base = DATOS.programaciones[0];
    const heredada = { ...base, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', metaProcesoId: null };
    const corte = {
      ...base, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      metaProcesoId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', secuencia: 1, operacionNombre: 'Corte',
    };
    const doblez = {
      ...corte, id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      metaProcesoId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', secuencia: 2, operacionNombre: 'Doblez',
      partidaId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    };
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [heredada, corte, doblez].map((programacion) => ({ programacion, desglose: DESGLOSE })),
        programacionSeleccionadaId: null,
        compacta: false,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${base.ordenId}`);
    expect(within(tarjeta).getByText('2 ítems')).toBeTruthy();
    expect(within(tarjeta).getAllByTestId(/^programacion-/u)).toHaveLength(3);
    fireEvent.click(within(tarjeta).getByTestId(`resumen-orden-${base.ordenId}`));
    expect(screen.getByText('Ítems programados').parentElement?.textContent).toContain('2');
  });

  it('el calendario no pinta la fila heredada cuando la partida ya tiene operación', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const base = DATOS.programaciones[0];
    const heredada = { ...base, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', metaProcesoId: null };
    const porOperacion = [0, 1].map((indice) => ({
      ...base,
      id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb${indice}`,
      metaProcesoId: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${indice}`,
      secuencia: indice + 1,
      operacionNombre: indice === 0 ? 'Corte' : 'Doblez',
    }));
    renderizarOperacion(cliente, PARTIDAS_POR_DEFECTO, {
      datosIniciales: {
        ...DATOS,
        programaciones: [heredada, ...porOperacion],
      },
    });

    const tarjeta = screen.getByTestId(`orden-planeacion-${base.ordenId}`);
    expect(within(tarjeta).getAllByTestId(/^programacion-/u)).toHaveLength(2);
    expect(within(tarjeta).queryByText(/ítems?/u)).toBeNull();
  });

  it('la tarjeta de orden muestra Ítem, procesos y horas por ítem (C9.1/P-04)', () => {
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{ programacion: DATOS.programaciones[0], desglose: DESGLOSE }],
        programacionSeleccionadaId: null,
        compacta: true,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    expect(within(tarjeta).getByText('Ítem ITM-000001')).toBeTruthy();
    expect(within(tarjeta).getByText(/Procesos: Por definir/u)).toBeTruthy();
    expect(tarjeta.textContent).toContain('4 h');
  });

  it('la tarjeta de orden muestra la operación programada del ruteo (P04)', () => {
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{
          programacion: {
            ...DATOS.programaciones[0],
            secuencia: 2,
            operacionNombre: 'Corte',
          },
          desglose: DESGLOSE,
        }],
        programacionSeleccionadaId: null,
        compacta: true,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    expect(within(tarjeta).getByText('2. Corte')).toBeTruthy();
    expect(tarjeta.textContent).toContain('Ítem ITM-000001');
  });

  it('la tarjeta declara Ítem «Por definir», procesos capturados y ya no muestra Avance (C9.1)', () => {
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{
          programacion: DATOS.programaciones[0],
          desglose: { ...DESGLOSE, codigoItem: null, procesos: ['Corte', 'Doblez'] },
        }],
        programacionSeleccionadaId: null,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    expect(tarjeta.textContent).toContain('Ítem Por definir');
    expect(tarjeta.textContent).toContain('Corte · Doblez');
    expect(tarjeta.textContent).not.toContain('Avance');
  });

  it('la tarjeta de orden sobrecargada muestra el semáforo «Sobrecargado» con horas (C9.1/P-03)', () => {
    const cargaSobrecargada: CargaCapacidadDiaria = {
      recursoId: '11111111-1111-4111-8111-111111111111',
      area: 'taller',
      fechaProgramada: '2026-09-15',
      turno: 'matutino',
      horasCapacidad: 8,
      horasProgramadas: 9,
      horasReales: 0,
      horasExceso: 1,
      horasDisponibles: 0,
      porcentajeOcupacion: 112.5,
      sobrecargado: true,
    };

    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{
          programacion: DATOS.programaciones[0],
          desglose: DESGLOSE,
          carga: cargaSobrecargada,
          recurso: DATOS.recursos[0],
        }],
        programacionSeleccionadaId: null,
      }),
    );

    const tarjeta = screen.getByTestId(`orden-planeacion-${DATOS.programaciones[0].ordenId}`);
    const insignia = within(tarjeta).getByTestId('insignia-saturacion-sobrecargado');
    expect(insignia.textContent).toContain('Sobrecargado');
    expect(insignia.textContent).toContain('9/8 h');
    expect(insignia.getAttribute('aria-label')).toBe('Sobrecargado: 9/8 h');
  });

  it('el título de la orden abre el resumen rápido sin seleccionar y «Abrir orden» navega a la ficha (C9.1/P-08)', async () => {
    const seleccionarMock = vi.fn();
    const programacion = DATOS.programaciones[0];
    render(
      createElement(TarjetaOrdenPlaneacion, {
        items: [{ programacion, desglose: DESGLOSE }],
        programacionSeleccionadaId: null,
        onSeleccionar: seleccionarMock,
      }),
    );

    const titulo = screen.getByTestId(`resumen-orden-${programacion.ordenId}`);
    fireEvent.click(titulo);

    expect(seleccionarMock).not.toHaveBeenCalled();
    const dialogo = await screen.findByTestId('resumen-orden-planeacion');
    expect(dialogo.textContent).toContain('OP-000001');

    fireEvent.click(screen.getByTestId(`abrir-orden-${programacion.ordenId}`));
    expect(empujarRutaMock).toHaveBeenCalledWith(`/ordenes?ordenId=${programacion.ordenId}`);
  });

  it('precarga la secuencia sugerida al elegir una partida heredada (C9.2/P06)', () => {
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [{ ...PARTIDAS_POR_DEFECTO[0], secuenciaSugerida: 7 }],
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: PARTIDAS_POR_DEFECTO[0].partidaId },
    });

    expect((screen.getByLabelText('Secuencia') as HTMLInputElement).value).toBe('7');
  });

  it('avisa cuántas partidas quedaron fuera del tope del selector (C9.2/P06)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente, undefined, { partidasTotal: 305 });
    fireEvent.click(screen.getByRole('button', { name: 'Programar operación' }));

    expect(screen.getByTestId('aviso-partidas-truncadas-planeacion').textContent).toContain(
      'Mostrando 1 de 305 partidas',
    );
  });

  it('solo ofrece recursos compatibles con el grupo de la operación (PLAN-1)', () => {
    const recursoCompatible = { ...DATOS.recursos[0] };
    const recursoOtroGrupo = {
      ...DATOS.recursos[0],
      id: '99999999-9999-4999-8999-999999999999',
      codigo: 'DBL-01',
      nombre: 'Dobladora',
    };
    const partida = PARTIDAS_POR_DEFECTO[0];
    const compatibilidad: CompatibilidadRecursosPlaneacion = {
      grupoPorRecurso: {
        [recursoCompatible.id]: { id: 'grupo-laser', nombre: 'Láser' },
        [recursoOtroGrupo.id]: { id: 'grupo-doblez', nombre: 'Doblez' },
      },
      gruposRequeridosPorPartida: { [partida.partidaId]: ['grupo-laser'] },
      gruposRequeridosPorOperacion: {},
      nombrePorGrupo: { 'grupo-laser': 'Láser', 'grupo-doblez': 'Doblez' },
    };

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: [recursoOtroGrupo, recursoCompatible],
        partidasProgramables: [partida],
        compatibilidad,
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partida.partidaId },
    });

    const selector = screen.getByLabelText('Recurso') as HTMLSelectElement;
    const opciones = within(selector).getAllByRole('option');
    expect(opciones).toHaveLength(2);
    expect(opciones[1].textContent).toContain('CNC-01');
    expect(opciones[1].textContent).toContain('Láser');
    expect(opciones[1].textContent).not.toContain('(otro grupo)');
    expect(opciones.some((opcion) => opcion.textContent?.includes('Doblez'))).toBe(false);

    fireEvent.change(selector, { target: { value: recursoCompatible.id } });
    expect(
      (screen.getByTestId('guardar-asignacion-planeacion') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('evalúa el grupo contra la operación elegida, no contra toda la partida (C11)', () => {
    const recursoLaser = { ...DATOS.recursos[0] };
    const recursoDoblez = {
      ...DATOS.recursos[0],
      id: '99999999-9999-4999-8999-999999999998',
      codigo: 'DBL-02',
      nombre: 'Dobladora',
    };
    const partida: PartidaProgramablePlaneacion = {
      ...PARTIDAS_POR_DEFECTO[0],
      operaciones: [
        {
          metaProcesoId: 'meta-laser', secuencia: 1, nombre: 'Láser fibra',
          programada: false, grupoEquipoId: 'grupo-laser',
        },
        {
          metaProcesoId: 'meta-doblez', secuencia: 2, nombre: 'Doblez',
          programada: false, grupoEquipoId: 'grupo-doblez',
        },
      ],
    };
    const compatibilidad: CompatibilidadRecursosPlaneacion = {
      grupoPorRecurso: {
        [recursoLaser.id]: { id: 'grupo-laser', nombre: 'Láser' },
        [recursoDoblez.id]: { id: 'grupo-doblez', nombre: 'Doblez' },
      },
      gruposRequeridosPorPartida: { [partida.partidaId]: ['grupo-laser', 'grupo-doblez'] },
      gruposRequeridosPorOperacion: {
        'meta-laser': ['grupo-laser'],
        'meta-doblez': ['grupo-doblez'],
      },
      nombrePorGrupo: { 'grupo-laser': 'Láser', 'grupo-doblez': 'Doblez' },
    };

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: [recursoDoblez, recursoLaser],
        partidasProgramables: [partida],
        compatibilidad,
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partida.partidaId },
    });

    const selector = screen.getByLabelText('Recurso') as HTMLSelectElement;
    const opcion = (codigo: string) => within(selector).getAllByRole('option')
      .find((option) => option.textContent?.includes(codigo));
    expect(opcion('CNC-01')).toBeTruthy();
    expect(opcion('DBL-02')).toBeUndefined();
    expect(screen.getByTestId('ruteo-equipo-operacion-planeacion').textContent).toContain('Láser');

    fireEvent.change(screen.getByLabelText('Operación'), {
      target: { value: 'meta-doblez' },
    });

    expect(opcion('DBL-02')).toBeTruthy();
    expect(opcion('CNC-01')).toBeUndefined();
    expect(screen.getByTestId('ruteo-equipo-operacion-planeacion').textContent).toContain('Doblez');
  });

  it('el aviso de sobrecapacidad muestra el exceso en horas antes de guardar (C9.2/P09)', () => {
    const carga: CargaCapacidadDiaria = {
      recursoId: '11111111-1111-4111-8111-111111111111',
      area: 'taller',
      fechaProgramada: '2026-09-16',
      turno: 'matutino',
      horasCapacidad: 8,
      horasProgramadas: 8,
      horasReales: 0,
      horasExceso: 0,
      horasDisponibles: 0,
      porcentajeOcupacion: 100,
      sobrecargado: true,
    };

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: PARTIDAS_POR_DEFECTO,
        cargas: [carga],
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: PARTIDAS_POR_DEFECTO[0].partidaId },
    });
    fireEvent.change(screen.getByLabelText('Recurso'), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('Fecha programada'), {
      target: { value: '2026-09-16' },
    });
    fireEvent.change(screen.getByLabelText('Horas estimadas'), { target: { value: '4' } });

    const aviso = screen.getByTestId('aviso-capacidad-insuficiente');
    expect(aviso.textContent).toContain('Excede la capacidad por 4 h (12/8 h)');
    expect(within(aviso).getByTestId('insignia-saturacion-sobrecargado')).toBeTruthy();
    // La RPC es la autoridad: el aviso no deshabilita Guardar (C9.2/P09).
    expect(
      (screen.getByTestId('guardar-asignacion-planeacion') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('reparte una operación de 15.25 h en dos días y guarda los días elegidos (C16)', async () => {
    const carga: CargaCapacidadDiaria = {
      recursoId: '11111111-1111-4111-8111-111111111111',
      area: 'taller',
      fechaProgramada: '2026-09-16',
      turno: 'matutino',
      horasCapacidad: 8,
      horasProgramadas: 0,
      horasReales: 0,
      horasExceso: 0,
      horasDisponibles: 8,
      porcentajeOcupacion: 0,
      sobrecargado: false,
    };
    const partidaLarga: PartidaProgramablePlaneacion = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '55555555-5555-4555-8555-555555555555',
      etiqueta: 'OP-000001 — PIEZA-LARGA',
      secuenciaSugerida: 1,
      operaciones: [{
        metaProcesoId: 'meta-laser-largo',
        secuencia: 1,
        nombre: 'Láser fibra',
        programada: false,
        recursoIdSugerido: '11111111-1111-4111-8111-111111111111',
        fechaProgramadaSugerida: '2026-09-16',
        horasEstimadasSugeridas: 15.25,
      }],
    };
    const proponerPlan = vi.fn().mockResolvedValue({
      exito: true as const,
      datos: {
        desdeFecha: '2026-09-16',
        horasTotales: 15.25,
        dias: [
          { fecha: '2026-09-16', horas: 8 },
          { fecha: '2026-09-17', horas: 7.25 },
        ],
      },
    });
    const enviarMultidia = vi.fn().mockResolvedValue({ exito: true as const });

    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [partidaLarga],
        cargas: [carga],
        onEnviar: async () => ({ exito: true as const }),
        onProponerPlanMultidia: proponerPlan,
        onEnviarMultidia: enviarMultidia,
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partidaLarga.partidaId },
    });

    expect(screen.getByTestId('plan-multidia-planeacion').textContent).toContain(
      'Esta operación no cabe en un turno',
    );
    expect(
      (screen.getByTestId('guardar-asignacion-planeacion') as HTMLButtonElement).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByTestId('proponer-plan-multidia'));
    await waitFor(() => expect(screen.getByTestId('plan-multidia-fecha-2')).toBeTruthy());
    expect((screen.getByTestId('plan-multidia-fecha-1') as HTMLInputElement).value).toBe('2026-09-16');
    expect((screen.getByTestId('plan-multidia-fecha-2') as HTMLInputElement).value).toBe('2026-09-17');

    fireEvent.change(screen.getByTestId('plan-multidia-fecha-2'), {
      target: { value: '2026-09-18' },
    });
    fireEvent.click(screen.getByTestId('guardar-plan-multidia'));

    await waitFor(() => expect(enviarMultidia).toHaveBeenCalledOnce());
    expect(enviarMultidia).toHaveBeenCalledWith(expect.objectContaining({
      tipo: 'multidia',
      metaProcesoId: 'meta-laser-largo',
      horasTotales: 15.25,
      dias: [
        { fecha: '2026-09-16', horas: 8 },
        { fecha: '2026-09-18', horas: 7.25 },
      ],
    }));
  });

  it('cuando el equipo no tiene turnos configurados explica dónde configurarlo (guía visual)', () => {
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: PARTIDAS_POR_DEFECTO,
        cargas: [],
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: PARTIDAS_POR_DEFECTO[0].partidaId },
    });
    fireEvent.change(screen.getByLabelText('Recurso'), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('Fecha programada'), {
      target: { value: '2026-09-16' },
    });
    fireEvent.change(screen.getByLabelText('Horas estimadas'), { target: { value: '4' } });

    const resumen = screen.getByTestId('resumen-programacion-planeacion');
    expect(resumen.textContent).toContain('no tiene turnos configurados');
    fireEvent.click(within(resumen).getByRole('button', { name: '¿Cómo lo configuro?' }));

    const dialogo = screen.getByTestId('guia-capacidad');
    expect(
      within(dialogo).getByRole('link', { name: /Abrir Capacidad instalada/ }).getAttribute('href'),
    ).toBe('/planeacion#capacidad-instalada');
  });

  it('una fecha fuera del rango consulta la capacidad real con «Verificando capacidad…» (C9.2/P09)', async () => {
    let resolverConsulta: (resultado: { exito: true; datos: typeof DATOS }) => void = () => {};
    obtenerCalendarioMock.mockImplementation(
      (filtros: { fechaInicio: string; fechaFin: string }) => {
        if (filtros.fechaInicio === filtros.fechaFin) {
          return new Promise<{ exito: true; datos: typeof DATOS }>((resolver) => {
            resolverConsulta = resolver;
          });
        }
        return Promise.resolve({ exito: true, datos: DATOS });
      },
    );
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), {
      target: { value: '2026-10-05' },
    });

    expect(await screen.findByTestId('verificando-capacidad-planeacion')).toBeTruthy();
    expect(
      screen.queryByText(
        'Este equipo no tiene turnos configurados para ese día, así que todavía no se puede comparar la carga.',
      ),
    ).toBeNull();
    // Dos llamadas: el refetch al montar (corrección obs 5) y la consulta de
    // capacidad de la fecha fuera de rango.
    expect(obtenerCalendarioMock).toHaveBeenCalledTimes(2);
    expect(obtenerCalendarioMock).toHaveBeenCalledWith({
      fechaInicio: '2026-10-05',
      fechaFin: '2026-10-05',
    });

    resolverConsulta({ exito: true, datos: DATOS });
    await waitFor(() =>
      expect(screen.queryByTestId('verificando-capacidad-planeacion')).toBeNull(),
    );
  });

  it('dentro del rango la capacidad viaja en el calendario y no hay consulta extra (C9.2/P09)', () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);

    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));
    fireEvent.change(screen.getByLabelText('Fecha programada'), {
      target: { value: '2026-09-16' },
    });

    expect(screen.queryByTestId('verificando-capacidad-planeacion')).toBeNull();
    // Solo el refetch al montar: no se consulta capacidad adicional dentro del rango.
    expect(obtenerCalendarioMock).toHaveBeenCalledTimes(1);
  });

  it('resume los procesos de la bolsa con la misma regla de Órdenes (C9.4/P-19)', () => {
    render(
      createElement(PanelBolsaPlaneacion, {
        bolsa: {
          pausadasSinPlan: [{
            partidaId: '55555555-5555-4555-8555-555555555555',
            ordenId: DATOS.programaciones[0].ordenId,
            folio: 'OP-000001',
            codigoPieza: 'PIEZA-E2E',
            areaCodigo: 'taller',
            procesos: [' Corte ', 'corte', 'Doblez'],
            horas: 2,
            estimadoMinutos: 120,
          }],
          activasSinFechaHoy: [],
          sugerencias: [],
          bloqueadasPorEquipo: [],
        },
        procesando: false,
        mensaje: null,
        error: null,
        onAsignar: async () => ({ exito: true as const }),
      }),
    );

    expect(screen.getByTestId('bolsa-pausadas').textContent).toContain(
      'Corte (2 operaciones) · Doblez',
    );
  });

  it('pinta la propuesta aceptada en el calendario y abre el panel preseleccionado', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const partida = PARTIDAS_POR_DEFECTO[0];
    renderizarOperacion(cliente, undefined, {
      datosIniciales: {
        ...DATOS,
        compromisos: [{
          partidaId: partida.partidaId,
          ordenId: partida.ordenId,
          folio: 'OP-000001',
          codigoPieza: 'PIEZA-E2E',
          fechaCompromiso: '2026-09-18',
          areaCodigo: 'taller',
          procesos: ['Corte'],
          horas: 2,
          estimadoMinutos: 120,
        }],
      },
    });

    fireEvent.click(screen.getByTestId(`programar-compromiso-${partida.partidaId}`));

    await waitFor(() => expect(
      (screen.getByLabelText('Fecha programada') as HTMLInputElement).value,
    ).toBe('2026-09-18'));
    expect(screen.queryByLabelText('Partida')).toBeNull();
    expect((screen.getByLabelText('Horas estimadas') as HTMLInputElement).value).toBe('2');
  });

  it('preselecciona las horas de la operación del ruteo, no el total de la partida (O-1126_09)', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const partida: PartidaProgramablePlaneacion = {
      ordenId: '33333333-3333-4333-8333-333333333333',
      partidaId: '55555555-5555-4555-8555-555555555555',
      etiqueta: 'O-1126_09 · IT01',
      secuenciaSugerida: 1,
      operaciones: [
        {
          metaProcesoId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          secuencia: 1,
          nombre: 'Corte laser',
          programada: false,
          horasEstimadasSugeridas: 4,
        },
        {
          metaProcesoId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          secuencia: 2,
          nombre: 'Doblado',
          programada: false,
          horasEstimadasSugeridas: 3,
        },
      ],
    };
    renderizarOperacion(cliente, [partida], {
      datosIniciales: {
        ...DATOS,
        compromisos: [{
          partidaId: partida.partidaId,
          ordenId: partida.ordenId,
          folio: 'O-1126_09',
          codigoPieza: 'IT01',
          fechaCompromiso: '2026-09-18',
          areaCodigo: 'taller',
          procesos: ['Corte laser', 'Doblado'],
          horas: 7,
          estimadoMinutos: 420,
        }],
      },
    });

    fireEvent.click(screen.getByTestId(`programar-compromiso-${partida.partidaId}`));

    await waitFor(() => expect(
      (screen.getByLabelText('Operación') as HTMLSelectElement).value,
    ).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
    expect(screen.queryByLabelText('Partida')).toBeNull();
    // La partida se comprometió por 7 h, pero la operación pendiente (corte) son 4 h:
    // el doblado (3 h) se programa en su propia máquina después.
    expect((screen.getByLabelText('Operación') as HTMLSelectElement).value).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );
    expect(screen.getByTestId('planeacion-horas-fijas').textContent).toContain('4');
  });

  it('un rechazo del servidor abre un modal con pasos de solución', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);
    programarMock.mockResolvedValue({
      exito: false,
      error: 'La partida ya tiene una programación equivalente',
      codigo: 'programacion_duplicada',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Programar operación' }));
    const panel = screen.getByTestId('panel-programar-partida');
    fireEvent.change(within(panel).getByLabelText('Partida'), {
      target: { value: PARTIDAS_POR_DEFECTO[0].partidaId },
    });
    fireEvent.change(within(panel).getByLabelText('Recurso'), {
      target: { value: DATOS.recursos[0].id },
    });
    fireEvent.change(within(panel).getByLabelText('Fecha programada'), {
      target: { value: '2026-09-16' },
    });
    fireEvent.change(within(panel).getByLabelText('Horas estimadas'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    const modal = await screen.findByTestId('dialogo-error-planeacion');
    expect(modal.textContent).toContain('Esta operación ya está programada');
    expect(modal.textContent).toContain('Elige otra operación pendiente');
    expect(screen.getByTestId('error-actualizar-datos')).toBeTruthy();
  });

  it('no ofrece máquinas de otro grupo en el selector (PLAN-1)', () => {
    const recursoCompatible = { ...DATOS.recursos[0] };
    const recursoOtroGrupo = {
      ...DATOS.recursos[0],
      id: '99999999-9999-4999-8999-999999999999',
      codigo: 'DBL-01',
      nombre: 'Dobladora',
    };
    const partida = PARTIDAS_POR_DEFECTO[0];
    const compatibilidad: CompatibilidadRecursosPlaneacion = {
      grupoPorRecurso: {
        [recursoCompatible.id]: { id: 'grupo-laser', nombre: 'Láser' },
        [recursoOtroGrupo.id]: { id: 'grupo-doblez', nombre: 'Doblez' },
      },
      gruposRequeridosPorPartida: { [partida.partidaId]: ['grupo-laser'] },
      gruposRequeridosPorOperacion: {},
      nombrePorGrupo: { 'grupo-laser': 'Láser', 'grupo-doblez': 'Doblez' },
    };
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: [recursoOtroGrupo, recursoCompatible],
        partidasProgramables: [partida],
        compatibilidad,
        onEnviar: async () => ({ exito: true as const }),
      }),
    );

    fireEvent.change(screen.getByLabelText('Partida'), {
      target: { value: partida.partidaId },
    });
    const selector = screen.getByLabelText('Recurso') as HTMLSelectElement;
    const opciones = within(selector).getAllByRole('option');
    expect(opciones).toHaveLength(2);
    expect(opciones.some((opcion) => opcion.textContent?.includes('Doblez'))).toBe(false);
  });

  it('reprograma a la máquina elegida desde el error sin dejar el botón sin efecto', async () => {
    const compatible = { ...DATOS.recursos[0] };
    const otroGrupo = {
      ...DATOS.recursos[0],
      id: '99999999-9999-4999-8999-999999999999',
      codigo: 'DBL-01',
      nombre: 'Dobladora',
    };
    const partida = PARTIDAS_POR_DEFECTO[0];
    const compatibilidad: CompatibilidadRecursosPlaneacion = {
      grupoPorRecurso: {
        [compatible.id]: { id: 'grupo-laser', nombre: 'Láser' },
        [otroGrupo.id]: { id: 'grupo-doblez', nombre: 'Doblez' },
      },
      gruposRequeridosPorPartida: { [partida.partidaId]: ['grupo-laser'] },
      gruposRequeridosPorOperacion: {},
      nombrePorGrupo: { 'grupo-laser': 'Láser', 'grupo-doblez': 'Doblez' },
    };
    const onEnviar = vi.fn()
      .mockResolvedValueOnce({
        exito: false as const,
        error: 'La máquina no pertenece al grupo de equipo de esta operación',
        codigo: 'recurso_incompatible',
      })
      .mockResolvedValue({ exito: true as const });
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: [compatible, otroGrupo],
        partidasProgramables: [partida],
        programacion: { ...DATOS.programaciones[0], partidaId: partida.partidaId },
        compatibilidad,
        onEnviar,
      }),
    );

    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });
    fireEvent.change(screen.getByLabelText('Motivo de la reprogramación'), {
      target: { value: 'Mover a otra máquina' },
    });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    fireEvent.click(await screen.findByTestId(`error-usar-recurso-${compatible.id}`));
    await waitFor(() => expect(onEnviar).toHaveBeenCalledTimes(2));
    expect(onEnviar).toHaveBeenLastCalledWith(expect.objectContaining({
      tipo: 'reprogramar',
      recursoId: compatible.id,
    }));
    expect((await screen.findByTestId('mensaje-exito-planeacion')).textContent).toContain(
      'Operación reprogramada',
    );
  });

  it('explica por qué una operación en piso no se reprograma y ofrece liberar preparación', async () => {
    const onEnviar = vi.fn().mockResolvedValue({
      exito: false as const,
      error: 'La operación ya está en preparación o en proceso',
      codigo: 'programacion_no_reprogramable',
    });
    const onLiberarPreparacion = vi.fn().mockResolvedValue({ exito: true as const });
    const onAbrirProduccion = vi.fn();
    render(
      createElement(PanelAsignacionPlaneacion, {
        recursos: DATOS.recursos,
        partidasProgramables: [PARTIDAS_POR_DEFECTO[0]],
        programacion: {
          ...DATOS.programaciones[0],
          partidaId: PARTIDAS_POR_DEFECTO[0].partidaId,
          estadoPlaneacion: 'en_preparacion',
        },
        onEnviar,
        onLiberarPreparacion,
        onAbrirProduccion,
      }),
    );

    fireEvent.change(screen.getByLabelText('Fecha programada'), { target: { value: '2026-09-16' } });
    fireEvent.change(screen.getByLabelText('Motivo de la reprogramación'), {
      target: { value: 'Mover operación atrasada' },
    });
    fireEvent.click(screen.getByTestId('guardar-asignacion-planeacion'));

    const modal = await screen.findByTestId('dialogo-error-planeacion');
    expect(modal.textContent).toContain('La operación ya está en piso');
    expect(screen.getByTestId('error-abrir-produccion')).toBeTruthy();
    fireEvent.click(screen.getByTestId('error-liberar-preparacion'));
    await waitFor(() => expect(onLiberarPreparacion).toHaveBeenCalledTimes(1));
  });

  it('no vuelve a ofrecer reactivación desde la tarjeta de Planeación (C9.4/P-19)', () => {
    const programacion = {
      ...DATOS.programaciones[0],
      ordenEstadoSii: 'PLANIFICADA' as const,
      ordenActualizadoEn: '2026-09-01T12:00:00.000Z',
    };
    render(
      createElement(AccionesTarjetaOrden, {
        programacion,
        onRefrescar: vi.fn(),
      }),
    );

    expect(screen.queryByTestId(`accion-reactivar-${programacion.ordenId}`)).toBeNull();
    expect(screen.queryByRole('button', { name: /reactivar/i })).toBeNull();
  });

  it('deja fecha y motivo vacíos y marcados al reprogramar', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    renderizarOperacion(cliente);
    fireEvent.click(screen.getByTestId(`programacion-${DATOS.programaciones[0].id}`));

    const fecha = await screen.findByLabelText('Fecha programada') as HTMLInputElement;
    expect(fecha.value).toBe('');
    expect(fecha.className).toContain('border-peligro/50');
    const motivo = screen.getByLabelText('Motivo de la reprogramación') as HTMLTextAreaElement;
    expect(motivo.value).toBe('');
    expect(motivo.className).toContain('border-peligro/50');
  });

  it('muestra la tarjeta asignada con el nombre del operador', () => {
    render(createElement(TarjetaCompromisoPlaneacion, {
      compromiso: {
        partidaId: 'partida-1',
        ordenId: 'orden-1',
        folio: 'O-1126_17',
        codigoPieza: 'IT01',
        fechaCompromiso: '2026-11-28',
        areaCodigo: 'taller',
        procesos: ['CORTE LASER'],
        horas: 0.25,
        estimadoMinutos: 15,
        asignadoA: 'alex',
      },
      onProgramar: vi.fn(),
    }));

    const tarjeta = screen.getByTestId('compromiso-planeacion-partida-1');
    expect(tarjeta.getAttribute('data-estado')).toBe('asignada');
    expect(tarjeta.textContent).toContain('Asignada a alex');
    expect(tarjeta.textContent).not.toContain('Programar');
  });
});
