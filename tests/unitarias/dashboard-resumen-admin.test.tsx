// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ResumenAdmin } from '@/modulos/dashboard/componentes/resumen-admin';
import { textoCambio } from '@/modulos/dashboard/componentes/widget-metrica-kpi';
import type {
  ResumenContadorPeriodo,
  ResumenFinanzasDashboard,
  TarjetaMetrica,
  UnidadTarjetaMetrica,
} from '@/modulos/dashboard/tipos/indice';

afterEach(() => cleanup());

function tarjeta(
  id: string,
  valor: number | string,
  unidad: UnidadTarjetaMetrica = 'cantidad',
  variacionPorcentaje: number | null = 0,
  tendencia: TarjetaMetrica['tendencia'] = 'neutro',
): TarjetaMetrica {
  return { id, titulo: id, valor, unidad, variacionPorcentaje, tendencia };
}

const finanzas: ResumenFinanzasDashboard = {
  arPendiente: 16176.2,
  arVencido: 0,
  cxpPendiente: 0,
  gastosTotal: 0,
  costosReconocidosMxn: 1169.6,
  gastosIncluidosEnRubrosMxn: 0,
  utilidadNetaAcumulada: -1169.6,
  margenPromedioPorcentaje: null,
};

const contador: ResumenContadorPeriodo = {
  cobranza: { cobradoMxn: 0, arPendienteMxn: 16176.2, arVencidoMxn: 0 },
  aging: { corrienteMxn: 0, unoTreintaMxn: 0, treintaSesentaMxn: 0, sesentaNoventaMxn: 0, mayorNoventaMxn: 0 },
  cxp: { pendienteMxn: 0, porVencerMxn: 0, vencidoMxn: 0 },
  flujoCaja: { entradasMxn: 0, salidasMxn: 1169.6, netoMxn: -1169.6 },
};

const tarjetas: TarjetaMetrica[] = [
  tarjeta('ventas-total-facturado', 0, 'moneda'),
  tarjeta('pipeline-activo', 0, 'moneda'),
  tarjeta('conversion-pipeline', 100, 'porcentaje', 100, 'subio'),
  tarjeta('utilidad-neta', -1169.6, 'moneda', 100, 'bajo'),
  tarjeta('ventas-netas', 0, 'moneda'),
  tarjeta('tiempo-respuesta-cotizacion', 0),
  tarjeta('respondidas-24h', 0, 'porcentaje'),
  tarjeta('pipeline-equipo', 2),
  tarjeta('ordenes-activas', 2),
  tarjeta('ordenes-atrasadas', 2),
  tarjeta('ordenes-internas-ti', 0),
  tarjeta('costos-reconocidos', 1169.6, 'moneda'),
  tarjeta('costo-ti-periodo', 0, 'moneda'),
  tarjeta('ar-pendiente-contador', 16176.2, 'moneda'),
  tarjeta('ar-vencido-contador', 0, 'moneda'),
  tarjeta('cxp-pendiente-contador', 0, 'moneda'),
  tarjeta('gastos-periodo', 0, 'moneda'),
  tarjeta('flujo-neto-contador', -1169.6, 'moneda'),
  // Métricas que antes se repetían en el tablero y ahora quedan fuera.
  tarjeta('margen-promedio', 100, 'porcentaje'),
  tarjeta('ordenes-en-riesgo-produccion', 0),
  tarjeta('seguimientos-equipo', 0),
];

describe('ResumenAdmin — información principal sin repeticiones', () => {
  it('muestra cuatro cifras principales con lenguaje cotidiano', () => {
    render(<ResumenAdmin tarjetas={tarjetas} finanzas={finanzas} contador={contador} />);

    for (const etiqueta of [
      'Ventas facturadas',
      'Ventas en camino',
      'Cotizaciones ganadas',
      'Ganancia del periodo',
    ]) {
      expect(screen.getByText(etiqueta)).toBeTruthy();
    }
    expect(screen.queryByText('Pipeline activo')).toBeNull();
    expect(screen.queryByText('Utilidad neta acumulada')).toBeNull();
  });

  it('agrupa los detalles en tres áreas y omite métricas ya visibles en otras secciones', () => {
    render(<ResumenAdmin tarjetas={tarjetas} finanzas={finanzas} contador={contador} />);

    for (const etiqueta of [
      'Comercial', 'Operación', 'Finanzas',
      'Ventas sin impuestos', 'Trabajos internos', 'Por cobrar', 'Por pagar',
      'Dinero que entró y salió',
    ]) {
      expect(screen.getByText(etiqueta)).toBeTruthy();
    }
    expect(screen.queryByTestId('kpi-margen-promedio')).toBeNull();
    expect(screen.queryByTestId('kpi-ordenes-en-riesgo-produccion')).toBeNull();
    expect(screen.queryByTestId('kpi-seguimientos-equipo')).toBeNull();
  });

  it('conserva los identificadores de las cifras que antes estaban en tarjetas sueltas', () => {
    render(<ResumenAdmin tarjetas={tarjetas} finanzas={finanzas} contador={contador} />);

    for (const id of [
      'ventas-total-facturado', 'pipeline-activo', 'conversion-pipeline', 'utilidad-neta',
      'ar-pendiente-contador', 'ar-vencido-contador', 'cxp-pendiente-contador', 'gastos-periodo',
      'flujo-neto-contador',
    ]) {
      expect(screen.getByTestId(`kpi-${id}`)).toBeTruthy();
    }
  });

  it('usa el bloque financiero si la tarjeta equivalente no viene en la respuesta', () => {
    const sinTarjetasContador = tarjetas.filter((item) => item.id !== 'flujo-neto-contador');
    render(<ResumenAdmin tarjetas={sinTarjetasContador} finanzas={finanzas} contador={contador} />);

    expect(screen.getByTestId('kpi-flujo-neto-contador').textContent).toContain('1,169.60');
  });
});

describe('textoCambio — sin símbolos técnicos', () => {
  it('explica la comparación con palabras', () => {
    expect(textoCambio(tarjeta('x', 10, 'cantidad', 25, 'subio'))).toBe(
      'Subió 25.00% frente al periodo anterior',
    );
    expect(textoCambio(tarjeta('x', 10, 'cantidad', null, 'neutro'))).toBe(
      'Todavía no hay comparación',
    );
    expect(textoCambio(tarjeta('x', 10, 'cantidad', 0, 'neutro'))).toBe('Sin cambio');
  });
});
