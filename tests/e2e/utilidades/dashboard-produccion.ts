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
 *
 * El badge «N atrasadas · M en riesgo» se pinta en ambos estados, así que se
 * exige siempre para no dejar la sección sin ninguna comprobación de datos. Los
 * 20 s cubren la carga del chunk diferido, no un cambio del timeout global.
 */
export async function esperarEstadoProduccion(seccion: Locator): Promise<void> {
  const bloque = seccion.filter({ visible: true });
  await expect(bloque.getByText(/\d+ atrasadas · \d+ en riesgo/)).toBeVisible();
  const grafica = bloque.getByRole('img', { name: /Producción: conteo por estado/i });
  const sinDatos = bloque.getByRole('status').filter({ hasText: 'Sin datos para graficar' });
  await expect(grafica.or(sinDatos)).toBeVisible({ timeout: 20_000 });
  // El centro «órdenes» solo existe junto a la dona; la copia oculta del
  // streaming no debe contar como gráfica (CUELLOS §96).
  if ((await grafica.filter({ visible: true }).count()) > 0) {
    await expect(bloque.getByText('órdenes', { exact: true })).toBeVisible();
  }
}
