import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import type { RolUsuario } from '@/modulos/autenticacion/tipos/indice';
import {
  mapearCostoTiPeriodo,
  mapearMetricasContador,
  mapearMetricasEjecutivas,
  mapearMetricasPipelineEquipo,
  mapearMetricasVendedor,
  type CostoTiComparativoDashboard,
  type DashboardConsolidado,
  type FiltroPeriodoDashboard,
  type MetricasContador,
  type MetricasEjecutivas,
  type MetricasPipelineEquipo,
  type MetricasVendedor,
  type ResumenOrdenesDashboard,
  type TarjetaMetrica,
  type UnidadTarjetaMetrica,
} from '@/modulos/dashboard/tipos/indice';
import {
  calcularVariacionPorcentaje,
  type ResultadoVariacionPorcentaje,
} from '@/modulos/dashboard/servicios/calculo-tendencias';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

type ClienteDashboard = SupabaseClient<Database>;

function tienePermiso(rol: string, permisos: readonly string[], permiso: string): boolean {
  return rol === 'admin' || permisos.includes(permiso);
}

function numeroSeguro(valor: number | null): number {
  return valor !== null && Number.isFinite(valor) ? valor : 0;
}

function tarjeta(
  id: string,
  titulo: string,
  actual: number | null,
  anterior: number | null,
  unidad: UnidadTarjetaMetrica,
  descripcion?: string,
): TarjetaMetrica {
  const actualSeguro = numeroSeguro(actual);
  // A03/A04: un periodo (actual o anterior) puede venir como "no calculable".
  // Tratar ese `null` como 0 produciría una variación falsa (±100% contra una
  // base inexistente), así que la tarjeta se emite sin comparación: la UI ya
  // pinta "Sin comparación disponible" con `variacionPorcentaje === null`.
  const comparable = actual !== null && anterior !== null;
  const variacion: ResultadoVariacionPorcentaje | null = comparable
    ? calcularVariacionPorcentaje(actualSeguro, numeroSeguro(anterior))
    : null;
  return {
    id,
    titulo,
    valor: actual === null ? '—' : actualSeguro,
    unidad,
    variacionPorcentaje: variacion === null ? null : variacion.porcentaje,
    tendencia: variacion === null ? 'neutro' : variacion.tendencia,
    ...(descripcion ? { descripcion } : {}),
  };
}

function argumentosPeriodo(filtro: FiltroPeriodoDashboard): {
  p_fecha_inicio: string;
  p_fecha_fin: string;
} {
  return { p_fecha_inicio: filtro.fechaInicio, p_fecha_fin: filtro.fechaFin };
}

/**
 * Secciones que puede componer `obtener_dashboard_consolidado`. El servicio
 * pide solo las que el rol tiene autorizadas; la función no conoce el rol.
 */
type SeccionDashboardConsolidado = 'ejecutivas' | 'costoTi' | 'equipo' | 'contador' | 'vendedor';

type RespuestaConsolidada = Record<string, unknown>;

async function obtenerConsolidado(
  cliente: ClienteDashboard,
  filtro: FiltroPeriodoDashboard,
  usuarioId: string,
  secciones: readonly SeccionDashboardConsolidado[],
): Promise<RespuestaConsolidada> {
  const { data, error } = await cliente.rpc('obtener_dashboard_consolidado', {
    ...argumentosPeriodo(filtro),
    p_usuario_id: secciones.includes('vendedor') ? usuarioId : null,
    p_secciones: [...secciones],
  });
  if (error || data === null) throw new Error(error?.message ?? 'Métricas del dashboard ausentes');
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Respuesta consolidada inválida');
  }
  return data as RespuestaConsolidada;
}

/**
 * OBS-29/TI: el costo de trabajos internos es aditivo. La función consolidada
 * omite la clave si esa sección falla, así que su ausencia no tumba el
 * dashboard. Un JSON con forma inesperada tampoco: se degrada a `null` como
 * hacía el `try/catch` anterior.
 */
