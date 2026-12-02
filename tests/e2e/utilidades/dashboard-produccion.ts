import { expect, type Locator } from './prueba';

/**
 * Comprueba el bloque de producción del dashboard en cualquiera de sus dos
 * estados válidos.
 *
 * `GraficaDonaDashboard` se carga de forma diferida y, cuando el período no
 * tiene órdenes (por ejemplo, un día sin actividad), se sustituye a propósito
 * por «Sin datos para graficar en el periodo.». Esperar solo la dona hacía que
 * el spec dependiera de que otro spec hubiera creado una orden en la misma base
 * de datos; el estado vacío también es correcto.
 */
export async function esperarProduccionGraficada(seccion: Locator): Promise<void> {
  const grafica = seccion.getByRole('img', { name: /Producción: conteo por estado/i });
  const sinDatos = seccion.getByRole('status').filter({ hasText: 'Sin datos para graficar' });
  await expect(grafica.or(sinDatos)).toBeVisible({ timeout: 20_000 });
  if ((await grafica.count()) > 0) {
    await expect(seccion.getByText('órdenes', { exact: true })).toBeVisible();
  }
}
