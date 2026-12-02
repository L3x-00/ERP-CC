# Plan: estabilizar el E2E del dashboard sin órdenes del periodo (2026-12-01)

## Contexto

El push de `main` con `f1a9a324` (PR #394) destapó dos fallos en el shard 2 de E2E:

- `tests/e2e/dashboard-roles.spec.ts:101`
- `tests/e2e/dashboard-visual-admin.spec.ts:56`

Ambos exigían `getByRole('img', { name: /Producción: conteo por estado/i })` dentro de la
sección «Alertas de producción».

## Causa raíz

`src/modulos/dashboard/componentes/grafica-dona-dashboard.tsx` sustituye la dona por
`role="status"` «Sin datos para graficar en el periodo.» cuando el total es 0. El fixture
E2E (`supabase/semillas/e2e-local.mjs`) crea una orden con `fecha_compromiso` en 2100, así
que en un día sin actividad el bloque de producción es legítimamente vacío.

El snapshot de accesibilidad del fallo lo confirma: la sección existía con
«0 atrasadas · 0 en riesgo» y `status: Sin datos para graficar en el periodo.`. El reintento
pasó porque otro spec del mismo shard ya había dejado una orden del periodo. El spec
`vendedor ve pipeline propio sin finanzas globales` ya resolvía lo mismo para su gráfica con
`.or(getByRole('status')…)`.

## Alcance

- Nuevo helper `tests/e2e/utilidades/dashboard-produccion.ts` que acepta los dos estados
  válidos (dona con datos o aviso de periodo vacío) y conserva la comprobación del texto
  «órdenes» cuando la dona se pinta.
- Usarlo en `tests/e2e/dashboard-roles.spec.ts` y `tests/e2e/dashboard-visual-admin.spec.ts`.
- Registro en `errores.md` (#38), `docs/CUELLOS-DE-BOTELLA.md` (#110) y
  `.ai-shared/memory/LEARNINGS.md`.

## Exclusiones

- No se toca el componente de la gráfica ni el dashboard: el aviso de periodo vacío es el
  comportamiento correcto.
- No se toca el fixture E2E para sembrar órdenes del día: ocultaría la dependencia de orden
  entre specs en lugar de eliminar la fragilidad.
- No se modifica `scripts/ci/clasificar-cambios.mjs` aunque `tests/e2e/utilidades/**` escale
  a suite completa; el PR ejecuta todas las capas, que es lo deseable para esta corrección.

## Verificación

- `pnpm typecheck` limpio.
- `pnpm lint` sin errores (2 avisos preexistentes en archivos no tocados).
- `node scripts/ci/clasificar-cambios.mjs --archivos …` → nivel total: suite completa y 4
  shards de E2E en el PR.
- CI del PR en verde antes de fusionar; push a `main` repite la suite completa.

## Revisión adversarial

Aplicado tras `cross-review`: el helper filtra la sección visible y cuenta solo la dona
visible (CUELLOS §96), exige siempre el badge «N atrasadas · M en riesgo» para que el estado
vacío no deje la sección sin comprobación de datos, se renombra a `esperarEstadoProduccion`
(el nombre anterior prometía dona) y el comentario justifica los 20 s del chunk diferido.
Pendiente aceptado como deuda: el `.or(...)` inline de «Mi pipeline» en `dashboard-roles`
podría usar el mismo helper generalizado.

## Riesgos

- Si la sección no llegara a pintarse, el helper sigue fallando: no relaja la aserción sobre
  la existencia del bloque, solo sobre su estado interno.
