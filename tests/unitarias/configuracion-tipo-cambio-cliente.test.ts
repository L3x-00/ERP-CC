import { describe, expect, it, vi } from 'vitest';
import {
  obtenerEstadoTipoCambioDiario,
  obtenerTipoCambioVigente,
  type ClienteConfiguracion,
} from '@/modulos/configuracion/servicios/configuracion-servicio';

const FILA = {
  id: 'main',
  empresa_json: {},
  tarifas_json: {},
  plantillas_doc_json: {},
  tiers_json: {},
  categorias_gasto_json: {},
  tipo_cambio_usd: '17.5',
  tipo_cambio_actualizado_en: '2026-11-30T16:00:00.000Z',
  tipo_cambio_actualizado_por: 'admin',
  iva_porcentaje_default: 16,
  actualizado_por: 'admin',
  actualizado_en: '2026-11-30T16:00:00.000Z',
};

function clienteFalso(fila: Record<string, unknown> | null) {
  const maybeSingle = vi.fn(async () => ({ data: fila, error: null }));
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { cliente: { from } as unknown as ClienteConfiguracion, from };
}

describe('tipo de cambio con cliente inyectado (ruta sin caché de petición)', () => {
  it('lee la configuración del cliente recibido y evalúa la fecha indicada', async () => {
    const { cliente, from } = clienteFalso(FILA);

    const estado = await obtenerEstadoTipoCambioDiario(cliente, new Date('2026-11-30T18:00:00.000Z'));

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('configuracion_sistema');
    expect(estado.tipoCambioUsd).toBe(17.5);
    expect(estado.requiereActualizacion).toBe(false);
    expect(estado.motivo).toBeNull();
  });

  it('exige actualización cuando el registro es de otro día del taller', async () => {
    const { cliente } = clienteFalso(FILA);

    const estado = await obtenerEstadoTipoCambioDiario(cliente, new Date('2026-12-01T18:00:00.000Z'));

    expect(estado.requiereActualizacion).toBe(true);
    expect(estado.motivo).toBe('mas_de_24_horas');
  });

  it('obtenerTipoCambioVigente usa el cliente inyectado sin caché', async () => {
    const { cliente, from } = clienteFalso(FILA);

    await expect(obtenerTipoCambioVigente(cliente)).resolves.toBe(17.5);
    await expect(obtenerTipoCambioVigente(cliente)).resolves.toBe(17.5);
    expect(from).toHaveBeenCalledTimes(2);
  });
});
