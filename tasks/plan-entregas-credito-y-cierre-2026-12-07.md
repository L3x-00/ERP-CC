# Plan — Entrega bloqueada por crédito sin días y cierre de sesión del operador

**Fecha:** 2026-12-07
**Nivel:** T3 — datos de producción, migración con RPC/trigger, regla de negocio y UI de dos módulos.
**Rama:** `fix/entregas-credito-y-cierre-2026-12-07`

## Causa confirmada

1. **Entregas:** una entrega total dispara `archivar_orden_al_entregar()`. Si el
   cliente tiene `condiciones_pago = 'credito'` sin días válidos, la función
   lanza `cliente_credito_sin_dias` y revierte toda la transacción (nota
   incluida). `traducirErrorEntrega` no conoce el código y muestra el texto
   genérico. Una entrega parcial no dispara el trigger y sí funciona.
   Datos remotos: `CLI-0042` (Maquinados Aeroespaciales Baja) es el único
   cliente incoherente; `O-1226_03` y `O-1226_01` quedaron completas sin archivar.
2. **Cierre:** el campo de fecha/hora real, el aviso de aprobación y el motivo
   viven dentro del formulario y dependen del margen de 1 h. Con estimados de
   0.25 h, el doble (0.5 h) se alcanza en 30 min, así que un doblado normal
   muestra "se enviará una solicitud de aprobación" sin pedir motivo. La captura
   del PO corresponde a `origin/main` desplegado.

## Cambios (orden de dependencias)

### A. Entregas

- **A1. Migración de datos** `20261207120000_cli0042_credito_a_contado.sql`:
  `CLI-0042` pasa a `contado`, `credito_habilitado = false`, `dias_credito = 0`.
  Guardada por `folio` y condición actual; sin efecto si el cliente no existe en
  local.
- **A2.** `errores-entrega.ts`: traducir `cliente_credito_sin_dias` con mensaje
  accionable. Texto del PO ajustado a la causa real: el cliente **está marcado
  con pago a crédito** y no tiene días, no "tiene crédito habilitado" (en el
  caso real está deshabilitado). Se conserva la salida "Ve a Clientes".
- **A3.** `preparar-entrega.ts`: incluir `creditoHabilitado` y `diasCredito` del
  cliente en `PreparacionEntrega`.
- **A4.** `panel-preparar-entrega.tsx`: aviso cuando el cliente está a crédito
  sin días válidos, con la condición espejo exacta del trigger
  (`condiciones_pago = 'credito'` y `credito_habilitado IS NOT TRUE` o
  `dias_credito` fuera de 1..365). El botón se bloquea **solo si la captura
  completaría la orden**, evaluando **todas** las partidas (`datos.partidas`,
  incluidas las que no tienen piezas producidas), no solo las disponibles.
  Bloquear siempre rompería entregas parciales y clientes de contado; el aviso
  es informativo y accesible (`role="alert"`), no solo un botón deshabilitado.

### B. Cierre de sesión

- **B1. Migración** `20261207121000_aprobacion_exceso_piso_absoluto.sql`:
  helper `privado.requiere_aprobacion_exceso_estimado(estimado, horas)` con la
  regla `horas > 2 * estimado AND (estimado >= 1 OR horas > estimado + 1)`.
  Se usa en `validar_cierre_estimado_sesion`, `solicitar_aprobacion_exceso_estimado`
  y `autorizar_exceso_estimado` para que UI, solicitud, aprobación y trigger no
  diverjan.
- **B2.** `cierre-estimado.ts`: mismo piso en `requiereAprobacionExcesoEstimado`.
  No se crea un resolutor nuevo: se reutiliza `resolverHoraFinSesion`
  (`horas-extra.ts:89`), que ancla la hora al **día de inicio** y al siguiente.
  Probar "hoy primero" registraría un fin de ayer como hoy (+24 h).
- **B3.** `detalle-proceso-operador.tsx`:
  - se elimina el campo "Fecha real de conclusión" del caso normal; el fin se
    deriva con `resolverHoraFinSesion` desde la hora tecleada (día de inicio y
    siguiente), y se muestra en texto el día que se registrará;
  - si la sesión inició antes de ayer, el día no es inferible: el campo de fecha
    aparece solo ahí, con la fecha derivada como valor inicial. También aparece
    si el análisis no resuelve, para que el operador nunca quede sin salida;
  - `corregirHoraReal` deja de fijar la fecha de hoy; la fecha se deriva de la
    hora al confirmar;
  - un solo predicado `horasNetasDeclaradas > estimado` para abrir el panel,
    validar el detalle y enviar `motivoExceso`/`detalleExceso`. Hoy el payload
    depende de `campoHoraFinVisible`, que con 0.25 h y 35 min es falso: el
    motivo se capturaría y se perdería;
  - el panel de motivo reutiliza el patrón del cierre de lote
    (`dialogo-cierre-lote.tsx:1097-1150`): bloque junto al pie, `scrollIntoView`,
    foco al select y `role="alert"`; botón `type="button"` y guarda de
    reentrada para no disparar el cierre dos veces desde el `<form>`;
  - el detalle de "Olvidé cerrar" se autogenera con ≥ 10 caracteres y el texto
    libre se recorta a 270 para no fallar en `registrar_justificacion_cierre_sesion`;
  - el enlace "Corregir hora" conserva el margen de 1 h.
