import { expect, test } from './utilidades/prueba';

/**
 * Regresión local de H12 (`__name is not defined`, ver
 * `docs/auditoria-reauditoria-fases-1-7-2026-11-30.md`).
 *
 * El tema se rompió en producción porque el script de arranque viajaba como
 * función serializada y el minificador le inyectaba un ayudante inexistente en
 * el navegador. La consecuencia visible: `<html>` nunca recibía `light`/`dark`
 * y la elección no sobrevivía a una recarga.
 *
 * Este caso no necesita Supabase ni credenciales: la pantalla de acceso es
 * pública y expone el botón de tema (`alternar-tema-acceso`). Contesta la
 * pregunta que de verdad importa: ¿el tema se aplica y persiste tras recargar?
 */

test.use({ colorScheme: 'light' });

test('el tema se aplica y persiste tras recargar en la pantalla de acceso', async ({ page }) => {
  await page.goto('/iniciar-sesion');

  // Sin preferencia guardada se sigue el sistema (claro en este contexto).
  await page.evaluate(() => window.localStorage.removeItem('theme'));
  await page.reload();

  const claseInicial = await page.evaluate(() => document.documentElement.className);
  expect(claseInicial).toMatch(/\b(light|dark)\b/);
  expect(claseInicial).not.toContain('__name');

  // El botón cambia el tema y lo deja aplicado en el documento.
  const boton = page.getByTestId('alternar-tema-acceso');
  const etiquetaInicial = await boton.getAttribute('aria-label');
  await boton.click();

  await expect
    .poll(() => page.evaluate(() => document.documentElement.className))
    .not.toBe(claseInicial);
  const claseCambiada = await page.evaluate(() => document.documentElement.className);
  expect(claseCambiada).toMatch(/\b(light|dark)\b/);
  expect(await boton.getAttribute('aria-label')).not.toBe(etiquetaInicial);

  // Persistencia: tras recargar se conserva el tema elegido, sin volver al sistema.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.className))
    .toBe(claseCambiada);
  expect(await page.evaluate(() => window.localStorage.getItem('theme'))).toMatch(/^(light|dark)$/);
});

test('el script de tema del HTML no arrastra ayudantes del empaquetador', async ({ request }) => {
  const respuesta = await request.get('/iniciar-sesion');
  expect(respuesta.status()).toBe(200);
  const html = await respuesta.text();
  expect(html).not.toContain('__name(');
  expect(html).toContain("localStorage.getItem('theme')");
});
