import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import { obtenerDashboardPorRol } from '@/modulos/dashboard/servicios/dashboard-servicio';
import type { FiltroPeriodoDashboard } from '@/modulos/dashboard/tipos/indice';

const filtro: FiltroPeriodoDashboard = {
  fechaInicio: '2026-11-01T00:00:00.000Z',
  fechaFin: '2026-12-01T00:00:00.000Z',
  periodoTipo: 'mes_actual',
};

const periodo = {
  inicio: '2026-11-01T00:00:00.000Z',
  fin: '2026-12-01T00:00:00.000Z',
  anteriorInicio: '2026-10-02T00:00:00.000Z',
  anteriorFin: '2026-11-01T00:00:00.000Z',
};

const ordenes = {
  activas: 2,
  completadas: 1,
  aprobacionesPendientes: 1,
  atrasadas: 0,
  enRiesgo: 0,
};

const finanzas = {
  arPendiente: 1200,
  arVencido: 300,
  cxpPendiente: 800,
  gastosTotal: 50,
  costosReconocidosMxn: 100,
  gastosIncluidosEnRubrosMxn: 0,
  utilidadNetaAcumulada: 400,
  margenPromedioPorcentaje: 33.3333,
};

const pipelinePorEtapa = {
  prospecto: 1,
  contactado: 2,
  cotizado: 3,
  negociacion: 4,
  ganada: 5,
  perdida: 6,
};

const metricasEjecutivas = {
  version: 1,
  periodo,
  actual: {
    ventas: { totalFacturado: 1000, totalCotizado: 2000, porcentajeConversion: 50 },
    ordenes,
    finanzas,
  },
  anterior: {
    ventas: { totalFacturado: 800, totalCotizado: 1500, porcentajeConversion: 40 },
    ordenes,
    finanzas,
  },
  generadoEn: '2026-12-01T00:00:00.000Z',
};

const costoTi = {
  actual: {
    costoMaterialesMxn: 100,
    costoManoObraMxn: 200,
    costoGastosMxn: 50,
    costoTotalMxn: 350,
    ordenesInternas: 2,
  },
  anterior: {
    costoMaterialesMxn: 10,
    costoManoObraMxn: 20,
    costoGastosMxn: 5,
    costoTotalMxn: 35,
    ordenesInternas: 1,
  },
};

const metricasVendedor = {
  version: 1,
  usuarioId: 'usuario-vendedor',
  periodo,
  actual: {
    pipelinePorEtapa,
    cotizacionesSinSeguimiento: 3,
    metaMensual: { metaMxn: 1000, realMxn: 500, porcentajeCumplimiento: 50 },
    comisionAcumuladaMxn: 10,
  },
  anterior: {
    pipelinePorEtapa,
    cotizacionesSinSeguimiento: 4,
    metaMensual: { metaMxn: null, realMxn: 400, porcentajeCumplimiento: 0 },
    comisionAcumuladaMxn: null,
  },
  generadoEn: '2026-12-01T00:00:00.000Z',
};

const metricasEquipo = {
  version: 1,
  periodo,
  actual: { pipelinePorEtapa, cotizacionesSinSeguimiento: 3, ordenes },
  anterior: { pipelinePorEtapa, cotizacionesSinSeguimiento: 4, ordenes },
  generadoEn: '2026-12-01T00:00:00.000Z',
};

const metricasContador = {
  version: 1,
  periodo,
  actual: {
    cobranza: { cobradoMxn: 500, arPendienteMxn: 1200, arVencidoMxn: 300 },
    aging: {
      corrienteMxn: 100,
      unoTreintaMxn: 100,
      treintaSesentaMxn: 50,
      sesentaNoventaMxn: 25,
      mayorNoventaMxn: 25,
    },
    cxp: { pendienteMxn: 800, porVencerMxn: 500, vencidoMxn: 300 },
    flujoCaja: { entradasMxn: 500, salidasMxn: 200, netoMxn: 300 },
  },
  anterior: {
    cobranza: { cobradoMxn: 400, arPendienteMxn: 900, arVencidoMxn: 200 },
    aging: {
      corrienteMxn: 50,
      unoTreintaMxn: 50,
      treintaSesentaMxn: 50,
      sesentaNoventaMxn: 25,
      mayorNoventaMxn: 25,
    },
    cxp: { pendienteMxn: 600, porVencerMxn: 400, vencidoMxn: 200 },
    flujoCaja: { entradasMxn: 400, salidasMxn: 100, netoMxn: 300 },
  },
  generadoEn: '2026-12-01T00:00:00.000Z',
};

function clienteFalso(respuesta: Record<string, unknown>) {
  const rpc = vi.fn(async () => ({ data: respuesta, error: null }));
  return { cliente: { rpc } as unknown as SupabaseClient<Database>, rpc };
}