- **B4.** Textos de aprobación de `sesiones-servicio.ts`,
  `mensajes-error-produccion.ts` y `dialogo-cierre-lote.tsx` alineados al piso
  (dejan de decir solo "el doble").

### C. Pruebas

- Unitarias: `cierre-estimado.test.ts` (piso y límites exactos, discontinuidad
  en estimado = 1 h), `detalle-proceso-operador.test.ts` (panel de motivo al
  finalizar y motivo **persistido** en el payload, cierre con hora sin fecha,
  cruce de medianoche 22:00→06:00, sesión de ayer cuyo fin es anterior a la
  hora actual, antes-de-ayer con fecha visible, "Otro" con 9 caracteres
  rechazado, una sola llamada a `cerrar`), `entregas-credito-sin-dias.test.ts`
  (aviso y bloqueo al completar, parcial no bloqueada, contado no bloqueada,
  partida con 0 producidas no bloqueada, "Entregar todo" sin rebasar lo
  solicitado) y `entregas-preparar-credito.test.ts` (la acción expone el
  crédito con el cliente administrativo acotado aunque la RLS oculte al
  cliente, convierte días devueltos como texto y tolera ficha ausente).
- pgTAP: nuevo `aprobacion_exceso_piso.test.sql` (estimar 0.25 h: 1 h de exceso
  no pide aprobación, > 1 h sí; estimado 2 h conserva el doble; una solicitud
  vieja que ya no alcanza el piso se rechaza al aprobar).
- E2E: `entregas-flujo.spec.ts` (cliente a crédito sin días: aviso y bloqueo) y
  `produccion-c20-flujo.spec.ts` (motivo al finalizar).

### D. Registro

`errores.md` (casos del crédito y del cierre), manual de usuario
(`content/docs/produccion.mdx` y `content/docs/entregas.mdx`), este plan y
`docs/CUELLOS-DE-BOTELLA.md` solo si aparece un cuello nuevo. El repositorio no
tiene `ACTIVE_TASKS.md`; el registro del corte vive en este plan.

## Exclusiones

- No se toca la regla de jornada (8 h) ni las autorizaciones `JORNADA`.
- No se cambia el margen de 1 h del enlace "Corregir hora".
- No se modifican clientes distintos de `CLI-0042` ni sus CxC históricas.
- No se refactoriza el cierre de lote más allá de los textos del piso.

## Criterios de aceptación

1. Las órdenes de `CLI-0042` se pueden entregar por completo y quedan archivadas
   con su CxC cobrable.
2. Una entrega total a un cliente a crédito sin días muestra el mensaje
   accionable; el panel avisa antes y bloquea solo el cierre de la orden.
3. Un cierre de 0.25 h con 35 min reales pide motivo una sola vez, sin campo de
   fecha, y no solicita aprobación salvo que el exceso supere 1 h.
4. Un cierre de un día anterior se registra con su fecha real.
5. `tsc`, lint, unitarias focales y completas, pgTAP y E2E focales en verde.

## Riesgos y decisiones del PO

- El modal de motivo aparecerá en casi todos los cierres con estimados de
  0.25 h. Se implementa como se pidió; si resulta intrusivo, basta subir el
  umbral del modal sin tocar el servidor.
- El bloqueo de entrega se limita a la entrega que completa la orden.
- El texto del error se ajusta a la causa real.

## Estado de ejecución (2026-12-07)

- Implementado y verificado en local: migraciones aplicadas en el Supabase
  local; pgTAP completo 145 archivos / 2933 pruebas; unitarias completas 410
  archivos / 3456 pruebas; `tsc --noEmit` y ESLint sin hallazgos.
- Incidencia del primer CI: el modal de motivo se confirmaba pero el payload se
  perdía en la lista blanca de `espacio-operador.tsx`. Se reenvía completo con
  `datosCierreParaAccion` y se cubre con `datos-cierre-operador.test.ts`. El E2E
  comprueba que el motivo persiste y que el cierre normal no inventa una fecha
  declarada.
- E2E: los specs focales se validan en CI (el worktree no puede ejecutar
  Playwright porque `node_modules` es una unión del checkout principal).
- Integrado: PR #423 fusionado en `main` como `6c7a2739` con las 8 capas de CI en
  verde (Plan de pruebas, Tipos/lint/unitarias, pgTAP/integración/concurrencia,
  E2E 1/4–4/4 y Resultado de pruebas).
- Migraciones aplicadas en Supabase remoto en orden, verificando la huella:
  `20261207120000_cli0042_credito_a_contado` (CLI-0042 queda `contado`, crédito
  apagado y `dias_credito = 0`) y `20261207121000_aprobacion_exceso_piso_absoluto`
  (helper presente y usado por trigger, solicitud y resolución; 0.25 h exige
  aprobación a partir de 1.25 h, no a las 0.5 h). Ledger remoto 311 versiones,
  última `20261207121000`.
- Desplegado en Cloudflare Workers: versión
  `b6a706c4-d4c0-45ce-8c72-456db1ce662d` (2026-12-08T00:07Z, 100 % del tráfico),
  `https://erp-cc.cc-manufacturing.workers.dev`; `/` y `/iniciar-sesion`
  responden 200 y el bundle desplegado contiene el aviso de crédito sin días y
  las opciones del motivo (`Olvidé cerrar`).
- Pendiente: nada. Riesgo asumido: el modal de motivo aparecerá en casi todos
  los cierres con estimados de 0.25 h (decisión del PO).
