import { describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import {
  haySesionValida,
  sesionValidadaPorAuth,
  usuarioValidadoPorAuth,
  type ClienteAuthSesion,
} from '@/nucleo/autenticacion/sesion-middleware';
import type { JwksProyecto } from '@/nucleo/autenticacion/jwks-proyecto';

const JWKS: JwksProyecto = {
  keys: [{ kty: 'EC', key_ops: ['verify'], alg: 'ES256', kid: 'clave-1' }],
};

function authFalsa(opciones: {
  claims?: { sub?: string } | null;
  error?: unknown;
  usuario?: { id: string } | null;
}): ClienteAuthSesion & {
  getClaims: ReturnType<typeof vi.fn>;
  getUser: ReturnType<typeof vi.fn>;
} {
  return {
    getClaims: vi.fn(async () => ({
      data: opciones.claims === undefined ? null : { claims: opciones.claims },
      error: opciones.error ?? null,
    })),
    getUser: vi.fn(async () => ({ data: { user: opciones.usuario ?? null } })),
  };
}

describe('verificación de sesión del middleware', () => {
  it('acepta el JWT verificado en local sin llamar a Auth', async () => {
    const auth = authFalsa({ claims: { sub: 'usuario-1' } });
    const jwks = vi.fn(async () => JWKS);

    await expect(haySesionValida(auth, jwks)).resolves.toBe(true);
    expect(auth.getUser).not.toHaveBeenCalled();
    expect(jwks).toHaveBeenCalledTimes(1);
    expect(jwks).toHaveBeenCalledWith();
  });

  it('sin sesión no hace ninguna petición extra a Auth', async () => {
    // `getClaims` responde `{ claims: null, error: null }` cuando no hay cookie.
    const auth = authFalsa({ claims: null });
    const jwks = vi.fn(async () => JWKS);

    await expect(haySesionValida(auth, jwks)).resolves.toBe(false);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('cae a Auth si la verificación del JWT falla', async () => {
    const auth = authFalsa({ error: { message: 'clave rotada' }, usuario: { id: 'u1' } });

    await expect(haySesionValida(auth, async () => JWKS)).resolves.toBe(true);
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('no deja escapar una excepción de verificación y cae a Auth', async () => {
    const auth = authFalsa({ usuario: { id: 'u1' } });
    auth.getClaims.mockRejectedValue(new TypeError('algoritmo no soportado'));

    await expect(haySesionValida(auth, async () => JWKS)).resolves.toBe(true);
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('cae a Auth cuando no hay claves públicas disponibles', async () => {
    const auth = authFalsa({ claims: { sub: 'usuario-1' }, usuario: { id: 'u1' } });

    await expect(haySesionValida(auth, async () => null)).resolves.toBe(true);
    expect(auth.getClaims).not.toHaveBeenCalled();
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('no expulsa al usuario si Auth tampoco devuelve usuario', async () => {
    const auth = authFalsa({ error: { message: 'firma inválida' }, usuario: null });

    await expect(haySesionValida(auth, async () => JWKS)).resolves.toBe(false);
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('usuarioValidadoPorAuth devuelve el id o null, y no lanza si Auth falla', async () => {
    await expect(usuarioValidadoPorAuth(authFalsa({ usuario: { id: 'u1' } }))).resolves.toEqual({
      id: 'u1',
    });
    await expect(usuarioValidadoPorAuth(authFalsa({ usuario: null }))).resolves.toBeNull();

    const auth = authFalsa({ usuario: { id: 'u1' } });
    auth.getUser.mockRejectedValue(new Error('Auth caído'));
    await expect(usuarioValidadoPorAuth(auth)).resolves.toBeNull();

    await expect(sesionValidadaPorAuth(authFalsa({ usuario: { id: 'u1' } }))).resolves.toBe(true);
    await expect(sesionValidadaPorAuth(authFalsa({ usuario: null }))).resolves.toBe(false);
  });
});

describe('verificación ES256 real con el JWKS cacheado', () => {
  /** Firma un JWT ES256 como lo hace Supabase con su clave privada. */
  async function firmar(payload: Record<string, unknown>) {
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ]);
    const publica = await crypto.subtle.exportKey('jwk', par.publicKey);
    const codificar = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url');
    const firmable = `${codificar({ alg: 'ES256', typ: 'JWT', kid: 'clave-prueba' })}.${codificar(payload)}`;
    const firma = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      par.privateKey,
      Buffer.from(firmable),
    );
    return {
      token: `${firmable}.${Buffer.from(firma).toString('base64url')}`,
      jwks: {
        keys: [{ ...publica, kid: 'clave-prueba', alg: 'ES256', key_ops: ['verify'] }],
      } as JwksProyecto,
    };
  }

  function clienteAuth() {
    return createClient('https://proyecto.supabase.co', 'clave-anonima-falsa', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  it('acepta un JWT firmado con la clave del JWKS sin consultar a Auth', async () => {
    const { token, jwks } = await firmar({
      sub: 'usuario-1',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const { data, error } = await clienteAuth().auth.getClaims(token, { jwks });

    expect(error).toBeNull();
    expect(data?.claims.sub).toBe('usuario-1');
  });

  it('rechaza un JWT cuyo payload no corresponde a la firma', async () => {
    const { token, jwks } = await firmar({
      sub: 'usuario-1',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const [cabecera, , firma] = token.split('.');
    const falsificado = `${cabecera}.${Buffer.from(
      JSON.stringify({ sub: 'otro-usuario', exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString('base64url')}.${firma}`;

    const { data, error } = await clienteAuth().auth.getClaims(falsificado, { jwks });

    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });

  it('rechaza un JWT vencido', async () => {
    const { token, jwks } = await firmar({
      sub: 'usuario-1',
      exp: Math.floor(Date.now() / 1000) - 60,
    });

    const { data, error } = await clienteAuth().auth.getClaims(token, { jwks });

    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });
});
