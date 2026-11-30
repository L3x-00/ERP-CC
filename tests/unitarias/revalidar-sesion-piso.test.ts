import { describe, expect, it } from 'vitest';
import { revalidarSesionPiso } from '@/nucleo/autenticacion/revalidar-sesion-piso';

const OPERADOR_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const AHORA = new Date('2026-11-30T12:00:00.000Z');

function responderOperador(
  respuesta: { data: { id: string; pinCambiadoEn: string | null } | null; error: unknown },
) {
  return async () => respuesta;
}

function responderAdministrador(
  respuesta: { data: { id: string } | null; error: unknown },
) {
  return async () => respuesta;
}

describe('revalidarSesionPiso (relay SSE)', () => {
  it('no expulsa a una terminal PIN vigente', async () => {
    const debeExpirar = await revalidarSesionPiso({
      operador: { id: OPERADOR_ID, pinCambiadoEn: null },
      administrador: null,
      administradorDirectoId: null,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: { id: OPERADOR_ID, pinCambiadoEn: null }, error: null }),
      consultarAdministrador: responderAdministrador({ data: null, error: null }),
    });

    expect(debeExpirar).toBe(false);
  });

  it('un error transitorio de la consulta del operador no expulsa', async () => {
    const debeExpirar = await revalidarSesionPiso({
      operador: { id: OPERADOR_ID, pinCambiadoEn: null },
      administrador: null,
      administradorDirectoId: null,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: null, error: { message: 'timeout' } }),
      consultarAdministrador: responderAdministrador({ data: null, error: null }),
    });

    expect(debeExpirar).toBe(false);
  });

  it('expulsa si el operador fue eliminado, desactivado o rotó su PIN', async () => {
    const eliminado = await revalidarSesionPiso({
      operador: { id: OPERADOR_ID, pinCambiadoEn: null },
      administrador: null,
      administradorDirectoId: null,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: null, error: null }),
      consultarAdministrador: responderAdministrador({ data: null, error: null }),
    });
    expect(eliminado).toBe(true);

    const pinRotado = await revalidarSesionPiso({
      operador: { id: OPERADOR_ID, pinCambiadoEn: null },
      administrador: null,
      administradorDirectoId: null,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({
        data: { id: OPERADOR_ID, pinCambiadoEn: '2026-11-30T13:00:00.000Z' },
        error: null,
      }),
      consultarAdministrador: responderAdministrador({ data: null, error: null }),
    });
    expect(pinRotado).toBe(true);
  });

  it('expulsa cuando vence la vista delegada', async () => {
    const debeExpirar = await revalidarSesionPiso({
      operador: { id: OPERADOR_ID, pinCambiadoEn: null },
      administrador: {
        id: ADMIN_ID,
        email: 'admin@orca.test',
        nombreCompleto: 'Admin',
        rol: 'admin',
        activo: true,
        creadoEn: '',
        actualizadoEn: '',
        permisos: [],
      },
      administradorDirectoId: null,
      expiraEnMs: AHORA.getTime() - 1,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: { id: OPERADOR_ID, pinCambiadoEn: null }, error: null }),
      consultarAdministrador: responderAdministrador({ data: { id: ADMIN_ID }, error: null }),
    });

    expect(debeExpirar).toBe(true);
  });

  it('no expulsa a un administrador directo por un error, pero sí si ya no existe', async () => {
    const conError = await revalidarSesionPiso({
      operador: null,
      administrador: null,
      administradorDirectoId: ADMIN_ID,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: null, error: null }),
      consultarAdministrador: responderAdministrador({ data: null, error: { message: 'timeout' } }),
    });
    expect(conError).toBe(false);

    const eliminado = await revalidarSesionPiso({
      operador: null,
      administrador: null,
      administradorDirectoId: ADMIN_ID,
      expiraEnMs: Number.POSITIVE_INFINITY,
      ahora: AHORA,
      consultarOperador: responderOperador({ data: null, error: null }),
      consultarAdministrador: responderAdministrador({ data: null, error: null }),
    });
    expect(eliminado).toBe(true);
  });
});
