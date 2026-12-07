// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { prepararMock, registrarMock } = vi.hoisted(() => ({
  prepararMock: vi.fn(),
  registrarMock: vi.fn(),
}));

vi.mock('@/modulos/entregas/acciones/preparar-entrega', () => ({
  prepararEntregaAccion: (...argumentos: unknown[]) => prepararMock(...argumentos),
}));
vi.mock('@/modulos/entregas/acciones/registrar-entrega', () => ({
  registrarEntregaAccion: (...argumentos: unknown[]) => registrarMock(...argumentos),
}));

import { PanelPrepararEntrega } from '@/modulos/entregas/componentes/panel-preparar-entrega';

const ORDEN_ID = '11111111-1111-4111-8111-111111111111';
const PARTIDA_ID = '33333333-3333-4333-8333-333333333333';

type OrdenCredito = {
  condicionesPago: string | null;
  creditoHabilitado: boolean | null;
  diasCredito: number | null;
};

type PartidaFixture = {
  id: string;
  codigoItem: string;
  codigoPieza: string;
  descripcion: string | null;
  cantidadSolicitada: number;
  cantidadProducida: number;
  cantidadProducidaConforme?: number;
  cantidadEntregada: number;
};

function preparacion(credito: OrdenCredito, partidas: PartidaFixture[]) {
  return {
    exito: true,
    datos: {
      orden: {
        id: ORDEN_ID,
        folio: 'O-1226_03',
        folioSii: 'O-1226_03',
        estadoSii: 'EN_PRODUCCION',
        clienteId: '22222222-2222-4222-8222-222222222222',
        clienteRazonSocial: 'Maquinados Aeroespaciales Baja',
        ...credito,
      },
      pendientes: [],
      partidas: partidas.map((partida) => ({
        ...partida,
        cantidadConforme: partida.cantidadProducidaConforme ?? partida.cantidadProducida,
      })),
      entregas: [],
      contactos: [
        { id: 'contacto-1', nombre: 'Laura Méndez', correo: null, telefono: null, esPrincipal: true },
      ],
    },
  };
}

function partidaCompleta(): PartidaFixture {
  return {
    id: PARTIDA_ID,
    codigoItem: 'IT01',
    codigoPieza: 'PZA-1',
    descripcion: null,
    cantidadSolicitada: 10,
    cantidadProducida: 10,
    cantidadEntregada: 0,
  };
}

function renderizar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(PanelPrepararEntrega, {
        ordenId: ORDEN_ID,
        abierto: true,
        onCerrar: vi.fn(),
      }),
    ),
  );
}

async function capturar(cantidad: string): Promise<HTMLButtonElement> {
  const campo = await screen.findByTestId('entrega-cantidad-0');
  fireEvent.change(campo, { target: { value: cantidad } });
  const boton = screen.getByTestId('confirmar-registrar-entrega') as HTMLButtonElement;
  await waitFor(() => expect(boton.disabled).toBe(false));
  return boton;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('Entrega a un cliente con crédito sin días', () => {
  it('avisa y bloquea la entrega que completaría la orden', async () => {
    prepararMock.mockResolvedValue(preparacion(
      { condicionesPago: 'credito', creditoHabilitado: false, diasCredito: null },
      [partidaCompleta()],
    ));

    renderizar();

    const aviso = await screen.findByTestId('entrega-aviso-credito');
    expect(aviso.getAttribute('role')).toBe('alert');

    const campo = screen.getByTestId('entrega-cantidad-0');
    fireEvent.change(campo, { target: { value: '10' } });

    await waitFor(() => expect(aviso.textContent).toContain('no se puede registrar'));
    const boton = screen.getByTestId('confirmar-registrar-entrega') as HTMLButtonElement;
    await waitFor(() => expect(boton.disabled).toBe(true));
    expect(registrarMock).not.toHaveBeenCalled();
  });

  it('permite una entrega parcial aunque el crédito esté incompleto', async () => {
    prepararMock.mockResolvedValue(preparacion(
      { condicionesPago: 'credito', creditoHabilitado: false, diasCredito: null },
      [partidaCompleta()],
    ));

    renderizar();

    expect(await screen.findByTestId('entrega-aviso-credito')).toBeTruthy();
    const boton = await capturar('5');
    expect(boton.disabled).toBe(false);
  });

  it('no avisa ni bloquea a un cliente de contado', async () => {
    prepararMock.mockResolvedValue(preparacion(
      { condicionesPago: 'contado', creditoHabilitado: false, diasCredito: null },
      [partidaCompleta()],
    ));

    renderizar();

    const campo = await screen.findByTestId('entrega-cantidad-0');
    expect(screen.queryByTestId('entrega-aviso-credito')).toBeNull();

    fireEvent.change(campo, { target: { value: '10' } });
    const boton = screen.getByTestId('confirmar-registrar-entrega') as HTMLButtonElement;
    await waitFor(() => expect(boton.disabled).toBe(false));
  });

  it('no bloquea si otra partida todavía no tiene piezas producidas', async () => {
    prepararMock.mockResolvedValue(preparacion(
      { condicionesPago: 'credito', creditoHabilitado: false, diasCredito: null },
      [
        partidaCompleta(),
        {
          id: '44444444-4444-4444-8444-444444444444',
          codigoItem: 'IT02',
          codigoPieza: 'PZA-2',
          descripcion: null,
          cantidadSolicitada: 5,
          cantidadProducida: 0,
          cantidadEntregada: 0,
        },
      ],
    ));

    renderizar();

    const boton = await capturar('10');
    expect(boton.disabled).toBe(false);
  });

  it('«Entregar todo» no rebasa lo solicitado cuando hubo sobreproducción', async () => {
    prepararMock.mockResolvedValue(preparacion(
      { condicionesPago: 'contado', creditoHabilitado: false, diasCredito: 0 },
      [{
        ...partidaCompleta(),
        cantidadProducida: 12,
        cantidadProducidaConforme: 12,
      }],
    ));

    renderizar();

    await screen.findByTestId('entrega-cantidad-0');
    fireEvent.click(screen.getByTestId('entrega-todo'));

    const campo = screen.getByTestId('entrega-cantidad-0') as HTMLInputElement;
    await waitFor(() => expect(campo.value).toBe('10'));
  });
});