function obtenerCostoTiTolerante(valor: unknown): CostoTiComparativoDashboard | null {
  if (valor === undefined) return null;
  try {
    return mapearCostoTiPeriodo(valor);
  } catch {
    return null;
  }
}

/** Meta de referencia de conversión de pipeline (DAS-05); no es un dato del RPC. */
const META_CONVERSION_PIPELINE = 80;

export function tarjetasEjecutivas(metricas: MetricasEjecutivas): TarjetaMetrica[] {
  return [
    tarjeta('ventas-total-facturado', 'Ventas facturadas', metricas.actual.ventas.totalFacturado, metricas.anterior.ventas.totalFacturado, 'moneda', 'Importe facturado con IVA, convertido a MXN'),
    // A03: la venta neta es la base del margen; sale "—" cuando alguna cuenta
    // del periodo no tiene desglose histórico de IVA.
    tarjeta('ventas-netas', 'Ventas netas (sin IVA)', metricas.actual.ventas.ventaNetaMxn, metricas.anterior.ventas.ventaNetaMxn, 'moneda', metricas.actual.ventas.cuentasSinDesglose > 0 ? `${metricas.actual.ventas.cuentasSinDesglose} cuenta(s) sin desglose de IVA: no calculable` : 'Base gravable histórica en MXN'),
    tarjeta('pipeline-activo', 'Pipeline activo (cotizado)', metricas.actual.ventas.totalCotizado, metricas.anterior.ventas.totalCotizado, 'moneda', 'Importe cotizado del periodo en MXN'),
    tarjeta('conversion-pipeline', 'Conversión de pipeline', metricas.actual.ventas.porcentajeConversion, metricas.anterior.ventas.porcentajeConversion, 'porcentaje', `Aprobadas/total · meta de referencia ${META_CONVERSION_PIPELINE}%`),
    tarjeta('tiempo-respuesta-cotizacion', 'Tiempo de respuesta', metricas.actual.ventas.tiempoRespuestaHorasPromedio, metricas.anterior.ventas.tiempoRespuestaHorasPromedio, 'cantidad', 'Horas promedio hasta enviar la cotización'),
    tarjeta('respondidas-24h', 'Respondidas ≤24 h', metricas.actual.ventas.porcentajeRespondidas24h, metricas.anterior.ventas.porcentajeRespondidas24h, 'porcentaje', 'Cotizaciones enviadas dentro de 24 h'),
    tarjeta('ordenes-activas', 'Órdenes activas', metricas.actual.ordenes.activas, metricas.anterior.ordenes.activas, 'cantidad'),
    tarjeta('ordenes-internas-ti', 'Órdenes internas (TI)', metricas.actual.ordenes.internas, metricas.anterior.ordenes.internas, 'cantidad', 'Trabajos internos del periodo; no son ventas a clientes'),
    tarjeta('costo-ti-periodo', 'Costo de producción TI', metricas.costoTi?.actual.costoTotalMxn ?? null, metricas.costoTi?.anterior.costoTotalMxn ?? null, 'moneda', 'Materiales, mano de obra y gastos directos de los trabajos internos del periodo'),
    tarjeta('ordenes-atrasadas', 'Órdenes atrasadas', metricas.actual.ordenes.atrasadas, metricas.anterior.ordenes.atrasadas, 'cantidad'),
    tarjeta('gastos-periodo', 'Gastos del periodo', metricas.actual.finanzas.gastosTotal, metricas.anterior.finanzas.gastosTotal, 'moneda', 'Gastos no cancelados del periodo en MXN (desembolso, no costo de producción)'),
    // A04: costo reconocido = material + mano de obra + gastos que no duplican
    // esos rubros. Es la cifra que resta a la venta neta.
    tarjeta('costos-reconocidos', 'Costo de producción del periodo', metricas.actual.finanzas.costosReconocidosMxn, metricas.anterior.finanzas.costosReconocidosMxn, 'moneda', metricas.actual.finanzas.gastosIncluidosEnRubrosMxn > 0 ? 'Excluye gastos de orden de materia prima/nómina ya contados en material y mano de obra' : 'Material consumido, mano de obra y gastos directos en MXN'),
    tarjeta('utilidad-neta', 'Utilidad neta acumulada', metricas.actual.finanzas.utilidadNetaAcumulada, metricas.anterior.finanzas.utilidadNetaAcumulada, 'moneda', 'Venta neta sin IVA menos costo de producción del periodo, en MXN'),
    tarjeta('margen-promedio', 'Margen promedio', metricas.actual.finanzas.margenPromedioPorcentaje, metricas.anterior.finanzas.margenPromedioPorcentaje, 'porcentaje'),
  ];
}

