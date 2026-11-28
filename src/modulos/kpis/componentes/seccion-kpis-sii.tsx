import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { formatearMoneda } from '@/compartido/utilidades/formatear';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { obtenerKpisSiiServicio } from '@/modulos/kpis/servicios/obtener-kpis';
import {
  areasKpisVisibles,
  ETIQUETA_AREA_KPIS,
  type AreaKpis,
  type KpisSii,
} from '@/modulos/kpis/tipos/indice';

type MetricaKpi = { etiqueta: string; valor: string; testid: string };

const porcentaje = (valor: number | null): string =>
  valor === null ? 'No calculable' : `${valor.toFixed(2)} %`;
const numero = (valor: number): string => valor.toLocaleString('es-MX', { maximumFractionDigits: 2 });

function metricasPorArea(area: AreaKpis, kpis: KpisSii): MetricaKpi[] {
  switch (area) {
    case 'ventas':
      return [
        { etiqueta: 'Vendido sin impuestos', valor: formatearMoneda(kpis.ventas.vendidoMxn, 'MXN'), testid: 'kpi-vendido' },
        { etiqueta: 'Propuestas aceptadas', valor: porcentaje(kpis.ventas.tasaCierrePorcentaje), testid: 'kpi-tasa-cierre' },
        { etiqueta: 'Propuestas en camino', valor: numero(kpis.ventas.propuestasEnSeguimiento), testid: 'kpi-seguimiento' },
      ];
    case 'produccion':
      return [
        { etiqueta: 'Horas reales', valor: numero(kpis.produccion.horasReales), testid: 'kpi-horas-reales' },
        { etiqueta: 'Horas planeadas', valor: numero(kpis.produccion.horasEstimadas), testid: 'kpi-horas-estimadas' },
        { etiqueta: 'Uso de máquinas (estimado)', valor: porcentaje(kpis.produccion.utilizacionPorcentaje), testid: 'kpi-utilizacion' },
        { etiqueta: 'Órdenes en proceso (estimado)', valor: numero(kpis.produccion.wipOrdenes), testid: 'kpi-wip' },
        { etiqueta: 'Costo en proceso (estimado)', valor: formatearMoneda(kpis.produccion.wipCostoEstimadoMxn, 'MXN'), testid: 'kpi-wip-costo' },
        { etiqueta: 'Piezas terminadas', valor: numero(kpis.produccion.piezasProducidas), testid: 'kpi-piezas' },
      ];
    case 'calidad':
      return [
        { etiqueta: 'Retrabajos', valor: numero(kpis.calidad.retrabajos), testid: 'kpi-retrabajos' },
        { etiqueta: 'Mermas (estimado)', valor: numero(kpis.calidad.scrap), testid: 'kpi-scrap' },
        { etiqueta: 'Problemas de calidad', valor: numero(kpis.calidad.noConformidades), testid: 'kpi-no-conformidades' },
      ];
    case 'rentabilidad':
      return [
        { etiqueta: 'Ganancia estimada', valor: porcentaje(kpis.rentabilidad.margenEstimadoPorcentaje), testid: 'kpi-margen-estimado' },
        { etiqueta: 'Ganancia real (por cobrar)', valor: porcentaje(kpis.rentabilidad.margenRealPorcentaje), testid: 'kpi-margen-real' },
        { etiqueta: 'Ventas contabilizadas', valor: formatearMoneda(kpis.rentabilidad.ventaNetaMxn, 'MXN'), testid: 'kpi-venta-neta' },
        { etiqueta: 'Ganancia', valor: formatearMoneda(kpis.rentabilidad.utilidadNetaMxn, 'MXN'), testid: 'kpi-utilidad' },
      ];
    case 'cobranza':
      return [
        { etiqueta: 'Cobrado', valor: formatearMoneda(kpis.cobranza.cobrosPeriodoMxn, 'MXN'), testid: 'kpi-cobros' },
        { etiqueta: 'Vencido hasta 30 días', valor: formatearMoneda(kpis.cobranza.aging.dias0a30, 'MXN'), testid: 'kpi-aging-0-30' },
        { etiqueta: 'Vencido de 31 a 60 días', valor: formatearMoneda(kpis.cobranza.aging.dias31a60, 'MXN'), testid: 'kpi-aging-31-60' },
        { etiqueta: 'Vencido de 61 a 90 días', valor: formatearMoneda(kpis.cobranza.aging.dias61a90, 'MXN'), testid: 'kpi-aging-61-90' },
        { etiqueta: 'Vencido más de 90 días', valor: formatearMoneda(kpis.cobranza.aging.dias90mas, 'MXN'), testid: 'kpi-aging-90-mas' },
        { etiqueta: 'Promesas: al día / cumplidas / vencidas',
          valor: `${kpis.cobranza.promesas.vigentes} / ${kpis.cobranza.promesas.cumplidas} / ${kpis.cobranza.promesas.vencidas}`,
          testid: 'kpi-promesas' },
      ];
    default:
      return [];
  }
}

/**
 * SII-B9: sección “KPIs” del dashboard con el diccionario §9.3 filtrado por
 * permiso del área (producción/calidad, ventas y finanzas) y TI aparte en las
 * fórmulas del RPC. D5-A: utilización, WIP y scrap se presentan como
 * estimaciones operativas del MVP, no como cifras contables exactas.
 */
export async function SeccionKpisSii() {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return null;

  const [verClientes, verPipeline, verProduccion, verPlaneacion, verFinanzas, verCalidad] =
    await Promise.all([
      can(usuario, 'ver_clientes'),
      can(usuario, 'ver_pipeline_equipo'),
      can(usuario, 'gestionar_produccion'),
      can(usuario, 'ver_planeacion'),
      can(usuario, 'ver_finanzas'),
      can(usuario, 'gestionar_produccion'),
    ]);

  const areas = areasKpisVisibles({
    verVentas: verClientes || verPipeline,
    verProduccion: verProduccion || verPlaneacion,
    verCalidad,
    verFinanzas,
  });
  if (areas.length === 0) return null;

  const ahora = new Date();
  const inicio = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1));
  const fin = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() + 1, 1));
  const kpis = await obtenerKpisSiiServicio(crearClienteSupabaseAdmin(), {
    inicio: inicio.toISOString(),
    fin: fin.toISOString(),
    actorId: usuario.id,
  }).catch(() => null);
  if (!kpis) return null;

  return (
    <section aria-labelledby="titulo-kpis" className="flex flex-col gap-3" data-testid="seccion-kpis">
      <div>
        <h2 id="titulo-kpis" className="text-lg font-semibold">KPIs del mes</h2>
        <p className="text-sm text-texto-secundario">
          Lo que pasó en el mes en curso. Vender, producir y cobrar son cosas distintas.
        </p>
        <p className="text-xs text-texto-secundario">
          Algunas cifras son estimadas; el detalle completo está en cada módulo.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {areas.map((area) => (
          <article key={area} data-testid={`kpi-${area}`}
            className="rounded-lg border border-borde bg-superficie p-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-texto-secundario">
              {ETIQUETA_AREA_KPIS[area]}
            </h3>
            <dl className="mt-2 grid gap-1.5">
              {metricasPorArea(area, kpis).map((metrica) => (
                <div key={metrica.testid} className="flex items-baseline justify-between gap-3 text-sm">
                  <dt className="text-texto-secundario">{metrica.etiqueta}</dt>
                  <dd className="tabular-nums font-semibold" data-testid={metrica.testid}>{metrica.valor}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}
