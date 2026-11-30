# Plan: sesión de operador sin expiración por tiempo — 2026-11-30

## 0. Encargo del PO

«Cuando dejo una sesión del operador sin usar por un tiempo, expira y tengo que
volver a poner el PIN. Quitemos esa función: que la sesión no expire, solo que se
refresque la pantalla. Es una fábrica pequeña; la expiración por límite de tiempo
no es necesaria.»

## 1. Evidencia (solo lectura)

- El servidor **ya no caduca la sesión PIN por tiempo** (`sesion.ts:116-122`,
  `sesion.ts:136-148`: ambas devuelven `false` para modo `pin`).
- La cookie se emite **sin `maxAge` ni `expires`** (`validar-pin.ts:85-90`): es
  cookie de sesión del navegador. Al cerrar/reiniciar la tablet o descartarse la
  pestaña desaparece y el middleware manda a `/operador` (`proxy.ts:72-80`).
- **Falso cierre por error transitorio (vía 1):** `obtener-operador-sesion.ts:45`
  convierte cualquier error de consulta en `null`; las páginas redirigen a
  `/operador` ante `null` (`produccion-piso/page.tsx:32-36`,
  `hoja/[ordenId]/page.tsx:26`, `mi-panel/page.tsx:33`). Cada `router.refresh()`
  del SSE puede disparar esa consulta; un corte de red de la tablet expulsa al
  PIN aunque la cookie sea válida. `route.ts:206` además emite
  `sesion_expirada` ante cualquier error de la revalidación.
- **Falso cierre por vista delegada (vía 2):** `iniciar-vista-operador.ts:61-67`
  escribe **la misma cookie** con `maxAge` de 15 min y
  `cerrar-vista-operador.ts:46` la borra. Una inspección de un administrador en
  la tablet destruye la sesión PIN persistente.
- El splash tras inactividad (`pantalla-bienvenida.tsx:176-191`) solo muestra la
  bienvenida 2 s; no pide PIN y no se toca.
- El manual anuncia 15 min y 8 h de caducidad (`content/docs/iniciar-sesion.mdx:60,78`),
  ambos falsos desde C10.

## 2. Cambio propuesto

1. **Cookie PIN persistente.** Helper puro nuevo
   `src/nucleo/autenticacion/cookie-sesion-operador.ts` con
   `crearOpcionesCookieSesionPin()`: `maxAge`/`expires` de **400 días** (tope que
   Chrome acepta; prometer «un año» sería inexacto), `httpOnly`,
   `sameSite=lax`, `secure` en producción, `path=/`. `validar-pin.ts` lo usa. La
   sesión deja de perderse al cerrar o reiniciar el navegador/tablet.
   El helper solo usa APIs estándar (sin imports de Node) para seguir siendo
   válido en Edge.
2. **Revocación intacta.** `obtenerContextoSesionOperadorActiva` sigue validando
   por petición cuenta activa, rol, `pin_cambiado_en` y delegación. Rotar el PIN
   o desactivar la cuenta sigue expulsando. «Salir» borra la cookie local.
3. **Error de BD ≠ sesión inválida.** `obtenerContextoSesionOperadorActiva`
   distingue: sin cookie/firma inválida/revocada → `null`; error de consulta →
   lanza. Así ninguna página redirige al PIN por un fallo transitorio; el error
   se ve como error, no como cierre de sesión.
4. **Revalidación SSE correcta.** Helper puro `revalidacionPisoDebeExpirar(...)`
   en `sesion.ts` con dos ramas (operador y administrador directo): con error de
   consulta no expulsa (reconectar revalida); con fila ausente, PIN rotado,
   delegación vencida o administrador requerido ausente, sí. La ruta SSE lo usa.
   Se documenta que una cuenta eliminada puede conservar el stream hasta la
   siguiente petición, y que las mutaciones ya están bloqueadas por el servidor.
5. **La vista delegada no destruye la sesión PIN.** Cookie de respaldo
   `sesion_operador_respaldo` (mismo `maxAge`, `httpOnly`):
   - `iniciar-vista-operador`: si la cookie actual es un PIN válido, guarda su
     valor en el respaldo (solo si no existe) antes de escribir la delegada.
   - `cerrar-vista-operador` y el vencimiento de la delegada en `proxy.ts`:
     restauran el respaldo como cookie PIN persistente y lo eliminan; si no hay
     respaldo, borran como hoy.
   - «Salir» desde una sesión PIN borra ambas cookies.
   - La delegada conserva sus 15 min y su máximo absoluto de 8 h.
6. **Refresco al volver a la pestaña.** `SincronizadorPisoRealtime` escucha
   `visibilitychange` y reprograma el refresco al hacerse visible (sin reiniciar
   el temporizador ya armado y respetando la gracia local).
7. **`/operador` no pide PIN si ya hay sesión PIN válida.** La puerta
   `(auth)/operador/page.tsx` consulta `obtenerContextoSesionOperadorActiva` con
   `catch → null` (un error transitorio muestra el teclado, nunca un bucle) y
   redirige a `/produccion-piso` si la sesión sigue vigente. Para cambiar de
   operador hay que pulsar «Salir»; se documenta en el manual. Esto cubre el caso
   del atajo de la tablet que abre directamente `/operador`.
8. **Sin cambios** en el splash, en `TIMEOUT_SESION_OPERADOR_MINUTOS` como
   vigencia de la delegación ni en la autorización de mutaciones.

## 3. Riesgos y mitigaciones

- *Tablet compartida con sesión persistente*: quien tome la tablet queda como el
  operador anterior hasta pulsar «Salir» o teclear otro PIN. Decisión explícita
  del PO; se documenta y se recuerda que rotar el PIN revoca al instante.
