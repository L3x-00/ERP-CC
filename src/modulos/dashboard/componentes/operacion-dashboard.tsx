'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usarTiendaDashboard } from '@/estado/uso-tienda-dashboard';
import { cambiarPeriodoDashboard, obtenerMetricasInicioAccion } from '@/modulos/dashboard/acciones/indice';
import { CLAVE_DASHBOARD } from '@/modulos/dashboard/componentes/claves-consulta';
import { FiltroPeriodoGlobal } from '@/modulos/dashboard/componentes/filtro-periodo-global';
import { SeccionFinanciera } from '@/modulos/dashboard/componentes/seccion-financiera';
import { SeccionGastoCategoria } from '@/modulos/dashboard/componentes/seccion-gasto-categoria';
import { SeccionProduccionAlertas } from '@/modulos/dashboard/componentes/seccion-produccion-alertas';
import { SeccionVentasPipeline } from '@/modulos/dashboard/componentes/seccion-ventas-pipeline';
import { SincronizadorDashboardRealtime } from '@/modulos/dashboard/componentes/sincronizador-dashboard-realtime';
import { WidgetMetricaKPI } from '@/modulos/dashboard/componentes/widget-metrica-kpi';
import { FechaHoraDashboard } from '@/modulos/dashboard/componentes/fecha-hora-dashboard';
import { ResumenAdmin } from '@/modulos/dashboard/componentes/resumen-admin';
import { PanelDesplegable } from '@/compartido/componentes/diseno/panel-desplegable';
import { Button } from '@/compartido/componentes/ui/button';
import type { DashboardConsolidado, FiltroPeriodoDashboard } from '@/modulos/dashboard/tipos/indice';

