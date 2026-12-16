import { describe, expect, it } from 'vitest';
import { destinoAviso } from '@/modulos/comentarios/utilidades/destino-aviso';

const id = '10000000-0000-4000-8000-000000000001';
describe('destinos de la campana', () => {
  it('reconoce clientes y oportunidades antiguas', () => {
    expect(destinoAviso('/clientes?clienteId=' + id, '')).toBe('/clientes?cliente=' + id);
    expect(destinoAviso('/pipeline?cotizacionId=' + id, '')).toBe('/rfq?rfq=' + id);
  });
  it('separa cobranza de comentarios e inicio de programación', () => {
    const orden = '/ordenes?ordenId=' + id;
    expect(destinoAviso(orden, 'Promesa de pago vencida')).toBe('/cobros?orden=' + id);
    expect(destinoAviso(orden, 'Mención')).toBe(orden);
    expect(destinoAviso('/planeacion?reclamoId=' + id + '&inicio=' + id, '')).toBe('/produccion?ordenId=' + id);
  });
  it('abre la solicitud de tiempo sin autorizar desde la URL', () => {
    expect(destinoAviso('/ordenes?ordenId=' + id + '&horas=' + id + '&resolver=1', ''))
      .toBe('/produccion?ordenId=' + id + '&horas=' + id);
  });
  it('lleva a la entrega, la cuenta exacta y el cierre de la orden', () => {
    const orden = '/ordenes?ordenId=' + id;
    expect(destinoAviso(orden + '&entrega=1&resolver=1', '')).toBe('/entregas?orden=' + id);
    expect(destinoAviso(orden + '&cuentaId=' + id, '')).toBe('/cobros?cuenta=' + id);
    expect(destinoAviso(orden + '&cierre=1&resolver=1', '')).toBe('/ordenes/' + id);
    expect(destinoAviso(orden + '&entrega=1','Atendido')).toBe(orden);
  });
  it('rechaza destinos y parámetros ajenos', () => {
    for (const ruta of ['//otro.com', '/clientes?clienteId=etc', '/ordenes?destino=/admin', null]) {
      expect(destinoAviso(ruta, '')).toBeNull();
    }
  });
});
