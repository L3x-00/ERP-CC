// @vitest-environment jsdom
import { createElement, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OperacionCobros } from '@/modulos/finanzas/componentes/operacion-cobros';
import { OperacionEgresos } from '@/modulos/finanzas/componentes/operacion-egresos';
import { obtenerTesoreriaAccion } from '@/modulos/tesoreria/acciones/obtener-tesoreria';
import { claveCategoria, etiquetaGasto } from '@/modulos/gastos/utilidades/etiquetas-gasto';

vi.mock('@/modulos/tesoreria/acciones/obtener-tesoreria', () => ({ obtenerTesoreriaAccion: vi.fn() }));
vi.mock('@/modulos/tesoreria/componentes/seccion-cuentas-bancarias', () => ({ SeccionCuentasBancarias: () => null }));
vi.mock('@/modulos/tesoreria/componentes/cola-tesoreria', () => ({ ColaTesoreria: () => null }));
vi.mock('@/modulos/compras/componentes/cola-compras', () => ({
  ColaCompras: ({ onDatos }: { onDatos: (datos: unknown) => void }) =>
    createElement('button', { onClick: () => onDatos({
      compras: [{ estado: 'PAGADA', montoTotal: 75.5, saldoPendiente: 0, moneda: 'MXN' }],
      proveedores: [],
    }) }, 'Pagar compra'),
}));
vi.mock('@/modulos/gastos/componentes/operacion-gastos', () => ({
  OperacionGastos: ({ onDatos }: { onDatos: (datos: unknown) => void }) =>
    createElement('button', { onClick: () => onDatos([
      { montoTotal: 12.4, moneda: 'MXN', estadoPago: 'pagado' },
    ]) }, 'Registrar gasto'),
}));
vi.mock('@/modulos/cobranza/componentes/operacion-cobranza', () => ({
  OperacionCobranza: ({ onDatos, onPago }: { onDatos: (datos: unknown) => void; onPago: () => void }) =>
    createElement('button', { onClick: () => {
      onDatos({ cuentas: [{ estado: 'pagado' }], totalPendienteMxn: 0, agingPorCliente: [] });
      onPago();
    } }, 'Liquidar'),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const tarjeta = (nombre: string) => screen.getByText(nombre).parentElement?.textContent;

describe('Resumen y detalle financiero en la misma sesión', () => {
  it('conserva el gasto al cambiar de pestaña y descuenta la compra pagada', () => {
    render(createElement(OperacionEgresos, {
      gastosIniciales: [], puedeGestionarCompras: true,
      comprasIniciales: {
        compras: [{ estado: 'CONFIRMADA', montoTotal: 75.5, saldoPendiente: 75.5, moneda: 'MXN' }],
        proveedores: [],
      },
    } as unknown as ComponentProps<typeof OperacionEgresos>));
    expect(tarjeta('Total por pagar')).toContain('75.50');
    fireEvent.click(screen.getByText('Registrar gasto'));
    expect(tarjeta('Gastos registrados')).toContain('12.40');
    fireEvent.click(screen.getByText('Compras y CxP'));
    fireEvent.click(screen.getByText('Pagar compra'));
    expect(tarjeta('Total por pagar')).toContain('0.00');
    expect(tarjeta('Gastos registrados')).toContain('12.40');
    expect(tarjeta('Compras confirmadas')).toContain('75.50');
    expect(etiquetaGasto('herramentental')).toBe('Herramental');
    expect(etiquetaGasto('logistica')).toBe('Logística');
    expect(claveCategoria('  Logística  local ')).toBe('logistica_local');
    expect(etiquetaGasto('flete_local')).toBe('Flete local');
  });

  it.each([true, false])('actualiza la cartera y respeta el acceso a tesorería (%s)', async (puedeVerTesoreria) => {
    vi.mocked(obtenerTesoreriaAccion).mockResolvedValue({
      exito: true, datos: { cuentas: [], movimientos: [] },
    });
    render(createElement(OperacionCobros, {
      datosIniciales: {
        cuentas: [{ estado: 'pendiente' }], totalPendienteMxn: 245,
        agingPorCliente: [
          { clienteId: 'a', totalPendiente: 195 }, { clienteId: 'a', totalPendiente: 50 },
          { clienteId: 'b', totalPendiente: 0 },
        ],
      },
      tesoreriaInicial: { cuentas: [], movimientos: [] }, flujoCuentas: null,
      puedeAplicarSaldo: true, puedeRegistrarPago: true, puedeOperarTesoreria: false, puedeVerTesoreria,
    } as unknown as ComponentProps<typeof OperacionCobros>));
    expect(tarjeta('Clientes con saldo')).toContain('1');
    fireEvent.click(screen.getByText('Liquidar'));
    await waitFor(() => expect(tarjeta('Cartera pendiente')).toContain('0 cuentas abiertas'));
    expect(tarjeta('Clientes con saldo')).toContain('0');
    expect(obtenerTesoreriaAccion).toHaveBeenCalledTimes(puedeVerTesoreria ? 1 : 0);
  });
});
