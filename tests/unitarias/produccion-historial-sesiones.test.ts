// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { archivosMock, urlMock, abrirVentanaMock, tiemposMock } = vi.hoisted(() => ({
  archivosMock: vi.fn(),
  urlMock: vi.fn(),
  abrirVentanaMock: vi.fn(),
  tiemposMock: vi.fn(),
}));

vi.mock('@/modulos/produccion/acciones/archivos-sesion', () => ({
  obtenerArchivosSesionOrdenAccion: (...argumentos: unknown[]) => archivosMock(...argumentos),
  obtenerUrlArchivoSesionAccion: (...argumentos: unknown[]) => urlMock(...argumentos),
}));
vi.mock('@/modulos/produccion/acciones/corrida-integrada', () => ({
  obtenerTiemposIntegradosAccion: (...argumentos: unknown[]) => tiemposMock(...argumentos),
}));
vi.mock('@/modulos/produccion/subir-archivo-sesion-cliente', () => ({
  subirArchivoSesionDesdeNavegador: vi.fn(),
}));

import { HistorialSesionesProduccion } from '@/modulos/produccion/componentes/historial-sesiones-produccion';
import type { OrdenTableroProduccion } from '@/modulos/produccion/servicios/indice';

const ORDEN_ID = '11111111-1111-4111-8111-111111111111';
const SESION_ID = '22222222-2222-4222-8222-222222222222';
const ARCHIVO_ID = '33333333-3333-4333-8333-333333333333';

const ORDEN = {
  id: ORDEN_ID,
  sesiones: [{
    id: SESION_ID,
    operadorId: 'operador-1',
    estadoSesion: 'finalizada',
    fechaInicio: '2026-10-24T09:00:00.000Z',
    fechaFin: '2026-10-24T15:00:00.000Z',
    horasNetas: 6,
    piezasProducidas: 60,
    motivoPausa: null,
    notas: 'Lote terminado conforme a especificación.',
  }],
} as unknown as OrdenTableroProduccion;

function renderizar(soloLectura: boolean) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(HistorialSesionesProduccion, {
        orden: ORDEN,
        responsables: { 'operador-1': 'Jorge Ramírez Ortega' },
        soloLectura,
      }),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  archivosMock.mockResolvedValue({
    exito: true,
    datos: [{
      id: ARCHIVO_ID,
      sesionId: SESION_ID,
      clase: 'sesion',
      nombre: 'evidencia.jpg',
      mime: 'image/jpeg',
      tamano: 1024,
      creadoEn: '2026-10-24T15:00:00.000Z',
    }],
  });
  urlMock.mockResolvedValue({ exito: true, datos: { url: 'https://firmada/evidencia' } });
  tiemposMock.mockResolvedValue({ exito: true, datos: [] });
  vi.stubGlobal('open', abrirVentanaMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('historial de sesiones de una orden concluida', () => {
  it('en solo lectura muestra los archivos y oculta el formulario de carga', async () => {
    renderizar(true);

    fireEvent.click(screen.getByTestId(`sesion-resumen-${SESION_ID}`));
    await waitFor(() => expect(screen.getByText('evidencia.jpg')).toBeTruthy());
    expect(screen.getByTestId('sesion-solo-lectura')).toBeTruthy();
    expect(screen.queryByLabelText(/Archivo para sesión/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Subir archivo' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir en lectura' }));
    await waitFor(() => {
      expect(urlMock).toHaveBeenCalledWith({ ordenId: ORDEN_ID, archivoId: ARCHIVO_ID });
      expect(abrirVentanaMock).toHaveBeenCalledWith(
        'https://firmada/evidencia',
        '_blank',
        'noopener,noreferrer',
      );
    });

    const clickDescarga = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar evidencia.jpg' }));
    await waitFor(() => expect(urlMock).toHaveBeenCalledWith({
      ordenId: ORDEN_ID,
      archivoId: ARCHIVO_ID,
      descargar: true,
    }));
    expect(clickDescarga).toHaveBeenCalled();
    clickDescarga.mockRestore();
  });

  it('en operación conserva el formulario para adjuntar a la sesión', async () => {
    renderizar(false);

    fireEvent.click(screen.getByTestId(`sesion-resumen-${SESION_ID}`));
    await waitFor(() => expect(screen.getByText('evidencia.jpg')).toBeTruthy());
    expect(screen.getByLabelText(/Archivo para sesión/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Subir archivo' })).toBeTruthy();
    expect(screen.queryByTestId('sesion-solo-lectura')).toBeNull();
  });

  it('suma las piezas de todos los ítems de una sesión integrada', async () => {
    tiemposMock.mockResolvedValue({
      exito: true,
      datos: [
        {
          sesionId: SESION_ID,
          fechaInicio: '2026-10-24T09:00:00.000Z',
          operadorNombre: 'Jorge Ramírez Ortega',
          partidaId: 'partida-1',
          codigoPieza: 'IT01',
          piezas: 100,
          minutos: 5,
        },
        {
          sesionId: SESION_ID,
          fechaInicio: '2026-10-24T09:00:00.000Z',
          operadorNombre: 'Jorge Ramírez Ortega',
          partidaId: 'partida-2',
          codigoPieza: 'IT02',
          piezas: 80,
          minutos: 478,
        },
      ],
    });

    renderizar(true);

    const fila = screen.getByTestId(`sesion-resumen-${SESION_ID}`);
    await waitFor(() => expect(within(fila).getByText('180')).toBeTruthy());
    expect(within(fila).getByText('2 ítems')).toBeTruthy();
  });

  it('conserva el dato de la sesión cuando no hay desglose por ítem', async () => {
    renderizar(true);

    const fila = screen.getByTestId(`sesion-resumen-${SESION_ID}`);
    await waitFor(() => expect(within(fila).getByText('60')).toBeTruthy());
    expect(within(fila).queryByText(/ítems/)).toBeNull();
  });

  it('detalla las piezas por ítem al abrir la sesión', async () => {
    tiemposMock.mockResolvedValue({
      exito: true,
      datos: [
        {
          sesionId: SESION_ID,
          fechaInicio: '2026-10-24T09:00:00.000Z',
          operadorNombre: 'Jorge Ramírez Ortega',
          partidaId: 'partida-1',
          codigoPieza: 'IT01',
          piezas: 100,
          minutos: 5,
        },
        {
          sesionId: SESION_ID,
          fechaInicio: '2026-10-24T09:00:00.000Z',
          operadorNombre: 'Jorge Ramírez Ortega',
          partidaId: 'partida-2',
          codigoPieza: 'IT02',
          piezas: 80,
          minutos: 478,
        },
      ],
    });

    renderizar(true);

    fireEvent.click(screen.getByTestId(`sesion-resumen-${SESION_ID}`));
    const detalle = await screen.findByTestId('detalle-piezas-sesion');
    expect(within(detalle).getByText('IT01')).toBeTruthy();
    expect(within(detalle).getByText('100')).toBeTruthy();
    expect(within(detalle).getByText('IT02')).toBeTruthy();
    expect(within(detalle).getByText('80')).toBeTruthy();
  });
});
