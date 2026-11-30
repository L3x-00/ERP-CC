import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  obtenerJwksProyecto,
  reiniciarJwksProyecto,
} from '@/nucleo/autenticacion/jwks-proyecto';

const CLAVE = {
  kty: 'EC',
  key_ops: ['verify'],
  alg: 'ES256',
  kid: 'clave-1',
  crv: 'P-256',
  x: 'x',
  y: 'y',
};

function respuestaJwks(claves: unknown[] = [CLAVE]) {
  return { ok: true, json: async () => ({ keys: claves }) } as Response;
}

describe('JWKS del proyecto', () => {
  beforeEach(() => {
    reiniciarJwksProyecto();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proyecto.supabase.co');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('descarga las claves una vez y las reutiliza en llamadas siguientes', async () => {
    const fetchFalso = vi.fn(async () => respuestaJwks());
    vi.stubGlobal('fetch', fetchFalso);

    const primera = await obtenerJwksProyecto();
    const segunda = await obtenerJwksProyecto();

    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso).toHaveBeenCalledWith(
      'https://proyecto.supabase.co/auth/v1/.well-known/jwks.json',
      { headers: { accept: 'application/json' } },
    );
    expect(primera?.keys).toHaveLength(1);
    expect(segunda).toEqual(primera);
  });

  it('vuelve a descargar cuando vence la vigencia memorizada', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z') });
    const fetchFalso = vi.fn(async () => respuestaJwks());
    vi.stubGlobal('fetch', fetchFalso);

    await obtenerJwksProyecto();
    vi.advanceTimersByTime(11 * 60 * 1000);
    await obtenerJwksProyecto();

    expect(fetchFalso).toHaveBeenCalledTimes(2);
  });

  it('agrupa las descargas simultáneas en una sola petición', async () => {
    const fetchFalso = vi.fn(async () => respuestaJwks());
    vi.stubGlobal('fetch', fetchFalso);

    const [a, b, c] = await Promise.all([
      obtenerJwksProyecto(),
      obtenerJwksProyecto(),
      obtenerJwksProyecto(),
    ]);

    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(a?.keys).toHaveLength(1);
    expect(b?.keys).toHaveLength(1);
    expect(c?.keys).toHaveLength(1);
  });

  it('devuelve null si el endpoint responde con error o sin claves usables', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false }) as Response));
    expect(await obtenerJwksProyecto()).toBeNull();

    reiniciarJwksProyecto();
    vi.stubGlobal('fetch', vi.fn(async () => respuestaJwks([{ kty: 'EC' }])));
    expect(await obtenerJwksProyecto()).toBeNull();
  });

  it('devuelve null si falla la red', async () => {
    const fetchFalso = vi.fn(async () => {
      throw new Error('sin red');
    });
    vi.stubGlobal('fetch', fetchFalso);

    expect(await obtenerJwksProyecto()).toBeNull();
  });

  it('si la renovación falla sigue usando la copia anterior sin reintentar en cada llamada', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z') });
    const fetchFalso = vi
      .fn()
      .mockResolvedValueOnce(respuestaJwks())
      .mockRejectedValue(new Error('endpoint caído'));
    vi.stubGlobal('fetch', fetchFalso);

    const primera = await obtenerJwksProyecto();
    expect(primera?.keys).toHaveLength(1);

    vi.advanceTimersByTime(11 * 60 * 1000);
    const conCopiaVencida = await obtenerJwksProyecto();
    expect(conCopiaVencida?.keys).toHaveLength(1);
    expect(fetchFalso).toHaveBeenCalledTimes(2);

    // Se acaba de fallar: durante el margen de reintento no se vuelve a pedir.
    await obtenerJwksProyecto();
    expect(fetchFalso).toHaveBeenCalledTimes(2);

    // Pasado el margen, se reintenta y la copia sigue sirviendo.
    vi.advanceTimersByTime(31 * 1000);
    expect((await obtenerJwksProyecto())?.keys).toHaveLength(1);
    expect(fetchFalso).toHaveBeenCalledTimes(3);
  });

  it('no reutiliza claves de otro proyecto si cambia la URL', async () => {
    const fetchFalso = vi.fn(async () => respuestaJwks());
    vi.stubGlobal('fetch', fetchFalso);

    await obtenerJwksProyecto();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://otro.supabase.co');
    await obtenerJwksProyecto();

    expect(fetchFalso).toHaveBeenCalledTimes(2);
    expect(fetchFalso).toHaveBeenLastCalledWith(
      'https://otro.supabase.co/auth/v1/.well-known/jwks.json',
      { headers: { accept: 'application/json' } },
    );
  });

  it('sin URL del proyecto no intenta descargar', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const fetchFalso = vi.fn();
    vi.stubGlobal('fetch', fetchFalso);

    expect(await obtenerJwksProyecto()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