export function OperacionDashboard({ datosIniciales }: { datosIniciales: DashboardConsolidado }) {
  const filtro = usarTiendaDashboard((estado) => estado.filtroActivo);
  const establecerFiltro = usarTiendaDashboard((estado) => estado.establecerFiltro);
  const establecerError = usarTiendaDashboard((estado) => estado.establecerError);
  const revision = usarTiendaDashboard((estado) => estado.revisionDashboard);

  useEffect(() => {
    establecerFiltro(datosIniciales.filtro);
  }, [datosIniciales, establecerFiltro]);

  const consulta = useQuery({
    queryKey: [...CLAVE_DASHBOARD, filtro, revision],
    queryFn: async (): Promise<DashboardConsolidado> => {
      const respuesta = revision === 0 && filtro.fechaInicio === datosIniciales.filtro.fechaInicio
        ? await obtenerMetricasInicioAccion(filtro)
        : await cambiarPeriodoDashboard(filtro);
      if (!respuesta.exito || !respuesta.datos) throw new Error(respuesta.exito ? 'Métricas ausentes' : respuesta.error);
      return respuesta.datos;
    },
    initialData: datosIniciales,
    staleTime: 0,
  });

  useEffect(() => {
    if (consulta.error) establecerError('No se pudieron actualizar las métricas');
  }, [consulta.error, establecerError]);

  const datos = consulta.data ?? datosIniciales;
  const tarjetas = useMemo(() => datos.tarjetas, [datos.tarjetas]);
  const cambiarFiltro = (nuevoFiltro: FiltroPeriodoDashboard): void => establecerFiltro(nuevoFiltro);

  if (datos.redireccion) return <p>Redirigiendo a Producción…</p>;

  const ejecutivas = datos.ejecutivas;

  // Los permisos ya vienen resueltos del servidor. La vista de administración
  // usa un resumen único: las mismas cifras no se repiten en tres bloques.
  const seccionesAdmin: ReactNode[] = [];
  if (datos.produccion) {
    seccionesAdmin.push(<SeccionProduccionAlertas key="produccion" ordenes={datos.produccion} />);
  }
  if (datos.equipo) {
    seccionesAdmin.push(
      <SeccionVentasPipeline
        key="equipo"
        pipeline={datos.equipo.actual.pipelinePorEtapa}
        cotizacionesSinSeguimiento={datos.equipo.actual.cotizacionesSinSeguimiento}
        titulo="Pipeline del equipo"
        identificador="pipeline-equipo"
      />,
    );
  }
  if (datos.contador) {
    seccionesAdmin.push(
      <SeccionFinanciera
        key="antiguedad"
        contador={datos.contador.actual}
        titulo="Antigüedad de cartera"
        identificador="contador"
        soloAging
      />,
    );
  }

  // El resto de roles conserva su vista por rol y permisos.
  const secciones: ReactNode[] = [];
  if (datos.produccion) {
    secciones.push(<SeccionProduccionAlertas key="produccion" ordenes={datos.produccion} />);
  }
  if (datos.ejecutivas) {
    secciones.push(
      <SeccionFinanciera key="finanzas" finanzas={datos.ejecutivas.actual.finanzas} />,
    );
  }
  if (datos.contador) {
    if (datos.ejecutivas) {
      secciones.push(
        <SeccionFinanciera
          key="antiguedad"
          contador={datos.contador.actual}
          titulo="Antigüedad de cartera"
          identificador="contador"
          soloAging
        />,
      );
    } else {
      secciones.push(
        <SeccionFinanciera
          key="contador"
          contador={datos.contador.actual}
          titulo="CxC, CxP y flujo de caja"
          identificador="contador"
          soloItems
        />,
        <SeccionFinanciera
          key="contador-antiguedad"
          contador={datos.contador.actual}
          titulo="Antigüedad de cartera"
          identificador="contador-aging"
          soloAging
        />,
      );
    }
  }
  if (datos.vendedor) {
    secciones.push(
      <SeccionVentasPipeline
        key="mi-pipeline"
        pipeline={datos.vendedor.actual.pipelinePorEtapa}
        cotizacionesSinSeguimiento={datos.vendedor.actual.cotizacionesSinSeguimiento}
        titulo="Mi pipeline"
        identificador="mi-pipeline"
      />,
    );
  }
  if (datos.equipo) {
    secciones.push(
      <SeccionVentasPipeline
        key="equipo"
        pipeline={datos.equipo.actual.pipelinePorEtapa}
        cotizacionesSinSeguimiento={datos.equipo.actual.cotizacionesSinSeguimiento}
        titulo="Pipeline del equipo"
        identificador="pipeline-equipo"
      />,
    );
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5" data-testid="pagina-dashboard">
      <SincronizadorDashboardRealtime />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dashboard operativo</h1>
          <p className="text-sm text-texto-secundario">Así va tu negocio hoy, de un vistazo.</p>
        </div>
        <FechaHoraDashboard />
      </header>
      <FiltroPeriodoGlobal filtro={filtro} onChange={cambiarFiltro} disabled={consulta.isFetching} />
      {consulta.isFetching ? <p role="status" className="text-xs text-texto-secundario">Actualizando indicadores…</p> : null}
      {consulta.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-peligro/30 bg-peligro-suave px-4 py-3 text-sm text-peligro-texto"
        >
          <span>No se pudieron actualizar las métricas. Vuelve a intentarlo.</span>
          <Button variante="contorno" tamano="sm" onClick={() => void consulta.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {ejecutivas ? (
        <>
          <ResumenAdmin
            tarjetas={tarjetas}
            finanzas={ejecutivas.actual.finanzas}
            contador={datos.contador?.actual}
          />
          {seccionesAdmin.length > 0 ? (
            <div
              data-testid="rejilla-secciones-dashboard"
              className="grid gap-5 md:grid-cols-2 xl:grid-cols-3"
            >
              {seccionesAdmin}
            </div>
          ) : null}
          {datos.distribucionGasto && datos.distribucionGasto.length > 0 ? (
            <PanelDesplegable
              titulo="Detalle de gastos"
              descripcion="En qué se gastó el dinero del periodo."
              resumen={`${datos.distribucionGasto.length} categorías`}
            >
              <SeccionGastoCategoria distribucion={datos.distribucionGasto} />
            </PanelDesplegable>
          ) : null}
        </>
      ) : (
        <>
          <section aria-label="Indicadores clave" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">{tarjetas.map((item) => <WidgetMetricaKPI key={item.id} tarjeta={item} />)}</section>
          {secciones.length > 0 ? (
            <div
              data-testid="rejilla-secciones-dashboard"
              className={secciones.length === 1 ? 'grid gap-5' : 'grid gap-5 lg:grid-cols-2'}
            >
              {secciones}
            </div>
          ) : null}
          {datos.distribucionGasto && datos.distribucionGasto.length > 0 ? (
            <SeccionGastoCategoria distribucion={datos.distribucionGasto} />
          ) : null}
        </>
      )}
    </div>
  );
}
