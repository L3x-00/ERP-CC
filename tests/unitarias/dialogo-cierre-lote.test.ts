// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogoCierreLote } from '@/modulos/produccion/componentes/dialogo-cierre-lote';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';

const mocks = vi.hoisted(() => ({
  cerrarSesion: vi.fn(),
  registrarInspeccion: vi.fn(),
}));

vi.mock('@/modulos/produccion/acciones/cerrar-sesion-operador', () => ({
  cerrarSesionOperadorAccion: mocks.cerrarSesion,
}));
vi.mock('@/modulos/produccion/acciones/registrar-inspeccion', () => ({
  registrarInspeccionAccion: mocks.registrarInspeccion,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const HACE_UNA_HORA = new Date(Date.now() - 60 * 60_000).toISOString();

const LOTE: LoteTablero = {
  id: 'corrida-1',
  codigo: 'LAS07',
  estado: 'EN_PROCESO',
  ordenId: 'orden-1',
  folioOrden: 'O-1126_12',
  clienteNombre: 'Muebles Industriales Bravo',
  procesoNombre: 'CORTE LASER',
  areaCodigo: 'LASER',
  areaCodigos: ['LASER'],
  cantidadPlanificada: 12,
  creadoEn: '2026-11-27T00:00:00.000Z',
  limiteHoras: 2,
  sesion: {
    sesionId: 'sesion-1',
    partidaId: 'partida-1',
    programacionId: 'programacion-1',
    actualizadoEnEsperado: '2026-11-27T10:00:00.000Z',
    fechaInicio: HACE_UNA_HORA,
    estadoSesion: 'activa',
    horasNetas: 1,
    operadorNombre: 'Jorge Ramírez',
    motivoPausa: null,
    pendienteActualizacionAvance: false,
  },
  pausas: [
    {
      sesionId: 'sesion-0',
      fechaInicio: '2026-11-27T15:00:00.000Z',
      fechaFin: '2026-11-27T15:20:00.000Z',
      motivo: 'MATERIAL',
      nota: 'Faltó lámina',
      horasNetas: 0.33,
    },
  ],
  items: [
    {
      id: null,
      partidaId: 'partida-1',
      codigoItem: 'IT01',
      cantidad: 10,
      pendientePiezas: 10,
      hechoPiezas: 0,
      catalogoMaterialId: 'material-1',
      materialCodigo: 'LAM-CR-14',
      materialNombre: 'Acero calibre 14',
      requiereConsumo: true,
      primeraPiezaPendiente: false,
    },
    {
      id: null,
      partidaId: 'partida-2',
      codigoItem: 'IT02',
      cantidad: 2,
      pendientePiezas: 2,
      hechoPiezas: 0,
      catalogoMaterialId: 'material-1',
      materialCodigo: 'LAM-CR-14',
      materialNombre: 'Acero calibre 14',
      requiereConsumo: true,
      primeraPiezaPendiente: false,
    },
  ],
};

function renderizar(): { onCerrado: ReturnType<typeof vi.fn>; onCerrar: ReturnType<typeof vi.fn> } {
  const onCerrado = vi.fn();
  const onCerrar = vi.fn();
  render(createElement(DialogoCierreLote, { lote: LOTE, onCerrar, onCerrado }));
  return { onCerrado, onCerrar };
}

describe('DialogoCierreLote', () => {
  it('muestra un renglón por ítem y las pausas del lote', () => {
    renderizar();
    expect(screen.getByTestId('cierre-item-partida-1')).toBeTruthy();
    expect(screen.getByTestId('cierre-item-partida-2')).toBeTruthy();
    expect(screen.getByText('Pausas del lote')).toBeTruthy();
    expect(screen.getByText('MATERIAL')).toBeTruthy();
    expect(screen.getByText(/Faltó lámina/)).toBeTruthy();
  });

  it('exige los minutos de cada ítem antes de llamar al cierre', async () => {
    const { onCerrado } = renderizar();
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Indica los minutos de IT01'),
    );
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
    expect(onCerrado).not.toHaveBeenCalled();
  });

  it('reparte el tiempo, captura el consumo por ítem y cierra el lote', async () => {
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const { onCerrado, onCerrar } = renderizar();

    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    expect((screen.getByTestId('cierre-minutos-IT01') as HTMLInputElement).value).toBe('30');
    expect((screen.getByTestId('cierre-minutos-IT02') as HTMLInputElement).value).toBe('30');

    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('cierre-piezas-IT02'), { target: { value: '2' } });
    for (const codigo of ['IT01', 'IT02']) {
      fireEvent.change(screen.getByTestId(`cierre-usado-${codigo}`), { target: { value: '2' } });
      fireEvent.change(screen.getByTestId(`cierre-merma-${codigo}`), { target: { value: '0' } });
      fireEvent.change(screen.getByTestId(`cierre-motivo-${codigo}`), { target: { value: 'Corte del lote' } });
    }

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload).toMatchObject({
      sesionId: 'sesion-1',
      estadoDestino: 'finalizada',
      piezasProducidas: 3,
    });
    expect(payload.itemsIntegrados).toHaveLength(2);
    expect(payload.itemsIntegrados[0]).toMatchObject({
      partidaId: 'partida-1',
      piezas: 3,
      minutos: 30,
      consumo: { materialId: 'material-1', cantidadUsada: 2, cantidadScrap: 0, motivo: 'Corte del lote' },
    });
    await waitFor(() => expect(onCerrado).toHaveBeenCalled());
    expect(onCerrar).toHaveBeenCalled();
  });

  it('no exige consumo al ítem que no produjo piezas', async () => {
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.itemsIntegrados.every((item: { piezas: number }) => item.piezas === 0)).toBe(true);
    expect(payload.itemsIntegrados.every((item: { consumo?: unknown }) => item.consumo === undefined)).toBe(true);
  });

  it('muestra el error del servidor cuando el cierre falla', async () => {
    mocks.cerrarSesion.mockResolvedValue({
      exito: false,
      codigo: 'consumo_material_requerido',
      error: 'consumo_material_requerido',
    });
    renderizar();

    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '3' } });
    for (const codigo of ['IT01', 'IT02']) {
      fireEvent.change(screen.getByTestId(`cierre-usado-${codigo}`), { target: { value: '2' } });
      fireEvent.change(screen.getByTestId(`cierre-motivo-${codigo}`), { target: { value: 'Corte' } });
    }

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Falta capturar el consumo'),
    );
  });
});
