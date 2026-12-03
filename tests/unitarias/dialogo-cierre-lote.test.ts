// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fechaLocalNegocio } from '@/compartido/utilidades/fecha-negocio';
import { DialogoCierreLote } from '@/modulos/produccion/componentes/dialogo-cierre-lote';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  ahoraHoraInputNegocio,
  resolverHoraFinSesion,
} from '@/modulos/produccion/utilidades/horas-extra';

const mocks = vi.hoisted(() => ({
  cerrarSesion: vi.fn(),
  cerrarSupervisor: vi.fn(),
  registrarInspeccion: vi.fn(),
}));

vi.mock('@/modulos/produccion/acciones/cerrar-sesion-operador', () => ({
  cerrarSesionOperadorAccion: mocks.cerrarSesion,
}));
vi.mock('@/modulos/produccion/acciones/cerrar-sesion-supervisor', () => ({
  cerrarSesionSupervisorAccion: mocks.cerrarSupervisor,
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
    operadorId: 'operador-1',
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

function renderizar(lote: LoteTablero = LOTE, modo?: 'operador' | 'supervisor'): {
  onCerrado: ReturnType<typeof vi.fn>;
  onCerrar: ReturnType<typeof vi.fn>;
} {
  const onCerrado = vi.fn();
  const onCerrar = vi.fn();
  render(createElement(DialogoCierreLote, { lote, onCerrar, onCerrado, ...(modo ? { modo } : {}) }));
  return { onCerrado, onCerrar };
}

/** Fija el inicio de la sesión relativo al reloj (real o simulado) del test. */
function loteConInicio(fechaInicio: Date, extra: Partial<LoteTablero> = {}): LoteTablero {
  return {
    ...LOTE,
    ...extra,
    sesion: {
      ...LOTE.sesion!,
      fechaInicio: fechaInicio.toISOString(),
      ...(extra.sesion ?? {}),
    },
  };
}

function horasDeEntrada(): string[] {
  return [
    (screen.getByTestId('cierre-fin-IT01') as HTMLInputElement).value,
    (screen.getByTestId('cierre-fin-IT02') as HTMLInputElement).value,
  ];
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

  it('muestra el motivo del consumo después de los ítems y antes de las pausas', () => {
    renderizar();
    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '1' } });

    const motivo = screen.getByText('Motivo del consumo de material del lote');
    const pausas = screen.getByText('Pausas del lote');
    const item = screen.getByTestId('cierre-item-partida-1');

    expect(item.compareDocumentPosition(motivo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(motivo.compareDocumentPosition(pausas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('prellena una hora real por ítem sin proponer horas futuras', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    const inicio = new Date(Date.now() - 30 * 60_000);
    renderizar(loteConInicio(inicio, {
      items: LOTE.items.map((item) => ({ ...item, horasEstimadas: 3 })),
    }));
    fireEvent.click(screen.getByTestId('ajustar-hora-item'));

    const [primera, segunda] = horasDeEntrada();
    expect(primera).toBeTruthy();
    expect(segunda).toBeTruthy();
    const primeraResuelta = resolverHoraFinSesion(primera!, inicio.toISOString(), new Date());
    const segundaResuelta = resolverHoraFinSesion(segunda!, inicio.toISOString(), new Date());
    expect(primeraResuelta).not.toBeNull();
    expect(segundaResuelta).not.toBeNull();
    expect(primeraResuelta!.instante.getTime()).toBeLessThan(segundaResuelta!.instante.getTime());
    expect(segundaResuelta!.instante.getTime()).toBeLessThanOrEqual(Date.now() + 120_000);
  });

  it('oculta la hora real bajo el umbral y la abre con «Corregir hora real»', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));

    expect(screen.queryByTestId('hora-fin-lote')).toBeNull();
    fireEvent.click(screen.getByTestId('corregir-hora-lote'));
    expect(screen.getByTestId('hora-fin-lote')).toBeTruthy();
  });

  it('muestra las correcciones de hora con color y en la misma fila', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));

    const corregir = screen.getByTestId('corregir-hora-lote');
    const ajustar = screen.getByTestId('ajustar-hora-item');
    expect(corregir.parentElement).toBe(ajustar.parentElement);
    expect(corregir.className).toContain('bg-secundario');
    expect(ajustar.className).toContain('bg-acento-hover');
  });

  it('muestra la hora real sobre el umbral y registra el olvido de cierre', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const inicio = new Date(Date.now() - 5 * 60 * 60_000);
    renderizar(loteConInicio(inicio, { limiteHoras: 2 }));

    const campo = screen.getByTestId('hora-fin-lote') as HTMLInputElement;
    expect(campo.value).toBe(ahoraHoraInputNegocio(new Date(inicio.getTime() + 2 * 3_600_000)));
    expect(screen.queryByTestId('motivo-exceso-lote')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T${campo.value}`);
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    const minutos = payload.itemsIntegrados.map((item: { minutos: number }) => item.minutos);
    expect(minutos.reduce((suma: number, valor: number) => suma + valor, 0)).toBe(120);
  });

  it('«Usar ahora» reparte los ítems hasta el reloj vivo del taller', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 2 * 60 * 60_000), { limiteHoras: 0.5 }));

    // El campo aparece sobre el umbral; el respaldo lo lleva a la hora actual.
    expect(screen.getByTestId('hora-fin-lote')).toBeTruthy();
    fireEvent.click(screen.getByTestId('usar-hora-ahora-lote'));

    expect((screen.getByTestId('hora-fin-lote') as HTMLInputElement).value).toBe('10:38');
  });

  it('pide la hora real cuando quedó vacía y no llama al cierre', async () => {
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000), {
      items: LOTE.items.map((item) => ({ ...item, horasEstimadas: 0 })),
    }));
    fireEvent.click(screen.getByTestId('ajustar-hora-item'));
    // Se vacía a mano para comprobar que la hora de cada ítem es obligatoria.
    fireEvent.change(screen.getByTestId('cierre-fin-IT01'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Indica la hora real de término de IT01'),
    );
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('usa la hora real por ítem para calcular minutos y un solo motivo de consumo', async () => {
    // 10:38 en Tijuana: la sesión de 60 min no cruza la comida.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const inicio = new Date(Date.now() - 60 * 60_000);
    const { onCerrado, onCerrar } = renderizar(loteConInicio(inicio));
    fireEvent.click(screen.getByTestId('ajustar-hora-item'));

    const finPrimero = ahoraHoraInputNegocio(new Date(inicio.getTime() + 30 * 60_000));
    const finSegundo = ahoraHoraInputNegocio(new Date(inicio.getTime() + 60 * 60_000));
    fireEvent.change(screen.getByTestId('cierre-fin-IT01'), { target: { value: finPrimero } });
    fireEvent.change(screen.getByTestId('cierre-fin-IT02'), { target: { value: finSegundo } });
    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('cierre-piezas-IT02'), { target: { value: '2' } });
    for (const codigo of ['IT01', 'IT02']) {
      fireEvent.change(screen.getByTestId(`cierre-usado-${codigo}`), { target: { value: '2' } });
      fireEvent.change(screen.getByTestId(`cierre-merma-${codigo}`), { target: { value: '0' } });
    }
    fireEvent.change(screen.getByTestId('cierre-motivo-lote'), {
      target: { value: 'Corte del lote' },
    });

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload).toMatchObject({
      sesionId: 'sesion-1',
      estadoDestino: 'finalizada',
      piezasProducidas: 3,
    });
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T${finSegundo}`);
    expect(payload.itemsIntegrados).toHaveLength(2);
    expect(payload.itemsIntegrados[0]).toMatchObject({
      partidaId: 'partida-1',
      piezas: 3,
      minutos: 30,
      consumo: { materialId: 'material-1', cantidadUsada: 2, cantidadScrap: 0, motivo: 'Corte del lote' },
    });
    expect(payload.itemsIntegrados[1].consumo.motivo).toBe('Corte del lote');
    await waitFor(() => expect(onCerrado).toHaveBeenCalled());
    expect(onCerrar).toHaveBeenCalled();
  });

  it('rechaza una hora de fin fuera del rango de la sesión', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));
    fireEvent.click(screen.getByTestId('ajustar-hora-item'));

    const horaFutura = ahoraHoraInputNegocio(new Date(Date.now() + 2 * 60 * 60_000));
    fireEvent.change(screen.getByTestId('cierre-fin-IT02'), {
      target: { value: horaFutura },
    });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByRole('alert').textContent).toContain('debe estar entre el inicio');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('rechaza horas repetidas entre ítems', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    const inicio = new Date(Date.now() - 60 * 60_000);
    renderizar(loteConInicio(inicio));
    fireEvent.click(screen.getByTestId('ajustar-hora-item'));

    const mismaHora = ahoraHoraInputNegocio(new Date(inicio.getTime() + 30 * 60_000));
    fireEvent.change(screen.getByTestId('cierre-fin-IT01'), { target: { value: mismaHora } });
    fireEvent.change(screen.getByTestId('cierre-fin-IT02'), { target: { value: mismaHora } });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByRole('alert').textContent).toContain('debe ser posterior');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('cierra un lote pausado por jornada en un clic con el motivo preseleccionado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Corte a las 15:00 de Tijuana (22:00Z). El reloj del test es 9 h después.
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
    expect(screen.getByTestId('corte-jornada-cierre-lote').textContent).toContain('14:00');
    expect(screen.getByTestId('motivo-exceso-inline')).toBeTruthy();
    expect((screen.getByTestId('hora-fin-lote') as HTMLInputElement).value).toBe('09:00');

    fireEvent.click(screen.getByTestId('ajustar-hora-item'));
    expect(horasDeEntrada()[1]).toBe('09:00');

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.estadoDestino).toBe('finalizada');
    expect(payload.horaFin).toBe('2026-11-21T09:00');
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    expect(payload.detalleExceso).toContain('IT01');
    const minutos = payload.itemsIntegrados.map((item: { minutos: number }) => item.minutos);
    expect(minutos.reduce((suma: number, valor: number) => suma + valor, 0)).toBe(120);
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

    fireEvent.change(screen.getByTestId('hora-fin-lote'), { target: { value: '15:00' } });
    fireEvent.change(screen.getByTestId('motivo-exceso-opcion'), { target: { value: 'OTRO' } });
    fireEvent.change(screen.getByTestId('motivo-exceso-detalle'), { target: { value: 'corto' } });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByRole('alert').textContent).toContain('al menos 10');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('no exige consumo al ítem que no produjo piezas', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));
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

    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '3' } });
    for (const codigo of ['IT01', 'IT02']) {
      fireEvent.change(screen.getByTestId(`cierre-usado-${codigo}`), { target: { value: '2' } });
    }
    fireEvent.change(screen.getByTestId('cierre-motivo-lote'), { target: { value: 'Corte' } });

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Falta capturar el consumo'),
    );
  });

  it('en modo supervisor usa el cierre administrativo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSupervisor.mockResolvedValue({ exito: true });
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)), 'supervisor');

    expect(screen.getAllByText('Cierre administrativo').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSupervisor).toHaveBeenCalledTimes(1));
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });
});
