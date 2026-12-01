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

let parcheado = false;

function parchearVisibilidad(pagina: Page): void {
  if (parcheado) return;
  parcheado = true;

  const prototipoPagina = Object.getPrototypeOf(pagina) as ConGetByTestId;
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

export const test = base.extend<{ prepararVisibilidadStreaming: void }>({
  prepararVisibilidadStreaming: [
    async ({ page }, use) => {
      parchearVisibilidad(page);
      await use();
    },
    { auto: true },
  ],
});
