import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  crearClienteSupabaseServidor: vi.fn(),
  obtenerIdUsuarioSesion: vi.fn(),
}));

vi.mock('@/nucleo/supabase/servidor', () => ({
  crearClienteSupabaseServidor: mocks.crearClienteSupabaseServidor,
}));

vi.mock('@/nucleo/autenticacion/usuario-id-sesion', () => ({
  obtenerIdUsuarioSesion: mocks.obtenerIdUsuarioSesion,
}));

import { resolverUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { PERMISOS } from '@/compartido/constantes/indice';

type Fila = {
  id: string;
  email: string;
  nombre_completo: string;
  rol: string;
  activo: boolean;
  ultimo_login_at: string | null;
  creado_en: string;
  actualizado_en: string;
};

const FILA_BASE: Fila = {
  id: 'u1',
  email: 'u1@orca.local',
  nombre_completo: 'Usuario Uno',
  rol: 'vendedor',
  activo: true,
  ultimo_login_at: null,
  creado_en: '2026-01-01T00:00:00.000Z',
  actualizado_en: '2026-01-01T00:00:00.000Z',
};

type Datos = {
  usuarios?: Fila | null;
  permisosRol?: { permiso: string }[];
  permisos?: { codigo: string }[];
  errorUsuarios?: unknown;
};

function clienteFalso(datos: Datos = {}) {
  const from = vi.fn((tabla: string) => {
    const resultado =
      tabla === 'usuarios'
        ? { data: datos.usuarios ?? null, error: datos.errorUsuarios ?? null }
        : tabla === 'permisos_rol'
          ? { data: datos.permisosRol ?? [], error: null }
          : { data: datos.permisos ?? [], error: null };

    const cadena = {
      select: () => cadena,
      eq: () => cadena,
      maybeSingle: async () => resultado,
      then: (resolver: (valor: typeof resultado) => unknown) =>
        Promise.resolve(resultado).then(resolver),
    };
    return cadena;
  });

  return { from };
}

describe('resolverUsuarioServidor', () => {
  beforeEach(() => {
    mocks.crearClienteSupabaseServidor.mockReset();
    mocks.obtenerIdUsuarioSesion.mockReset();
    mocks.obtenerIdUsuarioSesion.mockResolvedValue('u1');
  });

  it('sin identidad de sesión no consulta la base', async () => {
    mocks.obtenerIdUsuarioSesion.mockResolvedValue(null);
    const cliente = clienteFalso();
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    await expect(resolverUsuarioServidor()).resolves.toBeNull();
    expect(cliente.from).not.toHaveBeenCalled();
  });

  it('una cuenta desactivada se trata como sin sesión, en el mismo request', async () => {
    const cliente = clienteFalso({ usuarios: { ...FILA_BASE, activo: false } });
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    await expect(resolverUsuarioServidor()).resolves.toBeNull();
  });

  it('sin fila de usuarios (cuenta borrada en cascada) devuelve null', async () => {
    const cliente = clienteFalso({ usuarios: null });
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    await expect(resolverUsuarioServidor()).resolves.toBeNull();
  });

  it('un error al leer usuarios devuelve null y no 500', async () => {
    const cliente = clienteFalso({ errorUsuarios: { message: 'sin conexión' } });
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    await expect(resolverUsuarioServidor()).resolves.toBeNull();
  });

  it('admin recibe todos los permisos sin consultar permisos_rol', async () => {
    const cliente = clienteFalso({ usuarios: { ...FILA_BASE, rol: 'admin' } });
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    const usuario = await resolverUsuarioServidor();

    expect(usuario?.rol).toBe('admin');
    expect(usuario?.permisos).toEqual([...PERMISOS]);
    expect(cliente.from).toHaveBeenCalledTimes(1);
    expect(cliente.from).toHaveBeenCalledWith('usuarios');
  });

  it('un permiso desactivado en el catálogo no se concede', async () => {
    const cliente = clienteFalso({
      usuarios: FILA_BASE,
      permisosRol: [{ permiso: 'ver_ordenes' }, { permiso: 'editar_ordenes' }],
      permisos: [{ codigo: 'ver_ordenes' }],
    });
    mocks.crearClienteSupabaseServidor.mockResolvedValue(cliente);

    const usuario = await resolverUsuarioServidor();

    expect(usuario?.permisos).toEqual(['ver_ordenes']);
  });
});
