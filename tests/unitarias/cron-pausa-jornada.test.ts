import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pausarMock = vi.fn();

vi.mock('@/nucleo/supabase/admin', () => ({
  crearClienteSupabaseAdmin: () => ({ marcador: 'admin' }),
}));

vi.mock('@/modulos/produccion/servicios/corridas-servicio', () => ({
  pausarSesionesJornadaExcedidaServicio: pausarMock,
}));

const { POST } = await import('@/app/api/cron/pausa-jornada/route');
const { compararTokenSeguro } = await import('@/nucleo/seguridad/comparar-token');

const SECRETO = 'secreto-de-prueba-1234567890';

function peticion(cabeceras: Record<string, string> = {}): Request {
  return new Request('https://erp.example/api/cron/pausa-jornada', {
    method: 'POST',
    headers: cabeceras,
  });
}

beforeEach(() => {
  pausarMock.mockReset();
  pausarMock.mockResolvedValue([]);
  process.env.CRON_SECRET = SECRETO;
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe('compararTokenSeguro', () => {
  it('acepta tokens idénticos', () => {
    expect(compararTokenSeguro('abc', 'abc')).toBe(true);
  });

  it('rechaza tokens distintos y de longitud diferente sin lanzar', () => {
    expect(compararTokenSeguro('abc', 'abd')).toBe(false);
    expect(compararTokenSeguro('abc', 'abcd')).toBe(false);
    expect(compararTokenSeguro('', 'abc')).toBe(false);
  });
});

describe('POST /api/cron/pausa-jornada', () => {
  it('sin cabecera responde 401 y no ejecuta la RPC', async () => {
    const respuesta = await POST(peticion());

    expect(respuesta.status).toBe(401);
    expect(pausarMock).not.toHaveBeenCalled();
  });

  it('con secreto inválido responde 401 y no ejecuta la RPC', async () => {
    const respuesta = await POST(peticion({ 'x-cron-secret': 'otro' }));

    expect(respuesta.status).toBe(401);
    expect(pausarMock).not.toHaveBeenCalled();
  });

  it('sin CRON_SECRET configurado falla cerrado', async () => {
    delete process.env.CRON_SECRET;

    const respuesta = await POST(peticion({ 'x-cron-secret': SECRETO }));

    expect(respuesta.status).toBe(401);
    expect(pausarMock).not.toHaveBeenCalled();
  });

  it('con el secreto correcto ejecuta la pausa y responde 200', async () => {
    pausarMock.mockResolvedValue([{ sesionId: 's1' }]);

    const respuesta = await POST(peticion({ 'x-cron-secret': SECRETO }));

    expect(respuesta.status).toBe(200);
    expect(pausarMock).toHaveBeenCalledWith({ marcador: 'admin' }, { operadorId: null });
  });

  it('si la RPC falla responde 500 para que el cron marque el error', async () => {
    pausarMock.mockRejectedValue(new Error('sin_permiso'));

    const respuesta = await POST(peticion({ 'x-cron-secret': SECRETO }));

    expect(respuesta.status).toBe(500);
  });
});
