// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { CLAVE_TEMA, SCRIPT_TEMA } from '@/compartido/componentes/tema/tema';

/**
 * Regresión de H12 (`__name is not defined`).
 *
 * El tema se rompió en producción porque el script inicial viajaba como función
 * serializada y el minificador le inyectó un ayudante que no existe en el
 * navegador. Estos casos fijan la regla: el script es texto literal y ningún
 * consumidor vuelve a depender de `next-themes`.
 */

function archivosFuente(directorio: string, acc: string[] = []): string[] {
  for (const entrada of readdirSync(directorio, { withFileTypes: true })) {
    const ruta = join(directorio, entrada.name);
    if (entrada.isDirectory()) {
      archivosFuente(ruta, acc);
      continue;
    }
    if (/\.(ts|tsx)$/.test(entrada.name)) acc.push(ruta);
  }
  return acc;
}

describe('script de arranque del tema', () => {
  it('es texto literal, sin ayudantes del empaquetador ni sintaxis transpilable', () => {
    expect(SCRIPT_TEMA).not.toContain('__name');
    expect(SCRIPT_TEMA).not.toContain('__esModule');
    expect(SCRIPT_TEMA).not.toMatch(/=>/);
    expect(SCRIPT_TEMA).not.toMatch(/\b(const|let)\b/);
    expect(SCRIPT_TEMA.startsWith('(function(){')).toBe(true);
    expect(SCRIPT_TEMA.endsWith('})();')).toBe(true);
  });

  it('lee la clave histórica `theme` y aplica la clase al documento', () => {
    expect(CLAVE_TEMA).toBe('theme');
    expect(SCRIPT_TEMA).toContain("localStorage.getItem('theme')");
    expect(SCRIPT_TEMA).toContain('classList');
    expect(SCRIPT_TEMA).toContain('colorScheme');
  });

  it('ningún archivo de src importa next-themes', () => {
    const infractores = archivosFuente(join(process.cwd(), 'src')).filter((ruta) =>
      /from ['"]next-themes['"]/.test(readFileSync(ruta, 'utf8')),
    );
    expect(infractores).toEqual([]);
  });
});

/**
 * El almacén del tema es un singleton de módulo (el tema es global). Cada caso
 * arranca con el registro de módulos limpio para partir del HTML recién servido.
 */
async function montarProveedor(
  preferencia: 'light' | 'dark' | 'system' | null,
): Promise<{ temaDelDocumento: () => string }> {
  vi.resetModules();
  const { ProveedorTema, useTema } = await import('@/compartido/componentes/tema/proveedor-tema');

  window.localStorage.clear();
  if (preferencia) window.localStorage.setItem('theme', preferencia);

  function Sonda() {
    const { resolvedTheme, setTheme } = useTema();
    return createElement(
      'button',
      { type: 'button', 'data-testid': 'sonda', onClick: () => setTheme('light') },
      resolvedTheme ?? 'sin-tema',
    );
  }

  render(createElement(ProveedorTema, null, createElement(Sonda)));
  return { temaDelDocumento: () => document.documentElement.className };
}

describe('ProveedorTema', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.documentElement.removeAttribute('style');
    window.localStorage.clear();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((consulta: string) => ({
        matches: consulta.includes('dark'),
        media: consulta,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('aplica la preferencia guardada al documento', async () => {
    await montarProveedor('dark');

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(screen.getByTestId('sonda').textContent).toBe('dark');
  });

  it('persiste y aplica el cambio de tema', async () => {
    await montarProveedor('dark');

    fireEvent.click(screen.getByTestId('sonda'));

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem('theme')).toBe('light');
  });

  it('sin preferencia guardada sigue el tema del sistema operativo', async () => {
    await montarProveedor(null);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByTestId('sonda').textContent).toBe('dark');
  });
});
