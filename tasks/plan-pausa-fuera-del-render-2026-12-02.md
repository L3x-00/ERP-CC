# Plan — la pausa de jornada sale de los dos renders que quedaban (2026-12-02)

**Nivel: T2 — Medio.** Cambia cuándo se ejecuta una regla de negocio (pausa por
jornada), no su cálculo. Sin migración, sin RLS, sin cambios de esquema.

- **Rama:** `perf/e-pausa-fuera-del-render-2026-12-02`, desde `90c5b277`.
- **Encargo:** `ACTIVE_TASKS.md` → tanda E, y `CUELLOS` §102, que ya había
  sacado el barrido de `/planeacion` y dejó anotados dos renders pendientes.

## Evidencia

- `docs/auditoria-integral-validada-2026-11-28.md` marca
  `pausar_sesiones_jornada_excedida` como **P0 por alta frecuencia**: 7 004
  llamadas, 73 758 ms acumulados, 10,5 ms de media. Cada visita al tablero o al
  piso del operador la dispara.
- El Worker `erp-cron-pausa-jornada` llama a `/api/cron/pausa-jornada` cada
  **5 minutos** (`cron/pausa-jornada/wrangler.jsonc`), valida `x-cron-secret` en
  tiempo constante y ejecuta la misma RPC con `service_role`. Desplegado el
  2026-12-01 con el secreto configurado (`wrangler deployments list`).
- `CUELLOS` §102: «Quedan otros dos renders que sí barren
  (`tablero-produccion` y `espacio-operador`)».

## Causa

`obtenerDatosTableroProduccionServicio` y `obtenerEspacioOperadorServicio`
llamaban a `pausarSesionesJornadaExcedidaServicio` dentro de la lectura, con un
`try/catch` que ocultaba el costo al perfilado. La regla es periódica: su lugar
es el cron, no el render.

## Cambio

- Se elimina la llamada y el `import` en los dos servicios. La lectura queda
  como lectura; no escribe ni bloquea si la RPC falla.
- La pausa sigue ocurriendo por tres vías: el cron cada 5 min, el vigilante del
  panel del operador (`espacio-operador` y `detalle-proceso-operador`: al montar
  y cada 60 s) y el cierre.

## Límite aceptado

En las vistas de administrador/supervisor (sin vigilante) una sesión que rebasa
la jornada puede seguir viéndose «en proceso» hasta el siguiente tick del cron
(≤ 5 min). Si se cierra dentro de esa ventana, `cerrar_sesion_trabajo_operador`
mide con `now()`: los minutos residuales cuentan como exceso y piden
justificación, igual que la ventana de 60 s que ya existía en el panel. Se
documenta en `docs/estado-actual.md` y `CUELLOS` §102.

Dependencia operativa: el `CRON_SECRET` debe existir y coincidir en los dos
Workers (`erp-cc` y `erp-cron-pausa-jornada`). Verificado con
`wrangler secret list`: el nombre existe en ambos. Si faltara, el endpoint
falla cerrado (401) y la pausa programada no ocurre.

## Reconciliación adversarial (1 ciclo)

Hallazgos aplicados:

- **Bloqueador:** el E2E `produccion-c20-flujo` leía la base justo tras
  `reload()`, cuando la pausa ahora es asíncrona (vigilante del panel). Ahora
  espera la columna «Actualizar avance» y después consulta la base.
- «Único disparador automático» era falso: existen los vigilantes de
  `espacio-operador` y `detalle-proceso-operador`. Se corrigió el texto en el
  plan, `estado-actual` y `CUELLOS`.
- El «≤ 5 min» se acota a las vistas sin vigilante y se documenta el efecto en
  el cierre (minutos residuales).
- La entrada C27 de `estado-actual` decía que Planeación dispara el barrido; se
  corrigió.

## Verificación

- `tsc --noEmit`, ESLint del diff y Vitest focal (89/89) y completo.
- E2E `tests/e2e/produccion-c20-flujo.spec.ts` (pausa por jornada tras recarga).
- `wrangler secret list` en ambos Workers: `CRON_SECRET` presente.
- Sin migración: el despliegue es solo del Worker del ERP; el cron no cambia.
