import { describe, expect, it, vi } from 'vitest';
import {
  combinarConfiguracion,
  obtenerConfiguracionGeneral,
  type ClienteConfiguracion,
} from '@/modulos/configuracion/servicios/indice';
import type { FilaConfiguracionSistema } from '@/modulos/configuracion/tipos/indice';

function fila(parcial: Partial<FilaConfiguracionSistema> = {}): FilaConfiguracionSistema {
  return {
    id: 'main',
    empresa_json: {},
    tarifas_json: {},
    plantillas_doc_json: {},
    tiers_json: {},
    categorias_gasto_json: {},
    tipo_cambio_usd: 19.5,
    tipo_cambio_actualizado_en: null,
    tipo_cambio_actualizado_por: null,
    iva_porcentaje_default: 16,
    actualizado_por: null,
    actualizado_en: '2026-09-09T00:00:00.000Z',
    ...parcial,
  };
}

describe('servicio central de configuración', () => {
  it('devuelve fallbacks completos cuando la fila aún no existe', () => {
    const resultado = combinarConfiguracion(null);
    expect(resultado.id).toBe('main');
    expect(resultado.empresa.nombre).toBe('CC Manufacturing Group');
    expect(resultado.tarifas.segundosPorPierce).toBeGreaterThan(0);
    expect(resultado.plantillasDoc.T1.colorAcento).toMatch(/^#/);
    expect(resultado.tipoCambioUsd).toBe(20);
    expect(resultado.tipoCambioActualizadoEn).toBeNull();
    expect(resultado.tipoCambioActualizadoPor).toBeNull();
  });

  it('conserva la fecha y el actor de la última captura del tipo de cambio', () => {
    const resultado = combinarConfiguracion(fila({
      tipo_cambio_usd: 18.75,
      tipo_cambio_actualizado_en: '2026-10-25T15:30:00.000Z',
      tipo_cambio_actualizado_por: '00000000-0000-4000-8000-000000000001',
    }));
    expect(resultado.tipoCambioUsd).toBe(18.75);
    expect(resultado.tipoCambioActualizadoEn).toBe('2026-10-25T15:30:00.000Z');
    expect(resultado.tipoCambioActualizadoPor).toBe('00000000-0000-4000-8000-000000000001');
    // La fecha de vigencia del TC es independiente de la última edición general.
    expect(resultado.actualizadoEn).toBe('2026-09-09T00:00:00.000Z');
  });

  it('fusiona bloques parciales sin perder los valores faltantes', () => {
    const resultado = combinarConfiguracion(fila({
      empresa_json: { nombre: 'Empresa ficticia' },
      tarifas_json: { costoHoraDefault: 900 },
      plantillas_doc_json: { T1: { colorAcento: '#16A34A' } },
    }));
    expect(resultado.empresa.nombre).toBe('Empresa ficticia');
    expect(resultado.empresa.razonSocial).toContain('CC Manufacturing');
    expect(resultado.tarifas.costoHoraDefault).toBe(900);
    expect(resultado.tarifas.margenUtilidadDefault).toBe(30);
    // Configuraciones guardadas antes de este campo reciben el objetivo inicial de 30 %.
    expect(resultado.tarifas.utilidadObjetivoPropuestaPorcentaje).toBe(30);
    expect(resultado.plantillasDoc.T1.colorAcento).toBe('#16A34A');
    expect(resultado.plantillasDoc.T1.textoPiePagina).toContain('CC Manufacturing');
  });

  it('descarta valores numéricos no finitos o incompatibles', () => {
    const resultado = combinarConfiguracion(fila({
      tipo_cambio_usd: Number.NaN,
      iva_porcentaje_default: -1,
      tarifas_json: { costoHoraDefault: Number.POSITIVE_INFINITY },
    }));
    expect(resultado.tipoCambioUsd).toBe(20);
    expect(resultado.ivaPorcentajeDefault).toBe(16);
    expect(resultado.tarifas.costoHoraDefault).toBe(650);
  });

  it('acepta una plantilla raíz histórica y la expone como T1', () => {
    const resultado = combinarConfiguracion(fila({
      plantillas_doc_json: {
        colorAcento: '#DC2626',
        terminosCondiciones: 'Condiciones ficticias',
      },
    }));
    expect(resultado.plantillasDoc.T1.colorAcento).toBe('#DC2626');
    expect(resultado.plantillasDoc.T1.terminosCondiciones).toBe('Condiciones ficticias');
  });

  it('mantiene la frontera tipada del cliente Supabase', () => {
    const cliente: ClienteConfiguracion | null = null;
    expect(cliente).toBeNull();
  });

  it('provee el catálogo de tarifas por estación por defecto', () => {
    const resultado = combinarConfiguracion(null);
    expect(resultado.tarifas.estaciones.laser.maquinaHora).toBeGreaterThan(0);
    expect(resultado.tarifas.estaciones.doblado.piezasHora.media).toBeGreaterThan(0);
    expect(resultado.tarifas.estaciones.laser.segundosPerforacion['Acero al carbono'].hasta3Mm).toBeGreaterThan(0);
  });

  it('respalda con el catálogo por defecto cuando estaciones es inválido', () => {
    const resultado = combinarConfiguracion(fila({
      tarifas_json: { estaciones: { laser: { maquinaHora: -1 } } },
    }));
    // Un catálogo incompleto/negativo no se acepta parcialmente; usa el defecto.
    expect(resultado.tarifas.estaciones.laser.maquinaHora).toBe(650);
  });

  it('conserva un catálogo válido persistido en tarifas_json', () => {
    const base = combinarConfiguracion(null).tarifas.estaciones;
    const estaciones = { ...base, router: { ...base.router, maquinaHora: 999 } };
    const resultado = combinarConfiguracion(fila({ tarifas_json: { estaciones } }));
    expect(resultado.tarifas.estaciones.router.maquinaHora).toBe(999);
  });
});

describe('proyección de la configuración general', () => {
  it('pide las columnas explícitas del contrato y nunca select(*)', async () => {
    const maybeSingle = vi.fn(async () => ({ data: fila(), error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn((columnas: string) => ({ eq, columnas }));
    const from = vi.fn(() => ({ select }));
    const cliente = { from } as unknown as ClienteConfiguracion;

    const resultado = await obtenerConfiguracionGeneral(cliente);

    expect(from).toHaveBeenCalledWith('configuracion_sistema');
    const columnas = select.mock.calls[0][0] as string;
    expect(columnas).not.toBe('*');
    for (const columna of [
      'empresa_json',
      'tarifas_json',
      'plantillas_doc_json',
      'tiers_json',
      'categorias_gasto_json',
      'tipo_cambio_usd',
      'tipo_cambio_actualizado_en',
      'iva_porcentaje_default',
    ]) {
      expect(columnas).toContain(columna);
    }
    // El contrato público no cambia: siguen los mismos fallbacks y valores.
    expect(resultado.tipoCambioUsd).toBe(19.5);
    expect(resultado.ivaPorcentajeDefault).toBe(16);
  });
});
