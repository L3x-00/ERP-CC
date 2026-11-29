import { describe, expect, it, vi } from 'vitest';

// Comprueba el cableado real: la función async lee `headers()` de Next y
// delega en el helper puro (los tests del helper van más abajo).
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'cf-connecting-ip': '198.51.100.7' }),
}));

import {
  identificadorDeCabeceras,
  obtenerIdentificadorSolicitante,
} from '@/nucleo/autenticacion/limitar-intentos';

describe('obtenerIdentificadorSolicitante', () => {
  it('toma la IP de Cloudflare desde headers() de Next', async () => {
    expect(await obtenerIdentificadorSolicitante()).toBe('198.51.100.7');
  });
});

describe('identificadorDeCabeceras', () => {
  it('prioriza la IP fijada por Cloudflare aunque lleguen otras cabeceras', () => {
    const cabeceras = new Headers({
      'cf-connecting-ip': '203.0.113.9',
      'x-real-ip': '10.0.0.1',
      'x-forwarded-for': '1.1.1.1, 203.0.113.9',
    });
    expect(identificadorDeCabeceras(cabeceras)).toBe('203.0.113.9');
  });

  it('no acepta la IP inyectada al cliente en el primer salto de XFF', () => {
    const cabeceras = new Headers({ 'x-forwarded-for': '1.1.1.1, 10.10.10.10' });
    expect(identificadorDeCabeceras(cabeceras)).toBe('10.10.10.10');
  });

  it('rechaza x-real-ip: Cloudflare no la fija y el cliente puede inyectarla', () => {
    expect(identificadorDeCabeceras(new Headers({ 'x-real-ip': '10.0.0.2' }))).toBe('desconocido');
  });

  it('sin cabeceras devuelve desconocido', () => {
    expect(identificadorDeCabeceras(new Headers())).toBe('desconocido');
  });
});
