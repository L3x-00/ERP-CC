// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fechaLocalNegocio } from '@/compartido/utilidades/fecha-negocio';
import {
  DialogoCierreLote,
  repartirMinutosLote,
} from '@/modulos/produccion/componentes/dialogo-cierre-lote';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  ahoraHoraInputNegocio,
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

function renderizar(
  lote: LoteTablero = LOTE,
  modo?: 'operador' | 'supervisor',
  zonaOperador: string = 'America/Tijuana',
): {
  onCerrado: ReturnType<typeof vi.fn>;
  onCerrar: ReturnType<typeof vi.fn>;
} {
  const onCerrado = vi.fn();
  const onCerrar = vi.fn();
  render(createElement(DialogoCierreLote, {
    lote,
    onCerrar,
    onCerrado,
    zonaOperador,
    ...(modo ? { modo } : {}),
  }));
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

/** Lote real del 3 dic 23:10 (Tijuana) que la jornada pausó el 4 dic 04:40. */
function lotePausadoPorJornada(): LoteTablero {
  return {
    ...LOTE,
    estado: 'PAUSADA',
    limiteHoras: 0.25,
    sesion: {
      ...LOTE.sesion!,
      fechaInicio: '2026-12-04T07:10:32.000Z',
      fechaFin: '2026-12-04T12:40:14.000Z',
      estadoSesion: 'pausada',
      motivoPausa: 'FIN_JORNADA',
      pendienteActualizacionAvance: true,
      horasNetas: 5.5,
    },
  };
}

describe('DialogoCierreLote', () => {
  it('reparte por piezas pendientes cuando falta el estimado', () => {
    const items = LOTE.items.map((item, indice) => ({
      ...item,
      horasEstimadas: null,
      pendientePiezas: indice === 0 ? 160 : 140,
    }));

    expect(repartirMinutosLote(items, 171)).toEqual({
      'partida-1': 91,
      'partida-2': 80,
    });
  });

  it('garantiza al menos un minuto a cada ítem', () => {
    expect(repartirMinutosLote(LOTE.items, 2)).toEqual({
      'partida-1': 1,
      'partida-2': 1,
    });
    expect(repartirMinutosLote(LOTE.items, 1)).toBeNull();
  });

  it('reparte en partes iguales cuando no hay estimado ni piezas', () => {
    const items = LOTE.items.map((item) => ({
      ...item,
      horasEstimadas: null,
      pendientePiezas: 0,
      cantidad: 0,
    }));

    expect(repartirMinutosLote(items, 121)).toEqual({
      'partida-1': 61,
      'partida-2': 60,
    });
  });

  it('muestra un renglón por ítem y las pausas del lote', () => {
    renderizar();
    expect(screen.getByTestId('cierre-item-partida-1')).toBeTruthy();
    expect(screen.getByTestId('cierre-item-partida-2')).toBeTruthy();
    expect(screen.getByText('Pausas del lote')).toBeTruthy();
    expect(screen.getByText('MATERIAL')).toBeTruthy();
    expect(screen.getByText(/Faltó lámina/)).toBeTruthy();
  });

  it('oculta las pausas cuando el lote no tiene ninguna', () => {
    renderizar({ ...LOTE, pausas: [] });
    expect(screen.queryByText('Pausas del lote')).toBeNull();
    expect(screen.queryByText('Este lote no tiene pausas registradas.')).toBeNull();
  });

  it('muestra un solo dato de tiempo en curso', () => {
    renderizar();
    expect(screen.getByTestId('contador-cierre-lote')).toBeTruthy();
    expect(screen.queryByText(/Tiempo acumulado/)).toBeNull();
    expect(screen.queryByText(/Transcurrido/)).toBeNull();
  });

  it('captura piezas, material y merma sin flechas ni rueda', () => {
    renderizar();
    const piezas = screen.getByTestId('cierre-piezas-IT01');
    const usado = screen.getByTestId('cierre-usado-IT01');
    const merma = screen.getByTestId('cierre-merma-IT01');

    expect(piezas.getAttribute('type')).toBe('text');
    expect(piezas.getAttribute('inputMode')).toBe('numeric');
    expect(usado.getAttribute('type')).toBe('text');
    expect(usado.getAttribute('inputMode')).toBe('decimal');
    expect(merma.getAttribute('type')).toBe('text');
    expect(merma.getAttribute('inputMode')).toBe('decimal');

    fireEvent.change(usado, { target: { value: '1,5 kg' } });
    expect((usado as HTMLInputElement).value).toBe('1.5');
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

  it('no pide hora de fin en el formulario normal, solo campos por ítem', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 60 * 60_000)));

    expect(screen.queryByTestId('hora-fin-lote')).toBeNull();
    expect(screen.queryByTestId('fecha-fin-lote')).toBeNull();
    expect(screen.queryByTestId('cierre-fin-IT01')).toBeNull();
    expect(screen.queryByTestId('cierre-fin-IT02')).toBeNull();
    expect(screen.queryByTestId('ajustar-hora-item')).toBeNull();
    expect(screen.queryByTestId('corregir-hora-lote')).toBeNull();
    expect(screen.queryByTestId('usar-hora-ahora-lote')).toBeNull();
  });

  it('cierra a la hora actual sin pedir hora ni motivo cuando sigue dentro del estimado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const inicio = new Date(Date.now() - 30 * 60_000);
    renderizar(loteConInicio(inicio, {
      items: LOTE.items.map((item) => ({ ...item, horasEstimadas: 3 })),
      limiteHoras: 6,
    }));

    expect(screen.queryByTestId('hora-fin-lote')).toBeNull();
    expect(screen.queryByTestId('motivo-exceso-lote')).toBeNull();

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T10:38`);
    expect(payload.motivoExceso).toBeUndefined();
  });

  it('abre el panel de motivo con la hora actual cuando ya se superó el estimado', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    const inicio = new Date(Date.now() - 5 * 60 * 60_000);
    renderizar(loteConInicio(inicio, { limiteHoras: 2 }));

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByTestId('motivo-exceso-lote')).toBeTruthy();
    expect((screen.getByTestId('hora-fin-lote') as HTMLInputElement).value).toBe('10:38');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('pide hora real y motivo aunque el exceso sea menor a una hora', () => {
    // 70 min con estimado de 60 min: 10 min de exceso, dentro del margen de 1 h
    // que gobierna el campo de hora, pero el cierre no debe cerrarse a ciegas.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 70 * 60_000), { limiteHoras: 1 }));

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    expect(screen.getByTestId('motivo-exceso-lote')).toBeTruthy();
    expect((screen.getByTestId('hora-fin-lote') as HTMLInputElement).value).toBe('10:38');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('no cierra sin motivo ni hora real cuando el tiempo supera el estimado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const inicio = new Date(Date.now() - 5 * 60 * 60_000);
    renderizar(loteConInicio(inicio, { limiteHoras: 2 }));

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    expect(screen.getByTestId('motivo-exceso-lote')).toBeTruthy();
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T10:38`);
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    const minutos = payload.itemsIntegrados.map((item: { minutos: number }) => item.minutos);
    expect(minutos.reduce((suma: number, valor: number) => suma + valor, 0)).toBe(300);
  });

  it('pide la hora real cuando quedó vacía en el panel de motivo y no llama al cierre', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 2 * 60 * 60_000), { limiteHoras: 0.25 }));
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    fireEvent.change(screen.getByTestId('hora-fin-lote'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Indica la hora real de fin del lote'),
    );
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('reparte 2 h entre ítems con estimados 0.45 h y 0.75 h', async () => {
    // 10:38 en Tijuana: la sesión de 2 h no cruza la comida.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    const inicio = new Date(Date.now() - 2 * 60 * 60_000);
    const { onCerrado, onCerrar } = renderizar(loteConInicio(inicio, {
      items: LOTE.items.map((item, indice) => ({
        ...item,
        horasEstimadas: indice === 0 ? 0.45 : 0.75,
      })),
      limiteHoras: 2.5,
    }));

    const finAhora = ahoraHoraInputNegocio(new Date());
    fireEvent.change(screen.getByTestId('cierre-piezas-IT01'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('cierre-piezas-IT02'), { target: { value: '2' } });
    for (const codigo of ['IT01', 'IT02']) {
      fireEvent.change(screen.getByTestId(`cierre-usado-${codigo}`), { target: { value: '2' } });
      fireEvent.change(screen.getByTestId(`cierre-merma-${codigo}`), { target: { value: '0' } });
    }
    fireEvent.change(screen.getByTestId('cierre-motivo-lote'), {
      target: { value: 'Corte del lote' },
    });

    expect(screen.getByTestId('cierre-tiempo-IT01').textContent).toContain('45 min');
    expect(screen.getByTestId('cierre-tiempo-IT02').textContent).toContain('1 h 15 min');

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload).toMatchObject({
      sesionId: 'sesion-1',
      estadoDestino: 'finalizada',
      piezasProducidas: 3,
    });
    expect(payload.horaFin).toBe(`${fechaLocalNegocio(inicio)}T${finAhora}`);
    expect(payload.itemsIntegrados).toHaveLength(2);
    expect(payload.itemsIntegrados[0]).toMatchObject({
      partidaId: 'partida-1',
      piezas: 3,
      minutos: 45,
      consumo: { materialId: 'material-1', cantidadUsada: 2, cantidadScrap: 0, motivo: 'Corte del lote' },
    });
    expect(payload.itemsIntegrados[1]).toMatchObject({
      partidaId: 'partida-2',
      piezas: 2,
      minutos: 75,
    });
    await waitFor(() => expect(onCerrado).toHaveBeenCalled());
    expect(onCerrar).toHaveBeenCalled();
  });

  it('rechaza una hora de fin fuera del rango de la sesión', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-21T18:38:00.000Z'));
    renderizar(loteConInicio(new Date(Date.now() - 2 * 60 * 60_000), { limiteHoras: 0.25 }));

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    const horaFutura = ahoraHoraInputNegocio(new Date(Date.now() + 2 * 60 * 60_000));
    fireEvent.change(screen.getByTestId('hora-fin-lote'), {
      target: { value: horaFutura },
    });
    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    const aviso = screen.getByTestId('error-hora-zona');
    expect(aviso.textContent).toContain('todavía no ocurre');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });

  it('cierra un lote pausado por jornada en un clic con el motivo preseleccionado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Corte a las 14:00 de Tijuana (22:00Z). El reloj del test es horas después.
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
    expect((screen.getByTestId('hora-fin-lote') as HTMLInputElement).value).toBe('14:00');

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.estadoDestino).toBe('finalizada');
    expect(payload.horaFin).toBe('2026-11-21T14:00');
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    expect(payload.detalleExceso).toContain('Hora real de fin del lote');
    const minutos = payload.itemsIntegrados.map((item: { minutos: number }) => item.minutos);
    expect(minutos.reduce((suma: number, valor: number) => suma + valor, 0)).toBe(360);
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

  it('no repite el desglose de jornada en el cierre del lote', () => {
    renderizar({ ...LOTE, jornadaHoras: 8, horasPreviasDia: 2.5 });

    expect(screen.queryByTestId('desglose-jornada-cierre')).toBeNull();
  });

  it('no duplica el campo de hora de fin en un cierre normal aunque el operador esté en otra zona', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-04T16:00:00.000Z'));
    renderizar(
      loteConInicio(new Date('2026-12-04T14:30:00.000Z'), { limiteHoras: 0.25 }),
      undefined,
      'America/Lima',
    );

    expect(screen.queryByTestId('hora-fin-lote-local')).toBeNull();
    expect(screen.queryByTestId('hora-zona-remota')).toBeNull();
    expect(screen.queryByTestId('hora-fin-lote')).toBeNull();
  });

  it('ofrece la conversión de zona cuando la hora no es válida en Tijuana', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-04T16:00:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar(
      loteConInicio(new Date('2026-12-04T14:30:00.000Z'), { limiteHoras: 0.25 }),
      undefined,
      'America/Lima',
    );

    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));
    fireEvent.change(screen.getByTestId('hora-fin-lote'), {
      target: { value: '10:50' },
    });
    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    const aviso = await screen.findByTestId('error-hora-zona');
    expect(aviso.textContent).toContain('America/Lima');
    expect(aviso.textContent).toContain('(10:50)');
    expect(aviso.textContent).toContain('07:50');

    fireEvent.click(screen.getByTestId('error-cierre-accion'));
    fireEvent.click(screen.getByTestId('confirmar-motivo-exceso'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mocks.cerrarSesion.mock.calls[0]![0].horaFin).toBe('2026-12-04T07:50');
  });

  it('prellena la fecha del corte cuando el lote quedó pausado por jornada', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    renderizar(lotePausadoPorJornada());

    expect((screen.getByTestId('fecha-fin-lote') as HTMLInputElement).value)
      .toBe('2026-12-04');
  });

  it('no muestra el aviso de aprobación si no se editó la fecha ni la hora', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    renderizar(lotePausadoPorJornada());

    expect(screen.queryByTestId('aviso-aprobacion-exceso')).toBeNull();
  });

  it('muestra el aviso de aprobación al editar el fin del lote', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    renderizar(lotePausadoPorJornada());

    fireEvent.change(screen.getByTestId('hora-fin-lote'), {
      target: { value: '12:30' },
    });

    expect(screen.getByTestId('aviso-aprobacion-exceso')).toBeTruthy();
  });

  it('cierra con la fecha real de un día anterior sin inflar el tiempo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    mocks.cerrarSesion.mockResolvedValue({ exito: true });
    renderizar(lotePausadoPorJornada());

    fireEvent.change(screen.getByTestId('fecha-fin-lote'), {
      target: { value: '2026-12-03' },
    });
    fireEvent.change(screen.getByTestId('hora-fin-lote'), {
      target: { value: '23:40' },
    });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    await waitFor(() => expect(mocks.cerrarSesion).toHaveBeenCalledTimes(1));
    const payload = mocks.cerrarSesion.mock.calls[0]![0];
    expect(payload.horaFin).toBe('2026-12-03T23:40');
    // 30 min trabajados con estimado de 15 min: el exceso exige motivo, aunque
    // el tiempo real declarado no infle la sesión.
    expect(payload.motivoExceso).toBe('OLVIDE_CERRAR');
    const minutos = payload.itemsIntegrados.map(
      (item: { minutos: number }) => item.minutos,
    );
    const total = minutos.reduce((suma: number, valor: number) => suma + valor, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(60);
  });

  it('explica cuando la fecha y hora de fin son anteriores al inicio', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    renderizar(lotePausadoPorJornada());

    fireEvent.change(screen.getByTestId('fecha-fin-lote'), {
      target: { value: '2026-12-03' },
    });
    fireEvent.change(screen.getByTestId('hora-fin-lote'), {
      target: { value: '22:50' },
    });
    fireEvent.click(screen.getByTestId('confirmar-cierre-lote'));

    const aviso = screen.getByTestId('error-hora-zona');
    expect(aviso.textContent).toContain('anterior al inicio');
    expect(aviso.textContent).toContain('22:50');
    expect(aviso.textContent).toContain('23:10');
    expect(mocks.cerrarSesion).not.toHaveBeenCalled();
  });
});
