import { test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/**
 * API de Playwright con una sola diferencia: `getByTestId()` filtra por
 * visibilidad.
 *
 * Next entrega la pagina como shell mas segmentos de streaming dentro de un
 * `<div hidden>`: hasta que la hidratacion los revela, el mismo `data-testid`
 * existe dos veces en el DOM y un locator estricto falla con
 * "strict mode violation: resolved to 2 elements" (CUELLOS §96).
 *
 * En lugar de parchear cada spec, se filtra la copia oculta en el origen:
 * la pagina y los locators que expone Playwright quedan con
 * `getByTestId(id)` == `getByTestId(id).filter({ visible: true })`. El resto de
 * la API no cambia y las aserciones siguen siendo estrictas sobre la copia
 * real.
 */
export { expect } from '@playwright/test';
export type { BrowserContext, Locator, Page } from '@playwright/test';

type ConGetByTestId = { getByTestId: (id: string) => Locator };

type ConNavegacion = ConGetByTestId & {
  goto: Page['goto'];
  reload: Page['reload'];
  waitForFunction: Page['waitForFunction'];
};

let parcheado = false;

/**
 * Espera a que React consuma los segmentos de streaming.
 *
 * Mientras la pagina no ha hidratado, Next mantiene el HTML de cada frontera
 * en `div[hidden][id="S:n"]`. Si una prueba hace clic antes de que
 * desaparezcan, el manejador aun no existe y el clic se pierde (dialogos que no
 * abren, botones que no responden). Esperar a que no quede ninguno convierte
 * esa carrera en una barrera determinista.
 */
async function esperarHidratacion(pagina: Page): Promise<void> {
  try {
    await pagina.waitForFunction(
      () => document.querySelector('div[hidden][id^="S:"]') === null,
      undefined,
      { timeout: 5_000 },
    );
  } catch {
    // Si la pagina no termina de hidratar, la prueba fallara con su propio
    // plazo y un mensaje mas util que el de esta barrera.
  }
}

function parchearVisibilidad(pagina: Page): void {
  if (parcheado) return;
  parcheado = true;

  const prototipoPagina = Object.getPrototypeOf(pagina) as ConNavegacion;
  const gotoOriginal = prototipoPagina.goto;
  prototipoPagina.goto = async function (...args: Parameters<Page['goto']>) {
    const respuesta = await gotoOriginal.apply(this as unknown as Page, args);
    await esperarHidratacion(this as unknown as Page);
    return respuesta;
  };
  const recargarOriginal = prototipoPagina.reload;
  prototipoPagina.reload = async function (...args: Parameters<Page['reload']>) {
    const respuesta = await recargarOriginal.apply(this as unknown as Page, args);
    await esperarHidratacion(this as unknown as Page);
    return respuesta;
  };

  const originalPagina = prototipoPagina.getByTestId;
  prototipoPagina.getByTestId = function (id: string) {
    return originalPagina.call(this as unknown as Page, id).filter({ visible: true });
  };

  const prototipoLocator = Object.getPrototypeOf(pagina.locator('html')) as ConGetByTestId;
  const originalLocator = prototipoLocator.getByTestId;
  prototipoLocator.getByTestId = function (id: string) {
    return originalLocator.call(this as unknown as Locator, id).filter({ visible: true });
  };
}

/**
 * Abre una sección plegable del panel de la orden si aún está cerrada.
 * El panel agrupa calidad, entrega, historial y documentos para reducir el
 * scroll; las pruebas deben expandir la sección que van a usar.
 */
export async function abrirSeccion(
  contenedor: Page | Locator,
  testId: string,
): Promise<void> {
  const seccion = contenedor.getByTestId(testId);
  const abierta = await seccion.evaluate(
    (elemento) => (elemento as HTMLDetailsElement).open === true,
  );
  if (!abierta) await seccion.locator('summary').click();
}

export const test = base.extend<{ prepararVisibilidadStreaming: void }>({
  prepararVisibilidadStreaming: [
    async ({ page }, use) => {
      parchearVisibilidad(page);
      await use();
    },
    { auto: true },
  ],
});
