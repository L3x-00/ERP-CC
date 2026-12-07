import { describe, expect, it } from 'vitest';

import { datosCierreParaAccion } from '@/modulos/produccion/utilidades/datos-cierre-operador';

describe('datosCierreParaAccion', () => {
  it('conserva todos los datos del cierre y agrega el proceso', () => {
    const datos = {
      sesionId: 'sesion-1',
      piezasProducidas: 2,
      estadoDestino: 'finalizada' as const,
      usarHoraServidor: true,
      motivoExceso: 'OLVIDE_CERRAR' as const,
      detalleExceso: 'Hora real declarada: 18:30',
    };

    expect(datosCierreParaAccion(datos, 'meta-1')).toEqual({
      ...datos,
      metaProcesoId: 'meta-1',
    });
  });

  it('no agrega el proceso cuando la operación no tiene meta', () => {
    const datos = {
      sesionId: 'sesion-1',
      piezasProducidas: 0,
      estadoDestino: 'pausada' as const,
      motivoPausa: 'DUDA',
    };

    const resultado = datosCierreParaAccion(datos, null);

    expect(resultado).toEqual(datos);
    expect('metaProcesoId' in resultado).toBe(false);
  });
});
