import type { Locator, Page } from '@playwright/test';

/**
 * Locator de la copia **visible** de un `data-testid`.
 *
 * Next entrega la página como shell más segmentos de streaming dentro de un
 * `<div hidden>`: hasta que la hidratación los revela, el mismo `data-testid`
 * existe dos veces en el DOM y un locator estricto falla con
 * "strict mode violation: resolved to 2 elements". Filtrar por visibilidad
 * resuelve la copia real sin relajar el resto de la aserción
 * (CUELLOS §96).
 */
export function porTestIdVisible(page: Page, testId: string): Locator {
  return page.getByTestId(testId).filter({ visible: true });
}
