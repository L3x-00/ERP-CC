import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clienteCreditoSinDias } from '@/modulos/entregas/servicios/credito-entrega';

const ORDEN_ID = '11111111-1111-4111-8111-111111111111';
const CLIENTE_ID = '22222222-2222-4222-8222-222222222222';

const orden = {
  id: ORDEN_ID,
  folio: 'OP-900',
  folio_sii: 'OP-000900',
  estado_sii: 'EN_PROCESO',
  cliente_id: CLIENTE_ID,
};

type Resultado = { data: unknown; error: unknown };

/**
 * Constructor de consultas falso: encadena select/eq/order y resuelve en
 * `maybeSingle()` o al esperarse, como el cliente real de Supabase.
 */
function consulta(resultado: Resultado) {
  const encadenable: Record<string, unknown> = {};
  encadenable.select = vi.fn(() => encadenable);
  encadenable.eq = vi.fn(() => encadenable);
  encadenable.order = vi.fn(() => encadenable);
  encadenable.maybeSingle = vi.fn(() => Promise.resolve(resultado));
  encadenable.then = (
    resolver: (valor: Resultado) => unknown,
    rechazar?: (error: unknown) => unknown,
  ) => Promise.resolve(resultado).then(resolver, rechazar);
  return encadenable;
}

const crearAdminMock = vi.fn();

vi.mock('@/nucleo/autenticacion/verificar-permiso', () => ({
  can: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/modulos/autenticacion/servicios/obtener-usuario-servidor', () => ({
  obtenerUsuarioServidor: vi.fn().mockResolvedValue({ id: 'usuario-1' }),
}));

vi.mock('@/modulos/entregas/servicios/obtener-entregas', () => ({
  obtenerPendientesDeOrden: vi.fn().mockResolvedValue([]),
  obtenerPartidasPendientesDeOrden: vi.fn().mockResolvedValue([]),
  obtenerEntregasDeOrden: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/nucleo/supabase/servidor', () => ({
  crearClienteSupabaseServidor: vi.fn().mockResolvedValue({
    from: (tabla: string) => (
      tabla === 'ordenes_produccion'
        ? consulta({ data: orden, error: null })
        : consulta({ data: [], error: null })
    ),
  }),
}));

vi.mock('@/nucleo/supabase/admin', () => ({
  crearClienteSupabaseAdmin: () => crearAdminMock(),
}));

const { prepararEntregaAccion } = await import('@/modulos/entregas/acciones/preparar-entrega');

describe('prepararEntregaAccion: crédito del cliente', () => {
  beforeEach(() => {
    crearAdminMock.mockReset();
  });

  it('expone el crédito sin días aunque el usuario no pueda ver el catálogo de clientes', async () => {
    crearAdminMock.mockReturnValue({
      from: () => consulta({
        data: {
          razon_social: 'Cliente a crédito SA',
          condiciones_pago: 'credito',
          credito_habilitado: false,
          dias_credito: null,
        },
        error: null,
      }),
    });

    const resultado = await prepararEntregaAccion({ ordenId: ORDEN_ID });

    expect(resultado.exito).toBe(true);
    if (!resultado.exito || !resultado.datos) return;
    expect(crearAdminMock).toHaveBeenCalledOnce();
    expect(resultado.datos.orden).toMatchObject({
      clienteRazonSocial: 'Cliente a crédito SA',
      condicionesPago: 'credito',
      creditoHabilitado: false,
      diasCredito: null,
    });
    expect(clienteCreditoSinDias(resultado.datos.orden)).toBe(true);
  });

  it('convierte los días que Supabase devuelve como texto', async () => {
    crearAdminMock.mockReturnValue({
      from: () => consulta({
        data: {
          razon_social: 'Cliente a crédito SA',
          condiciones_pago: 'credito',
          credito_habilitado: true,
          dias_credito: '30',
        },
        error: null,
      }),
    });

    const resultado = await prepararEntregaAccion({ ordenId: ORDEN_ID });

    expect(resultado.exito).toBe(true);
    if (!resultado.exito || !resultado.datos) return;
    expect(resultado.datos.orden.diasCredito).toBe(30);
    expect(clienteCreditoSinDias(resultado.datos.orden)).toBe(false);
  });

  it('deja los datos de crédito en null si la ficha del cliente no está disponible', async () => {
    crearAdminMock.mockReturnValue({
      from: () => consulta({ data: null, error: null }),
    });

    const resultado = await prepararEntregaAccion({ ordenId: ORDEN_ID });

    expect(resultado.exito).toBe(true);
    if (!resultado.exito || !resultado.datos) return;
    expect(resultado.datos.orden).toMatchObject({
      clienteRazonSocial: null,
      condicionesPago: null,
      creditoHabilitado: null,
      diasCredito: null,
    });
    expect(clienteCreditoSinDias(resultado.datos.orden)).toBe(false);
  });
});
