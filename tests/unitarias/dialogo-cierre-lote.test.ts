// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fechaLocalNegocio } from '@/compartido/utilidades/fecha-negocio';
import { DialogoCierreLote } from '@/modulos/produccion/componentes/dialogo-cierre-lote';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import { ahoraHoraInputNegocio } from '@/modulos/produccion/utilidades/horas-extra';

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
  vi.useRealTimers();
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

function renderizar(lote: LoteTablero = LOTE): {
  onCerrado: ReturnType<typeof vi.fn>;
  onCerrar: ReturnType<typeof vi.fn>;
} {
  const onCerrado = vi.fn();
  const onCerrar = vi.fn();
  render(createElement(DialogoCierreLote, { lote, onCerrar, onCerrado }));
  return { onCerrado, onCerrar };
}

/** Fija el inicio de la sesión relativo al reloj (real o simulado) del test. */
function loteConInicio(fechaInicio: Date): LoteTablero {
  return {
    ...LOTE,
    sesion: { ...LOTE.sesion!, fechaInicio: fechaInicio.toISOString() },
  };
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
    // 10:38 en Tijuana: la sesión de 60 min no cruza la comida y el reparto es 30/30.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const { onCerrado, onCerrar } = renderizar(
      loteConInicio(new Date(Date.now() - 60 * 60_000)),
    );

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
    expect(payload.horaFin).toBeUndefined();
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

  it('no llama al cierre si la hora de fin está adelantada respecto al taller', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));

    const horaFutura = ahoraHoraInputNegocio(new Date(Date.now() + 2 * 60 * 60_000));
    fireEvent.change(screen.getByTestId('hora-fin-cierre-lote'), {
      target: { value: horaFutura },
    });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByRole('alert').textContent).toContain('deja el campo vacío');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('envía la hora de fin declarada con la fecha de negocio de la sesión', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    const inicio = new Date(Date.now() - 60 * 60_000);
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar(loteConInicio(inicio));

    const horaFin = ahoraHoraInputNegocio(new Date(Date.now() - 30 * 60_000));
    fireEvent.change(screen.getByTestId('hora-fin-cierre-lote'), {
      target: { value: horaFin },
    });
    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    expect((screen.getByTestId('cierre-minutos-IT01') as HTMLInputElement).value).toBe('15');
    expect((screen.getByTestId('cierre-minutos-IT02') as HTMLInputElement).value).toBe('15');

    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('cierre-usado-IT01'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('cierre-motivo-IT01'), { target: { value: 'Corte' } });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T${horaFin}`);
    expect(payload.itemsIntegrados.reduce(
      (suma: number, item: { minutos: number }) => suma + item.minutos,
      0,
    )).toBe(30);
  });

  it('cierra un lote pausado por jornada con el corte registrado y pide el motivo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // El corte fue a las 14:00 de Tijuana (6 h netas = 360 min). El reloj del
    // test es 9 h después: si el formulario usara "ahora" los minutos no cabrían.
    vi.setSystemTime(new Date('2026-11-22T06:00:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const pausado: LoteTablero = {
      ...LOTE,
      estado: 'PAUSADA',
      sesion: {
        ...LOTE.sesion!,
        fechaInicio: '2026-11-21T15:00:00.000Z',
        fechaFin: '2026-11-21T22:00:00.000Z',
        estadoSesion: 'pausada',
        motivoPausa: 'FIN_JORNADA',
        pendienteActualizacionAvance: true,
      },
    };
    renderizar(pausado);

    expect(screen.getByTestId('corte-jornada-cierre-lote').textContent).toContain('Pausada por jornada');
    expect(screen.queryByTestId('hora-fin-cierre-lote')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    expect((screen.getByTestId('cierre-minutos-IT01') as HTMLInputElement).value).toBe('180');
    expect((screen.getByTestId('cierre-minutos-IT02') as HTMLInputElement).value).toBe('180');

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
    expect(screen.getByTestId('motivo-exceso-lote')).toBeTruthy();

    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.estadoDestino).toBe('finalizada');
    expect(payload.horaFin).toBeUndefined();
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    expect(payload.detalleExceso).toContain('Pausa automática por jornada');
    expect(payload.itemsIntegrados.map((item: { minutos: number }) => item.minutos)).toEqual([180, 180]);
  });

  it('exige el detalle al elegir «Otro motivo» en la pausa por jornada', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-22T06:00:00.000Z'));
    renderizar({
      ...LOTE,
      estado: 'PAUSADA',
      sesion: {
        ...LOTE.sesion!,
        fechaInicio: '2026-11-21T15:00:00.000Z',
        fechaFin: '2026-11-21T22:00:00.000Z',
        estadoSesion: 'pausada',
        motivoPausa: 'FIN_JORNADA',
        pendienteActualizacionAvance: true,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    fireEvent.change(screen.getByTestId('motivo-exceso-opcion'), { target: { value: 'OTRO' } });
    fireEvent.change(screen.getByTestId('motivo-exceso-detalle'), { target: { value: 'corto' } });
    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    expect(screen.getByRole('alert').textContent).toContain('al menos 10');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('no exige consumo al ítem que no produjo piezas', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));
    fireEvent.click(screen.getByRole('button', { name: /Repartir el tiempo/ }));
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.itemsIntegrados.every((item: { piezas: number }) => item.piezas === 0)).toBe(true);
    expect(payload.itemsIntegrados.every((item: { consumo?: unknown }) => item.consumo === undefined)).toBe(true);
  });

  it('muestra el error del servidor cuando el cierre falla', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({
      exito: false,
      codigo: 'consumo_material_requerido',
      error: 'consumo_material_requerido',
    });
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));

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
