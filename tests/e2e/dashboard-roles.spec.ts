import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from './utilidades/prueba';
import { porTestIdVisible } from './utilidades/visibilidad-streaming';
import { esperarProduccionGraficada } from './utilidades/dashboard-produccion';

type CredencialesDashboard = {
  correo: string;
  contrasena: string;
};

function credenciales(prefijo: string): CredencialesDashboard | null {
  const correo = process.env[`E2E_DASHBOARD_${prefijo}_EMAIL`];
  const contrasena = process.env[`E2E_DASHBOARD_${prefijo}_PASSWORD`];
  return correo && contrasena ? { correo, contrasena } : null;
}

async function iniciarSesion(page: Page, acceso: CredencialesDashboard): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(acceso.correo);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(acceso.contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => url.pathname === '/dashboard' || url.pathname === '/produccion');
}

async function verificarVistaResponsiveDashboard(page: Page): Promise<void> {
  const vistas = [
    { nombre: 'movil', width: 320, height: 720 },
    { nombre: 'tableta', width: 768, height: 1024 },
    { nombre: 'escritorio', width: 1440, height: 900 },
  ];
  const capturar = process.env.E2E_CAPTURAR_VISUAL === '1';
  if (capturar) mkdirSync('test-results/evidencia/dashboard-roles/visual', { recursive: true });

  for (const vista of vistas) {
    await page.setViewportSize({ width: vista.width, height: vista.height });
    for (const oscuro of [false, true]) {
      await page.locator('html').evaluate((elemento, activar) => elemento.classList.toggle('dark', activar), oscuro);
      await expect(porTestIdVisible(page, 'pagina-dashboard')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (capturar) {
        await page.screenshot({
          path: `test-results/evidencia/dashboard-roles/visual/dashboard-${vista.nombre}-${oscuro ? 'oscuro' : 'claro'}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
  }
  await page.locator('html').evaluate((elemento) => elemento.classList.remove('dark'));
}

test.describe('Dashboard segmentado por rol', () => {
  test.beforeEach(() => {
    test.skip(
      process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
      'Requiere E2E_HABILITAR_PRUEBAS_REMOTAS=si y credenciales dashboard explícitas.',
    );
  });

  test('vendedor ve pipeline propio sin finanzas globales', async ({ page }) => {
    const acceso = credenciales('VENDEDOR');
    test.skip(!acceso, 'Faltan E2E_DASHBOARD_VENDEDOR_EMAIL/PASSWORD.');
    if (!acceso) return;
    await iniciarSesion(page, acceso);
    await expect(page).toHaveURL(/\/dashboard$/);
    const pipeline = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Mi pipeline' }) });
    await expect(pipeline.getByRole('heading', { name: 'Mi pipeline' })).toBeVisible();
    // La gráfica se sustituye por un aviso accesible cuando el periodo no tiene
    // oportunidades: ambos estados son válidos según los datos reales del usuario.
    await expect(
      pipeline
        .getByRole('img', { name: /Mi pipeline: oportunidades por etapa/i })
        .or(pipeline.getByRole('status').filter({ hasText: 'Sin datos para graficar' })),
    ).toBeVisible();
    await pipeline.getByRole('button', { name: 'Ver desglose del pipeline' }).click();
    await expect(pipeline.getByRole('list', { name: 'Desglose de Mi pipeline' }).getByText('Prospecto', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Finanzas' })).toHaveCount(0);
    await expect(page.locator('#dashboard-utilidad')).toHaveCount(0);
  });

  test('contador ve CxC, CxP y flujo de caja sin margen', async ({ page }) => {
    const acceso = credenciales('CONTADOR');
    test.skip(!acceso, 'Faltan E2E_DASHBOARD_CONTADOR_EMAIL/PASSWORD.');
    if (!acceso) return;
    await iniciarSesion(page, acceso);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('kpi-ar-pendiente-contador')).toBeVisible();
    await expect(page.getByTestId('kpi-cxp-pendiente-contador')).toBeVisible();
    await expect(page.getByTestId('kpi-flujo-neto-contador')).toBeVisible();
    await expect(page.getByTestId('kpi-margen-promedio')).toHaveCount(0);
  });

  test('admin ve todos los bloques ejecutivos y financieros', async ({ page }) => {
    const acceso = credenciales('ADMIN');
    test.skip(!acceso, 'Faltan E2E_DASHBOARD_ADMIN_EMAIL/PASSWORD.');
    if (!acceso) return;
    await iniciarSesion(page, acceso);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Finanzas' })).toBeVisible();
    const produccion = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Alertas de producción' }) });
    await expect(produccion.getByRole('heading', { name: 'Alertas de producción' })).toBeVisible();
    await esperarProduccionGraficada(produccion);
    await produccion.getByRole('button', { name: 'Ver desglose de producción' }).click();
    await expect(produccion.getByRole('list', { name: 'Desglose de producción' }).getByText('Completadas', { exact: true })).toBeVisible();
    await verificarVistaResponsiveDashboard(page);
  });

  test('operador es enviado directamente a producción', async ({ page }) => {
    const acceso = credenciales('OPERADOR');
    test.skip(!acceso, 'Faltan E2E_DASHBOARD_OPERADOR_EMAIL/PASSWORD.');
    if (!acceso) return;
    await iniciarSesion(page, acceso);
    await expect(page).toHaveURL(/\/produccion$/);
  });
});
