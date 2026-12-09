# Plan: consolidación del detalle del operador (2026-12-09)

## Encargo

Observación del PO sobre la ficha de detalle del operador (`detalle-proceso-operador.tsx`):

1. La ficha muestra información redundante y demasiado dispersa; debe conservar solo lo esencial, completo, ordenado y estructurado.
2. «Tiempo real de este bloque» se captura en dos campos separados (Horas y Minutos) y debe quedar en un solo control.

La observación 1 del reporte anterior (OP-001252 en proceso más de 13 h) queda **solo en diagnóstico**: el PO decidió no tocar código en este corte.

## Clasificación

**T2.** Cambio visible en un flujo estabilizado de piso, sin migración ni cambios de servidor. Exige plan, auditoría previa, pruebas unitarias/E2E proporcionales y revisión del diff.

## Alcance

- Fusionar «Resumen de la orden» dentro de «Datos de la operación» para que ruta, estado, entrega, planeado, tiempo y avance vivan en una sola tarjeta ordenada.
- Quitar duplicados sin perder datos:
  - Descripción: queda solo en el encabezado.
  - Fecha de entrega y planeado: quedan en la tarjeta de la operación (una sola vez).
  - Conteo de sesiones: queda en el resumen plegable «Sesiones registradas».
  - Piezas disponibles: aviso destacado cuando hay piezas; dato compacto cuando son cero.
  - Estimado de la orden: una sola fila de dato; el contador en vivo conserva su límite.
- Sustituir los campos `avance-horas` y `avance-minutos` por un solo campo `HH:MM` (`avance-tiempo`), con máscara tolerante a tablet (solo dígitos y dos puntos).
- Conservar intacta la validación de servidor y la validación local contra la duración real del bloque (`horasBloquePausa`).
- Actualizar pruebas unitarias afectadas y el flujo E2E que captura 5 h.

## Exclusiones

- No se cambia el esquema, RPC, acciones de servidor ni migraciones.
- No se altera el flujo de cierre, pausa, consumo, lote, primera pieza ni horas extra.
- No se toca la observación 1 (cronómetro/reloj del terminal ni cron de jornada).
- No se rediseña la ficha de lote ni la vista de administrador.

## Criterios de aceptación

1. La ficha no repite descripción, fechas, conteo de sesiones ni piezas disponibles.
2. Toda la información que existía sigue visible: ruta, estado de la orden, entrega, planeado, sesiones, material, medidas, cantidad, meta, pendiente, estimado, programación, piezas disponibles, externo, avance, contador, archivos y comentarios.
3. «Tiempo real de este bloque» es un único campo con formato `h:mm`; `1:30` envía `1.5` h.
4. Un tiempo mayor a la duración del bloque se rechaza antes de llamar al servidor y el diálogo de ajuste sigue ofreciendo el máximo correcto.
5. El avance vacío o mal formado no se envía y explica el formato.
6. Pasan las unitarias del detalle y el E2E de producción C20.

## Auditoría adversarial previa al código

| Riesgo | Mitigación |
| --- | --- |
| La máscara interpreta «13» como 13 h cuando el operador quería 13 min | El texto de ayuda indica `horas:minutos`; con 3 o más dígitos los últimos dos son minutos (`130` → `1:30`). Un valor fuera del bloque se rechaza con el máximo visible. |
| Se pierde el tope visual del campo al dejar de ser numérico | La validación local ya compara contra `horasBloquePausa` antes de llamar al servidor, y el diálogo «Ajustar a …» reescribe el campo único. Se conserva el texto «Este bloque duró …». |
| Cambiar el estado de dos campos a uno rompe los ajustes sugeridos | `fijarHorasAvance` pasa a fijar el texto normalizado; los cuatro puntos que lo usan no cambian su contrato. |
| Al fusionar tarjetas se oculta un dato que el operador necesita | Se conserva cada dato en la tarjeta fusionada o en el resumen plegable; la lista de criterios de aceptación se verifica dato por dato. |
| `piezasDisponibles = 0` desaparece al quitar la fila duplicada | La fila compacta se conserva cuando el valor es 0 o negativo; el aviso destacado cubre el caso con piezas. |
| El E2E rellena `avance-horas`/`avance-minutos` | Se actualiza a `avance-tiempo` con `5:00` en el mismo cambio; las unitarias se ajustan al campo único. |
| La máscara pelea con el cursor al editar en medio del texto | La captura de piso se espera de izquierda a derecha; la normalización final ocurre en `onBlur` y la validación no depende de la posición del cursor. |
| Accesibilidad del campo único | `inputMode="numeric"`, `pattern`, etiqueta asociada y ayuda con `id` enlazado por `aria-describedby`. |

## Verificación

- `pnpm vitest run tests/unitarias/detalle-proceso-operador.test.ts` y la unitaria de la utilidad de tiempo.
- `pnpm tsc --noEmit` y lint del archivo.
- E2E `tests/e2e/produccion-c20-flujo.spec.ts` (si el entorno local está disponible; si no, se reporta y se valida en CI).
- Revisión visual con las skills de UI antes de confirmar.
- Actualización de `docs/estado-actual.md` y de la entrada correspondiente en `docs/CUELLOS-DE-BOTELLA.md`.

## Resultado de la verificación

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Unitarias del detalle | `npx vitest run tests/unitarias/detalle-proceso-operador.test.ts` | 67/67 |
| Unitarias de la utilidad | `npx vitest run tests/unitarias/formato-operador-bloque.test.ts` | 16/16 |
| Gate de unitarias cambiadas | `node scripts/ci/ejecutar-unitarias.mjs --modo cambiadas --base origin/main` | 487/487 (47 archivos) |
| Tipos | `npx tsc --noEmit` | sin errores |
| Lint del diff | `npx eslint` sobre los archivos tocados | sin errores |
| Integración completa | `vitest run tests/integracion --no-file-parallelism` contra Supabase local | 318/318 (43 archivos) |
| Concurrencia | 6 specs de `test:concurrencia` | 12/12 |
| E2E focal (`produccion-c20-flujo`, `produccion-piso`) | `playwright test` con fixture local | 8/8 |
| Mojibake | escaneo de los archivos del diff | 0 secuencias |