- *Una copia de la cookie sigue válida hasta 400 días*: el PIN de 6 dígitos es el
  único secreto, así que una cookie copiada equivale a conocer el PIN. Se acepta
  para una fábrica pequeña y se documenta; «Salir» solo borra en local. Plan de
  contingencia: rotar el PIN revoca esa sesión; rotar
  `SECRETO_SESION_OPERADOR` revoca todas las cookies emitidas (break-glass).
- *Pérdida o robo de la tablet*: hasta 400 días de escrituras como ese operador.
  Se documenta el break-glass (rotar PIN y/o secreto) y se asume que la auditoría
  deja de atestiguar presencia física; el ADR lo deja explícito.
- *Atribución de auditoría*: una sesión larga deja un solo `iniciar_sesion_pin`;
  las acciones se atribuyen a quien tecleó el PIN por última vez. Se documenta
  como consecuencia aceptada y se recomienda «Salir» al cambiar turno.
- *Migración*: las cookies de sesión ya emitidas siguen funcionando; el nuevo
  `maxAge` aplica al siguiente ingreso de PIN.

## 4. Pruebas

- `cookie-sesion-operador`: `maxAge`/`expires` de un año, `httpOnly`,
  `sameSite`, `path`.
- `revalidacionPisoDebeExpirar`: error de operador y de administrador → no
  expulsa; fila ausente, PIN rotado, delegación vencida, administrador requerido
  ausente → expulsa; caso vigente → no expulsa.
- **Ruta SSE**: prueba de integración/endpoint (o extracción de la decisión) que
  afirme que un error transitorio **no** emite `sesion_expirada` y que un
  administrador directo eliminado **sí**; no basta probar solo el helper puro.
- `obtenerContextoSesionOperadorActiva`: error de consulta lanza; sesión
  revocada/ausente devuelve `null`.
- `/operador` con cookie PIN vigente redirige a `/produccion-piso`; sin cookie o
  con sesión revocada muestra el teclado; un error de consulta no entra en bucle.
- Vista delegada: helper de respaldo conserva y restaura el valor PIN; `cerrar`
  restaura; sin respaldo borra.
- `tsc`, ESLint acotado, Vitest focal y suite completa, E2E del CI, sin mojibake.

## 5. Documentación

- `content/docs/iniciar-sesion.mdx`: eliminar 15 min / 8 h; explicar que la
  sesión PIN no caduca por tiempo, que «Salir» la cierra y que rotar el PIN la
  revoca.
- `errores.md` (raíz del repo, versionado) caso 24 (síntoma, causa real, regla).
- Comentarios obsoletos: `validar-pin.ts:35-36`, `sesion.ts:111-114`,
  `constantes.ts:1`, `modulos/autenticacion/tipos/indice.ts:93-107`.
- Memoria local (ignorada por Git, se actualiza tras el merge):
  `.ai-shared/memory/PROJECT_STATE.md`, `.ai-shared/coordination/ACTIVE_TASKS.md`
  y ADR nuevo `.ai-shared/memory/decisions/2026-11-30-sesion-pin-persistente.md`
  (incluye la decisión C10 previa y el break-glass).

## 6. Auditoría adversarial

- Ciclo 1: 2 rutas omitidas (error de BD → `/operador`, vista delegada borra la
  cookie PIN), helper incompleto para el administrador directo, tests y docs
  faltantes. Todo incorporado en §2–§5.
- Ciclo 2: mismo diagnóstico sin resolver en el texto anterior, contrato del
  helper incompleto para el administrador directo, manual desactualizado, falta
  prueba de la ruta SSE, riesgo de tablet perdida/auditoría, vista delegada,
  tope de 400 días de Chrome y atajo `/operador`. Incorporados en §2–§5.
- Ciclo 3: bloqueante de `error.tsx` ausente (resuelto con
  `src/app/(piso)/error.tsx` con reintento automático), mutaciones con 500 ante
  error (resuelto: `obtenerOperadorParaMutacion` y `obtenerOperadorConSesionActiva`
  devuelven `null` reintentable, sin expulsar), precedencia del respaldo
  (resuelto: solo se respalda un PIN vigente, se borra al ingresar PIN y al
  salir), `visibilitychange` que no reconectaba el stream (resuelto: recrea el
  `EventSource` si quedó cerrado), tope de 400 días en la prueba (corregido) y
  registro durable (añadido a `docs/CUELLOS-DE-BOTELLA.md` §91 además de
  `errores.md` caso 24).
- Ciclo 3 cerró los tres bloqueantes con mecanismos concretos; el PO ya había
  decidido el producto (la sesión no caduca por tiempo). Se aprobó escribir
  código.

## 7. Verificación ejecutada (2026-11-30)

- `npx tsc --noEmit` → 0 errores.
- `npx eslint` sobre los 19 archivos tocados → 0 hallazgos.
- Vitest focal (cookie, sesión, contexto, revalidación, vista delegada) → 38
  pruebas en verde.
- Suite completa de unitarias → **386 archivos / 3230 pruebas en verde**.
- Escaneo de mojibake sobre todos los archivos del diff → solo las menciones
  intencionales de `docs/CUELLOS-DE-BOTELLA.md` §0/§6, sin secuencias nuevas.
- CI (run 46462907179): plan, tipos/lint/unitarias, pgTAP e integración y 3 de 4
  shards E2E en verde. El shard 4 falló porque `produccion-piso.spec` volvía a
  `/operador` esperando el teclado, que ya no aparece con sesión persistente; se
  actualizó el spec para esperar la entrada directa al piso.
