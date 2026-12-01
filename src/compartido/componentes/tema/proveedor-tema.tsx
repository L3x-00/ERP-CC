'use client';

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import { CLAVE_TEMA, type Tema, type TemaResuelto } from './tema';

type ValorTema = {
  /** Preferencia elegida (`light` | `dark` | `system`). `undefined` antes de hidratar. */
  tema: Tema | undefined;
  /**
   * Tema aplicado al documento. `undefined` antes de hidratar para que el HTML
   * del servidor y el primer render del cliente coincidan (React #418).
   */
  resolvedTheme: TemaResuelto | undefined;
  setTheme: (tema: Tema) => void;
};

const SIN_PROVEEDOR: ValorTema = {
  tema: undefined,
  resolvedTheme: undefined,
  setTheme: () => undefined,
};

const ContextoTema = createContext<ValorTema>(SIN_PROVEEDOR);

type Instantanea = { tema: Tema | undefined; resuelto: TemaResuelto | undefined };

/** Snapshot del servidor: sin acceso a `localStorage` ni al DOM. */
const INSTANTANEA_SERVIDOR: Instantanea = { tema: undefined, resuelto: undefined };

/**
 * Estado del tema fuera de React.
 *
 * Se modela como almacén externo para no llamar `setState` dentro de un efecto
 * (regla `react-hooks/set-state-in-effect`): el tema vive en `localStorage` y en
 * el `<html>`, y React solo se suscribe a él.
 */
let instantanea: Instantanea | null = null;
let consultaSistema: MediaQueryList | null = null;
const oyentes = new Set<() => void>();

function resolverSistema(): TemaResuelto {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function leerPreferencia(): Tema {
  try {
    const guardado = window.localStorage.getItem(CLAVE_TEMA);
    if (guardado === 'light' || guardado === 'dark' || guardado === 'system') return guardado;
  } catch {
    // Almacenamiento bloqueado (modo privado, política del navegador): seguimos el sistema.
  }
  return 'system';
}

function aplicarTema(resuelto: TemaResuelto): void {
  const raiz = document.documentElement;
  raiz.classList.remove('light', 'dark');
  raiz.classList.add(resuelto);
  raiz.style.colorScheme = resuelto;
}

function leerDelEntorno(): Instantanea {
  const preferencia = leerPreferencia();
  return {
    tema: preferencia,
    resuelto: preferencia === 'system' ? resolverSistema() : preferencia,
  };
}

function obtenerInstantanea(): Instantanea {
  instantanea ??= leerDelEntorno();
  return instantanea;
}

function obtenerInstantaneaServidor(): Instantanea {
  return INSTANTANEA_SERVIDOR;
}

function notificar(): void {
  for (const oyente of oyentes) oyente();
}

function publicar(siguiente: Instantanea): void {
  instantanea = siguiente;
  notificar();
}

function alCambiarElSistema(): void {
  const actual = obtenerInstantanea();
  if (actual.tema !== 'system') return;
  const aplicado = resolverSistema();
  aplicarTema(aplicado);
  publicar({ tema: 'system', resuelto: aplicado });
}

/** Alinea el documento con el estado vigente. Idempotente con el script inicial. */
function sincronizarDocumento(): void {
  const actual = obtenerInstantanea();
  if (actual.resuelto) aplicarTema(actual.resuelto);
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  if (!consultaSistema && typeof window.matchMedia === 'function') {
    consultaSistema = window.matchMedia('(prefers-color-scheme: dark)');
    consultaSistema.addEventListener('change', alCambiarElSistema);
  }
  sincronizarDocumento();

  return () => {
    oyentes.delete(oyente);
    if (oyentes.size === 0) {
      consultaSistema?.removeEventListener('change', alCambiarElSistema);
      consultaSistema = null;
    }
  };
}

function establecerTema(siguiente: Tema): void {
  const aplicado = siguiente === 'system' ? resolverSistema() : siguiente;
  aplicarTema(aplicado);
  try {
    window.localStorage.setItem(CLAVE_TEMA, siguiente);
  } catch {
    // Si no se puede persistir, el tema sigue aplicado en esta sesión.
  }
  publicar({ tema: siguiente, resuelto: aplicado });
}

/**
 * Proveedor del tema global.
 *
 * Sustituye a `next-themes`. El tema inicial lo aplica `SCRIPT_TEMA` antes de
 * pintar (sin parpadeo); este proveedor mantiene el estado de React alineado
 * con el documento y persiste los cambios.
 */
export function ProveedorTema({ children }: { children: ReactNode }) {
  const actual = useSyncExternalStore(suscribir, obtenerInstantanea, obtenerInstantaneaServidor);

  const valor = useMemo<ValorTema>(
    () => ({ tema: actual.tema, resolvedTheme: actual.resuelto, setTheme: establecerTema }),
    [actual],
  );

  return <ContextoTema.Provider value={valor}>{children}</ContextoTema.Provider>;
}

/** Acceso al tema global. Devuelve valores neutrales fuera del proveedor. */
export function useTema(): ValorTema {
  return useContext(ContextoTema);
}