function tarjetasVendedor(metricas: MetricasVendedor): TarjetaMetrica[] {
  return [
    tarjeta('meta-mensual', 'Cumplimiento de meta', metricas.actual.metaMensual.porcentajeCumplimiento, metricas.anterior.metaMensual.porcentajeCumplimiento, 'porcentaje'),
    tarjeta('seguimientos-pendientes', 'Cotizaciones sin seguimiento', metricas.actual.cotizacionesSinSeguimiento, metricas.anterior.cotizacionesSinSeguimiento, 'cantidad'),
    tarjeta('comision-acumulada', 'Comisión acumulada', metricas.actual.comisionAcumuladaMxn, metricas.anterior.comisionAcumuladaMxn, 'moneda', 'Calculada sobre facturación en MXN'),
  ];
}

function tarjetasEquipo(metricas: MetricasPipelineEquipo): TarjetaMetrica[] {
  return [
    tarjeta('pipeline-equipo', 'Oportunidades del equipo', Object.values(metricas.actual.pipelinePorEtapa).reduce((suma, valor) => suma + valor, 0), Object.values(metricas.anterior.pipelinePorEtapa).reduce((suma, valor) => suma + valor, 0), 'cantidad'),
    tarjeta('seguimientos-equipo', 'Seguimientos del equipo', metricas.actual.cotizacionesSinSeguimiento, metricas.anterior.cotizacionesSinSeguimiento, 'cantidad'),
  ];
}

function tarjetasContador(metricas: MetricasContador): TarjetaMetrica[] {
  return [
    tarjeta('ar-pendiente-contador', 'CxC pendiente', metricas.actual.cobranza.arPendienteMxn, metricas.anterior.cobranza.arPendienteMxn, 'moneda'),
    tarjeta('ar-vencido-contador', 'CxC vencido', metricas.actual.cobranza.arVencidoMxn, metricas.anterior.cobranza.arVencidoMxn, 'moneda'),
    tarjeta('cxp-pendiente-contador', 'CxP pendiente', metricas.actual.cxp.pendienteMxn, metricas.anterior.cxp.pendienteMxn, 'moneda'),
    tarjeta('flujo-neto-contador', 'Flujo neto', metricas.actual.flujoCaja.netoMxn, metricas.anterior.flujoCaja.netoMxn, 'moneda'),
  ];
}

function tarjetasProduccion(actual: ResumenOrdenesDashboard, anterior: ResumenOrdenesDashboard): TarjetaMetrica[] {
  return [
    tarjeta('ordenes-aprobaciones-pendientes', 'Aprobaciones pendientes', actual.aprobacionesPendientes, anterior.aprobacionesPendientes, 'cantidad'),
    tarjeta('ordenes-atrasadas-produccion', 'Órdenes atrasadas', actual.atrasadas, anterior.atrasadas, 'cantidad'),
    tarjeta('ordenes-en-riesgo-produccion', 'Órdenes en riesgo', actual.enRiesgo, anterior.enRiesgo, 'cantidad'),
  ];
}

/**
 * Consolida únicamente las secciones autorizadas. Aunque el RPC ejecutivo
 * pueda devolver finanzas para un gerente, este servicio las descarta antes de
 * construir la respuesta que cruza la frontera hacia el navegador.
 */