describe('obtenerDashboardPorRol con la RPC consolidada', () => {
  it('admin con todos los permisos pide una sola vez y conserva la tarjeta de costo TI', async () => {
    const { cliente, rpc } = clienteFalso({
      ejecutivas: metricasEjecutivas,
      costoTi,
      equipo: metricasEquipo,
      contador: metricasContador,
    });

    const resultado = await obtenerDashboardPorRol(
      'usuario-admin',
      'admin',
      ['ver_pipeline_equipo', 'ver_finanzas'],
      filtro,
      cliente,
    );

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('obtener_dashboard_consolidado', {
      p_fecha_inicio: filtro.fechaInicio,
      p_fecha_fin: filtro.fechaFin,
      p_usuario_id: null,
      p_secciones: ['ejecutivas', 'costoTi', 'equipo', 'contador'],
    });
    expect(resultado.ejecutivas?.costoTi?.actual.costoTotalMxn).toBe(350);
    expect(resultado.tarjetas.map((tarjeta) => tarjeta.id)).toEqual(
      expect.arrayContaining(['costo-ti-periodo', 'pipeline-equipo', 'ar-pendiente-contador']),
    );
    expect(resultado.equipo?.actual.ordenes.activas).toBe(2);
    expect(resultado.contador?.actual.cobranza.arVencidoMxn).toBe(300);
    expect(Object.keys(resultado)).not.toContain(undefined);
  });

  it('admin pide todas las secciones aunque la lista de permisos venga vacía', async () => {
    const { cliente, rpc } = clienteFalso({
      ejecutivas: metricasEjecutivas,
      costoTi,
      equipo: metricasEquipo,
      contador: metricasContador,
    });

    const resultado = await obtenerDashboardPorRol('usuario-admin', 'admin', [], filtro, cliente);

    expect(rpc).toHaveBeenCalledWith(
      'obtener_dashboard_consolidado',
      expect.objectContaining({ p_secciones: ['ejecutivas', 'costoTi', 'equipo', 'contador'] }),
    );
    expect(resultado).toHaveProperty('equipo');
    expect(resultado).toHaveProperty('contador');
  });

  it('admin tolera que el costo TI no venga en la respuesta', async () => {
    const { cliente } = clienteFalso({
      ejecutivas: metricasEjecutivas,
      equipo: metricasEquipo,
      contador: metricasContador,
    });

    const resultado = await obtenerDashboardPorRol('usuario-admin', 'admin', [], filtro, cliente);

    expect(resultado.ejecutivas?.costoTi).toBeUndefined();
    const costoTiTarjeta = resultado.tarjetas.find((tarjeta) => tarjeta.id === 'costo-ti-periodo');
    expect(costoTiTarjeta?.valor).toBe('—');
  });

  it('un costo TI con forma inválida se degrada y no tumba el dashboard', async () => {
    const { cliente } = clienteFalso({
      ejecutivas: metricasEjecutivas,
      costoTi: { actual: { costoTotalMxn: 'no-es-numero' } },
      equipo: metricasEquipo,
      contador: metricasContador,
    });

    const resultado = await obtenerDashboardPorRol('usuario-admin', 'admin', [], filtro, cliente);

    expect(resultado.ejecutivas?.costoTi).toBeUndefined();
    const costoTiTarjeta = resultado.tarjetas.find((tarjeta) => tarjeta.id === 'costo-ti-periodo');
    expect(costoTiTarjeta?.valor).toBe('—');
  });

  it('vendedor pide solo su sección con su usuario', async () => {
    const { cliente, rpc } = clienteFalso({ vendedor: metricasVendedor });

    const resultado = await obtenerDashboardPorRol(
      'usuario-vendedor',
      'vendedor',
      ['ver_clientes'],
      filtro,
      cliente,
    );

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('obtener_dashboard_consolidado', {
      p_fecha_inicio: filtro.fechaInicio,
      p_fecha_fin: filtro.fechaFin,
      p_usuario_id: 'usuario-vendedor',
      p_secciones: ['vendedor'],
    });
    expect(resultado.vendedor?.actual.cotizacionesSinSeguimiento).toBe(3);
    expect(resultado).not.toHaveProperty('ejecutivas');
    expect(resultado).not.toHaveProperty('contador');
  });

  it('contador pide contador y costo TI, y conserva su tarjeta', async () => {
    const { cliente, rpc } = clienteFalso({ contador: metricasContador, costoTi });

    const resultado = await obtenerDashboardPorRol(
      'usuario-contador',
      'contador',
      ['ver_finanzas'],
      filtro,
      cliente,
    );

    expect(rpc).toHaveBeenCalledWith(
      'obtener_dashboard_consolidado',
      expect.objectContaining({ p_secciones: ['contador', 'costoTi'] }),
    );
    expect(resultado.tarjetas.map((tarjeta) => tarjeta.id)).toContain('costo-ti-periodo-contador');
    expect(resultado.contador?.actual.cxp.vencidoMxn).toBe(300);
  });

  it('gerente pide solo equipo y calcula producción', async () => {
    const { cliente, rpc } = clienteFalso({ equipo: metricasEquipo });

    const resultado = await obtenerDashboardPorRol(
      'usuario-gerente',
      'gerente',
      ['ver_pipeline_equipo'],
      filtro,
      cliente,
    );

    expect(rpc).toHaveBeenCalledWith(
      'obtener_dashboard_consolidado',
      expect.objectContaining({ p_secciones: ['equipo'] }),
    );
    expect(resultado.produccion?.activas).toBe(2);
    expect(resultado).not.toHaveProperty('contador');
  });

  it('operador sigue redirigiendo sin llamar a Supabase', async () => {
    const { cliente, rpc } = clienteFalso({});

    const resultado = await obtenerDashboardPorRol('usuario-operador', 'operador', [], filtro, cliente);

    expect(rpc).not.toHaveBeenCalled();
    expect(resultado.redireccion).toBe('/produccion');
  });

  it('propaga el error de la RPC consolidada', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: 'sin_permiso' } }));
    const cliente = { rpc } as unknown as SupabaseClient<Database>;

    await expect(
      obtenerDashboardPorRol('usuario-admin', 'admin', [], filtro, cliente),
    ).rejects.toThrow('sin_permiso');
  });
});
