// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * §2.1 (H4): cada prefetch de shell ejecuta el layout privado completo, así
 * que el menú lateral no debe precargar sus 12 rutas. `next/link` no emite el
 * prop al DOM, por eso se intercepta el componente en lugar de consultar el
 * árbol renderizado.
 */
const enlaces: Array<{ href: string; prefetch: unknown }> = vi.hoisted(() => [] as Array<{
  href: string;
  prefetch: unknown;
}>);

vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: (props: { href: string; prefetch?: boolean; children?: unknown }) => {
      enlaces.push({ href: props.href, prefetch: props.prefetch });
      return h('a', { href: props.href }, props.children as never);
    },
  };
});

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));

vi.mock('@/estado/tienda-ui', () => ({
  usarTiendaUI: <T,>(selector: (estado: {
    barraLateralContraida: boolean;
    contraerBarra: () => void;
    expandirBarra: () => void;
  }) => T): T => selector({
    barraLateralContraida: false,
    contraerBarra: () => undefined,
    expandirBarra: () => undefined,
  }),
}));

import { BarraLateral } from '@/compartido/componentes/navegacion/barra-lateral';
import { MODULOS_NAVEGACION } from '@/compartido/componentes/navegacion/modulos-navegacion';

afterEach(cleanup);

describe('prefetch del menú lateral', () => {
  it('no precarga los módulos del menú', () => {
    enlaces.length = 0;

    render(createElement(BarraLateral, {
      modulos: MODULOS_NAVEGACION,
      abiertoMovil: true,
      onCerrarMovil: () => undefined,
    }));

    const delMenu = enlaces.filter((enlace) => MODULOS_NAVEGACION.some((m) => m.href === enlace.href));
    // Escritorio y menú móvil: cada módulo aparece dos veces.
    expect(delMenu).toHaveLength(MODULOS_NAVEGACION.length * 2);
    expect(delMenu.every((enlace) => enlace.prefetch === false)).toBe(true);
  });
});
