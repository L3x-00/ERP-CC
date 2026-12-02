import { describe, expect, it, vi } from 'vitest';
import {
  obtenerIdUsuarioSesion,
  type ClienteAuthIdentidad,
} from '@/nucleo/autenticacion/usuario-id-sesion';
import type { JwksProyecto } from '@/nucleo/autenticacion/jwks-proyecto';

const JWKS: JwksProyecto = {
  keys: [{ kty: 'EC', key_ops: ['verify'], alg: 'ES256', kid: 'clave-1' }],
};

function authFalsa(opciones: {
  claims?: { sub?: string } | null;
  error?: unknown;
  usuario?: { id: string } | null;
  lanzarClaims?: boolean;
  lanzarUsuario?: boolean;
}): ClienteAuthIdentidad & {
  getClaims: ReturnType<typeof vi.fn>;
  getUser: ReturnType<typeof vi.fn>;
} {
  return {
    getClaims: vi.fn(async () => {
      if (opciones.lanzarClaims) throw new Error('algoritmo no soportado');
      return {
        data: opciones.claims === undefined ? null : { claims: opciones.claims },
        error: opciones.error ?? null,
      };
    }),
    getUser: vi.fn(async () => {
      if (opciones.lanzarUsuario) throw new Error('Auth caído');
      return { data: { user: opciones.usuario ?? null } };
    }),
  };
}

describe('identidad de la sesión', () => {
  it('usa el sub del JWT verificado en local sin llamar a Auth', async () => {
    const auth = authFalsa({ claims: { sub: 'usuario-1' }, usuario: { id: 'otro' } });
    const jwks = vi.fn(async () => JWKS);

    await expect(obtenerIdUsuarioSesion(auth, jwks)).resolves.toBe('usuario-1');
    expect(auth.getUser).not.toHaveBeenCalled();
    expect(jwks).toHaveBeenCalledTimes(1);
  });

  it('sin sesión devuelve null sin petición extra a Auth', async () => {
    const auth = authFalsa({ claims: null });
    const jwks = vi.fn(async () => JWKS);

    await expect(obtenerIdUsuarioSesion(auth, jwks)).resolves.toBeNull();
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('cae a Auth si la verificación local devuelve error', async () => {
    const auth = authFalsa({ error: { message: 'clave rotada' }, usuario: { id: 'u1' } });

    await expect(obtenerIdUsuarioSesion(auth, async () => JWKS)).resolves.toBe('u1');
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('no deja escapar una excepción de verificación y cae a Auth', async () => {
    const auth = authFalsa({ lanzarClaims: true, usuario: { id: 'u1' } });

    await expect(obtenerIdUsuarioSesion(auth, async () => JWKS)).resolves.toBe('u1');
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('cae a Auth si no hay JWKS (proyecto con firma simétrica)', async () => {
    const auth = authFalsa({ usuario: { id: 'u1' } });
    const jwks = vi.fn(async () => null);

    await expect(obtenerIdUsuarioSesion(auth, jwks)).resolves.toBe('u1');
    expect(auth.getClaims).not.toHaveBeenCalled();
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('devuelve null si Auth tampoco tiene usuario', async () => {
    const auth = authFalsa({ error: { message: 'token vencido' }, usuario: null });

    await expect(obtenerIdUsuarioSesion(auth, async () => JWKS)).resolves.toBeNull();
  });

  it('devuelve null si Auth lanza', async () => {
    const auth = authFalsa({ error: { message: 'token vencido' }, lanzarUsuario: true });

    await expect(obtenerIdUsuarioSesion(auth, async () => JWKS)).resolves.toBeNull();
  });

  it('un token sin sub no se acepta aunque no haya error', async () => {
    const auth = authFalsa({ claims: {}, usuario: { id: 'u1' } });

    await expect(obtenerIdUsuarioSesion(auth, async () => JWKS)).resolves.toBeNull();
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});
