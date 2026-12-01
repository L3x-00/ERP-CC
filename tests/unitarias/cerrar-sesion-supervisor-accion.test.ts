import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  usuario: vi.fn(),
  can: vi.fn(),
  cerrar: vi.fn(),
  limpiar: vi.fn(),
  registrarMotivo: vi.fn(),
  log: vi.fn(),
  sesion: vi.fn(),
}));

vi.mock('@/modulos/autenticacion/servicios/obtener-usuario-servidor', () => ({
  obtenerUsuarioServidor: () => mocks.usuario(),
}));
vi.mock('@/nucleo/autenticacion/verificar-permiso', () => ({
  can: (...args: unknown[]) => mocks.can(...args),
}));
vi.mock('@/nucleo/supabase/admin', () => ({
  crearClienteSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => mocks.sesion() }),
      }),
    }),
  }),
}));
vi.mock('@/nucleo/auditoria/registrar-log', () => ({
  registrarLog: (...args: unknown[]) => mocks.log(...args),
  nuevoCorrelationId: () => 'correlacion-prueba',
}));
vi.mock('@/modulos/produccion/servicios/indice', () => ({
  ErrorProduccion: class ErrorProduccion extends Error {},
  cerrarSesionTrabajoServicio: (...args: unknown[]) => mocks.cerrar(...args),
  limpiarHoraFinSesionServicio: (...args: unknown[]) => mocks.limpiar(...args),
  registrarMotivoExcesoSesionServicio: (...args: unknown[]) => mocks.registrarMotivo(...args),
  mensajeErrorSesion: () => 'error de sesión',
}));

import { cerrarSesionSupervisorAccion } from '@/modulos/produccion/acciones/cerrar-sesion-supervisor';

const ADMIN = {
  id: '10000000-0000-4000-8000-000000000001',
  rol: 'admin',
  activo: true,
  nombreCompleto: 'Admin',
  email: 'admin@orca.local',
  permisos: [],
  creadoEn: '2026-09-23T00:00:00Z',
  actualizadoEn: '2026-09-23T00:00:00Z',
};

const SESION = {
  id: '22222222-2222-4222-8222-222222222222',
  operador_id: '33333333-3333-4333-8333-333333333333',
  orden_id: '44444444-4444-4444-8444-444444444444',
  estado_sesion: 'pausada',
};

const ENTRADA = {
  sesionId: SESION.id,
  piezasProducidas: 3,
  estadoDestino: 'finalizada',
  horaFin: '2026-12-01T09:30',
  minutosSetup: 5,
  itemsIntegrados: [
    { partidaId: '55555555-5555-4555-8555-555555555555', piezas: 3, minutos: 30 },
    { partidaId: '66666666-6666-4666-8666-666666666666', piezas: 0, minutos: 30 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.usuario.mockResolvedValue(ADMIN);
  mocks.can.mockResolvedValue(true);
  mocks.sesion.mockResolvedValue({ data: SESION, error: null });
  mocks.cerrar.mockResolvedValue({ id: SESION.id, horasNetas: 1 });
  mocks.log.mockResolvedValue(undefined);
});

describe('cierre supervisor del lote', () => {
  it('cierra en nombre del operador y audita al administrador', async () => {
    const resultado = await cerrarSesionSupervisorAccion(ENTRADA);

    expect(resultado.exito).toBe(true);
    expect(mocks.cerrar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        operadorId: SESION.operador_id,
        actorId: ADMIN.id,
        horaFin: ENTRADA.horaFin,
        itemsIntegrados: ENTRADA.itemsIntegrados,
      }),
    );
  });

  it('un gerente con gestionar_produccion no puede cerrar por el operador', async () => {
    mocks.usuario.mockResolvedValue({ ...ADMIN, rol: 'gerente' });

    const resultado = await cerrarSesionSupervisorAccion(ENTRADA);

    expect(resultado.exito).toBe(false);
    expect(mocks.cerrar).not.toHaveBeenCalled();
  });

  it('un admin sin permiso de producción no puede cerrar', async () => {
    mocks.can.mockResolvedValue(false);

    const resultado = await cerrarSesionSupervisorAccion(ENTRADA);

    expect(resultado.exito).toBe(false);
    expect(mocks.cerrar).not.toHaveBeenCalled();
  });

  it('rechaza un lote de un solo ítem', async () => {
    const resultado = await cerrarSesionSupervisorAccion({
      ...ENTRADA,
      itemsIntegrados: [ENTRADA.itemsIntegrados[0]],
    });

    expect(resultado.exito).toBe(false);
    expect(mocks.cerrar).not.toHaveBeenCalled();
  });
});
