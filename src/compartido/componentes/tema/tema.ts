/**
 * Tema global del producto (claro/oscuro).
 *
 * `system` solo existe como preferencia inicial: seguimos la preferencia del
 * sistema operativo hasta que la persona elige un tema explícito.
 */
export type Tema = 'light' | 'dark' | 'system';

/** Tema efectivamente aplicado al documento. */
export type TemaResuelto = 'light' | 'dark';

/**
 * Clave de `localStorage` donde se guarda la elección.
 *
 * Se conserva `theme` (la clave histórica) para no perder la preferencia de
 * quien ya la tenía guardada y para no romper la prueba E2E
 * `tests/e2e/tema-global.spec.ts`, que la verifica explícitamente.
 */
export const CLAVE_TEMA = 'theme';

/**
 * Script de arranque del tema, inyectado como **texto literal** en el documento
 * antes de pintar.
 *
 * Regla que no se debe romper: este script **no** se construye con
 * `Function.prototype.toString()`. El minificador inyecta ayudantes
 * (`__name(...)`) dentro de las funciones que preservan nombre; si el script
 * viaja como función serializada, el ayudante acaba en el HTML y el navegador
 * lanza `ReferenceError: __name is not defined`, dejando el tema sin aplicar.
 * Esa fue la causa del fallo de producción del 2026-11-30
 * (H12 en `docs/auditoria-reauditoria-fases-1-7-2026-11-30.md`).
 *
 * Se escribe en ES5 (sin flechas, sin `const`) para que el texto sea válido en
 * cualquier navegador sin pasar por el transpilador, que es justamente el paso
 * que puede introducir ayudantes.
 */
export const SCRIPT_TEMA =
  "(function(){try{var c=document.documentElement;" +
  "var t=localStorage.getItem('theme');" +
  "if(t!=='light'&&t!=='dark'){" +
  "t=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';}" +
  "c.classList.remove('light','dark');c.classList.add(t);c.style.colorScheme=t;" +
  "}catch(e){}})();";
