// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/estado/uso-tienda-ordenes', () => ({
  usarTiendaOrdenes: (selector: (estado: Record<string, unknown>) => unknown) => selector({
    filtroMaquina: null,
    filtrosEstado: [],
    establecerFiltroMaquina: vi.fn(),
    alternarFiltroEstado: vi.fn(),
    limpiarFiltros: vi.fn(),
  }),
}));
vi.mock('@/modulos/ordenes/acciones/liberar-orden', () => ({ liberarOrdenAccion: vi.fn() }));

import type { OrdenTabla } from '@/modulos/ordenes/componentes/tabla-ordenes';
import { TablaOrdenes } from '@/modulos/ordenes/componentes/tabla-ordenes';
import { cierreAdministrativoPendiente } from '@/modulos/ordenes/utilidades/cierre-administrativo';

function construirOrden(
  estadoSii: OrdenTabla['estadoSii'],
  cerradaAdminEn: string | null,
): OrdenTabla {
  return {
    id: '00000000-0000-4000-8000-0000000c8403',
    folio: 'OP-008403',
    folioSii: 'O-1126_20',
    folioCotizacionCnc: null,
    estado: 'borrador',
    estadoSii,
    prioridad: 'normal',
    fechaCompromiso: '2099-12-31T18:00:00.000Z',
    actualizadoEn: '2026-10-10T01:00:00.000Z',
    archivadaEn: null,
    esInterna: false,
    idHistorico: null,
    cerradaAdminEn,
    partidas: [
      {
        id: '00000000-0000-4000-8000-0000000c84p3',
        codigoPieza: 'P-03',
        descripcion: null,
        cantidadSolicitada: 50,
        cantidadProducida: 50,
        cantidadScrap: 0,
        cantidadEntregada: 50,
        unidadMedida: 'pieza',
        tiempoEstimadoMinutos: 30,
        maquinaAsignada: null,
        metasProceso: [],
      },
    ],
  };
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => cleanup());

describe('cierreAdministrativoPendiente (C19)', () => {
  it('es pendiente cuando la entrega cerró en SII y no hay cierre administrativo', () => {
    expect(cierreAdministrativoPendiente({ estadoSii: 'CERRADA', cerradaAdminEn: null })).toBe(true);
  });

  it('no es pendiente si el cierre administrativo ya quedó registrado', () => {
    expect(
      cierreAdministrativoPendiente({
        estadoSii: 'CERRADA',
        cerradaAdminEn: '2026-11-30T12:00:00.000Z',
      }),
    ).toBe(false);
  });

  it('no es pendiente en estados distintos de CERRADA', () => {
    expect(
      cierreAdministrativoPendiente({ estadoSii: 'PRODUCCION_COMPLETADA', cerradaAdminEn: null }),
    ).toBe(false);
  });
});

describe('cola de órdenes: cierre administrativo pendiente', () => {
  it('una orden cerrada por entrega muestra la pastilla junto al estado', () => {
    render(createElement(TablaOrdenes, { ordenes: [construirOrden('CERRADA', null)] }));
    const pastilla = screen.getByTestId('cierre-admin-pendiente-O-1126_20');
    expect(pastilla.textContent).toContain('Cierre administrativo pendiente');
    expect(screen.getByTestId('estado-orden-O-1126_20').textContent).toContain('Cerrada');
  });

  it('con el cierre administrativo registrado la pastilla no aparece', () => {
    render(
      createElement(TablaOrdenes, {
        ordenes: [construirOrden('CERRADA', '2026-11-30T12:00:00.000Z')],
      }),
    );
    expect(screen.queryByTestId('cierre-admin-pendiente-O-1126_20')).toBeNull();
  });

  it('una orden en producción no muestra la pastilla', () => {
    render(createElement(TablaOrdenes, { ordenes: [construirOrden('PRODUCCION_COMPLETADA', null)] }));
    expect(screen.queryByTestId('cierre-admin-pendiente-O-1126_20')).toBeNull();
  });
});