export async function obtenerDashboardPorRol(
  usuarioId: string,
  rol: string,
  permisos: readonly string[],
  filtro: FiltroPeriodoDashboard,
  cliente?: ClienteDashboard,
): Promise<DashboardConsolidado> {
  const rolesValidos: readonly RolUsuario[] = ['admin', 'vendedor', 'gerente', 'operador', 'contador'];
  if (!rolesValidos.includes(rol as RolUsuario)) throw new Error('Rol de dashboard inválido');
  if (rol === 'operador') {
    return { rol: 'operador', filtro, tarjetas: [], redireccion: '/produccion' };
  }

  const supabase = cliente ?? crearClienteSupabaseAdmin();
  const base: DashboardConsolidado = {
    rol: rol as RolUsuario,
    filtro,
    tarjetas: [],
  };

  if (rol === 'vendedor') {
    if (!tienePermiso(rol, permisos, 'ver_clientes')) return base;
    const datos = await obtenerConsolidado(supabase, filtro, usuarioId, ['vendedor']);
    const vendedor = mapearMetricasVendedor(datos.vendedor);
    return { ...base, vendedor, tarjetas: tarjetasVendedor(vendedor) };
  }

  if (rol === 'contador') {
    if (!tienePermiso(rol, permisos, 'ver_finanzas')) return base;
    const datos = await obtenerConsolidado(supabase, filtro, usuarioId, ['contador', 'costoTi']);
    const contador = mapearMetricasContador(datos.contador);
    const tarjetas: TarjetaMetrica[] = [...tarjetasContador(contador)];
    const costoTi = obtenerCostoTiTolerante(datos.costoTi);
    if (costoTi) {
      tarjetas.push(
        tarjeta(
          'costo-ti-periodo-contador',
          'Costo de producción TI',
          costoTi.actual.costoTotalMxn,
          costoTi.anterior.costoTotalMxn,
          'moneda',
        ),
      );
    }
    return { ...base, contador, tarjetas };
  }

  if (rol === 'gerente') {
    if (!tienePermiso(rol, permisos, 'ver_pipeline_equipo')) return base;
    const datos = await obtenerConsolidado(supabase, filtro, usuarioId, ['equipo']);
    const equipo = mapearMetricasPipelineEquipo(datos.equipo);
    const produccion = equipo.actual.ordenes;
    return {
      ...base,
      equipo,
      produccion,
      tarjetas: [...tarjetasEquipo(equipo), ...tarjetasProduccion(produccion, equipo.anterior.ordenes)],
    };
  }

  const secciones: SeccionDashboardConsolidado[] = ['ejecutivas', 'costoTi'];
  if (tienePermiso(rol, permisos, 'ver_pipeline_equipo')) secciones.push('equipo');
  if (tienePermiso(rol, permisos, 'ver_finanzas')) secciones.push('contador');
  const datos = await obtenerConsolidado(supabase, filtro, usuarioId, secciones);
  const ejecutivas = mapearMetricasEjecutivas(datos.ejecutivas);
  const costoTi = obtenerCostoTiTolerante(datos.costoTi);
  if (costoTi) ejecutivas.costoTi = costoTi;
  const resultado: DashboardConsolidado = {
    ...base,
    ejecutivas,
    produccion: ejecutivas.actual.ordenes,
    distribucionGasto: ejecutivas.actual.distribucionGastoPorCategoria,
    tarjetas: tarjetasEjecutivas(ejecutivas),
  };
  if (tienePermiso(rol, permisos, 'ver_pipeline_equipo')) {
    const equipo = mapearMetricasPipelineEquipo(datos.equipo);
    resultado.equipo = equipo;
    resultado.tarjetas = [...resultado.tarjetas, ...tarjetasEquipo(equipo)];
  }
  if (tienePermiso(rol, permisos, 'ver_finanzas')) {
    const contador = mapearMetricasContador(datos.contador);
    resultado.contador = contador;
    resultado.tarjetas = [...resultado.tarjetas, ...tarjetasContador(contador)];
  }
  return resultado;
}
