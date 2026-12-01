import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from './utilidades/prueba';

type Credenciales = { correo: string; contrasena: string };

function credencialesAdmin(): Credenciales | null {
  const correo = process.env.E2E_DASHBOARD_ADMIN_EMAIL;
  const contrasena = process.env.E2E_DASHBOARD_ADMIN_PASSWORD;
  return correo && contrasena ? { correo, contrasena } : null;
}

async function iniciarSesion(page: Page, acceso: Credenciales): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(acceso.correo);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(acceso.contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => url.pathname === '/dashboard');
}

test.describe('Dashboard del administrador — vista resumida', () => {
  test.beforeEach(() => {
    test.skip(
      process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
      'Requiere Supabase local y fixture E2E.',
    );
  });

  test('solo lo importante, sin repeticiones y adaptable al tema y al ancho', async ({ page }) => {
    const acceso = credencialesAdmin();
    test.skip(!acceso, 'Faltan credenciales del admin E2E del dashboard.');
    if (!acceso) return;

    const erroresConsola: string[] = [];
    page.on('console', (mensaje) => {
      if (mensaje.type() === 'error') erroresConsola.push(mensaje.text());
    });

    await iniciarSesion(page, acceso);
    await expect(page.getByText('Así va tu negocio hoy, de un vistazo.')).toBeVisible();

    for (const cifra of [
      'Ventas facturadas',
      'Ventas en camino',
      'Cotizaciones ganadas',
      'Ganancia del periodo',
    ]) {
      await expect(page.getByText(cifra, { exact: true })).toBeVisible();
    }
    for (const area of ['Comercial', 'Operación', 'Finanzas']) {
      await expect(page.getByRole('heading', { name: area, exact: true })).toBeVisible();
    }

    const alertas = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Alertas de producción' }),
    });
    await expect(alertas.getByRole('img', { name: /Producción: conteo por estado/i })).toBeVisible();
    await expect(alertas.getByText('órdenes', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pipeline del equipo' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Antigüedad de cartera', exact: true })).toBeVisible();

    // El detalle del mes se conserva íntegro (decisión B9 del PO), pero las
    // cifras que ya están en el resumen no se repiten como tarjetas sueltas.
    await expect(page.getByTestId('seccion-kpis')).toBeVisible();
    for (const area of ['ventas', 'produccion', 'calidad', 'rentabilidad', 'cobranza']) {
      await expect(page.getByTestId(`kpi-${area}`)).toBeVisible();
    }
    await expect(page.getByTestId('kpi-margen-promedio')).toHaveCount(0);
    await expect(page.getByTestId('kpi-seguimientos-equipo')).toHaveCount(0);

    mkdirSync('test-results/evidencia/dashboard-visual-admin/visual', { recursive: true });
    for (const [nombre, ancho, alto] of [
      ['movil', 320, 1000],
      ['tableta', 768, 1024],
      ['portatil', 1024, 900],
      ['escritorio', 1440, 900],
    ] as const) {
      await page.setViewportSize({ width: ancho, height: alto });
      for (const tema of ['claro', 'oscuro'] as const) {
        await page
          .locator('html')
          .evaluate((elemento, oscuro) => elemento.classList.toggle('dark', oscuro), tema === 'oscuro');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
        await page.screenshot({
          path: `test-results/evidencia/dashboard-visual-admin/visual/dashboard-${nombre}-${tema}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
    await page.locator('html').evaluate((elemento) => elemento.classList.remove('dark'));
    expect(erroresConsola).toEqual([]);
  });
});
