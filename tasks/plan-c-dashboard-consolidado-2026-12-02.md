# Plan — C: una sola RPC para el dashboard por rol (2026-12-02)

## Nivel

**T3.** Nueva RPC `SECURITY DEFINER`, migración y cambios en la capa de
servicio. Sin cambio visible ni de contrato de UI. La migración se aplica en
remoto antes de desplegar el Worker.

## Causa

La auditoría del 2026-11-30 midió `/dashboard` con **5 RPC + 1 INSERT en
`logs`** por carga. El mapa del 2026-12-02 confirma que ninguna carga ejecuta
las 5: el admin ejecuta 4 del dashboard + `obtener_kpis_sii`, el contador 2 +
KPI, y vendedor/gerente 1 + KPI. Las llamadas del admin son **secuenciales**
(`dashboard-servicio.ts:84, 94, 249, 274`), así que son 4 round-trips en serie
antes de pintar.

Las RPC del dashboard comparten fuentes (`cuentas_por_cobrar`, `gastos`,
`pipeline`, `ordenes_produccion`, `sesiones_trabajo`,
`registros_consumo_material`) y son independientes entre sí. Agregarlas no
reduce el trabajo de PostgreSQL, pero elimina round-trips y permite calcular
todas las secciones en una sola invocación. **No** unifica el snapshot entre
secciones: en `READ COMMITTED`, PL/pgSQL toma un snapshot por sentencia; solo
comparten `now()`.

## Decisión de alcance

**T3.1, no T3.2.** Se agregan solo las secciones del dashboard. `obtener_kpis_sii`
queda como está: usa el mes UTC en curso, no el filtro del dashboard
(`seccion-kpis-sii.tsx:93-98`), y su JSON incluye todas las áreas; meterlo en
`DashboardConsolidado` lo serializaría al navegador y un vendedor recibiría
rentabilidad y cobranza. Agregarlo exige cambiar el contrato del server
component y el payload, y no es necesario para el ahorro principal.

Resultado: admin **5 → 2 RPC** (consolidada + KPI); contador **3 → 2**;
vendedor y gerente siguen con 2 (ya hacían una del dashboard); operador sigue
redirigiendo sin RPC.

## Cambio

### 1. Migración nueva

`supabase/migrations/20261202130000_dashboard_consolidado.sql` (versión mayor
que la última local, `20261202120000`):

```sql
public.obtener_dashboard_consolidado(
  p_fecha_inicio timestamptz,
  p_fecha_fin    timestamptz,
  p_usuario_id   uuid,
  p_secciones    text[]
) RETURNS jsonb
-- SECURITY DEFINER, VOLATILE, SET search_path = ''
```

- Devuelve un objeto con **solo** las claves pedidas: `ejecutivas`, `costoTi`,
  `equipo`, `contador`, `vendedor`. Las secciones no pedidas se omiten (no se
  devuelven como `null`), para que el servicio no tenga que distinguir
  «no pedida» de «vacía».
- **Llama a las RPC públicas existentes**, no reimplementa SQL: así los
  números, el redondeo y las reglas contables (`privado.metricas_ejecutivas_rango`,
  `privado.costo_ti_rango`, F11, aging) quedan intactos.
- `p_secciones` se valida en SQL: `NOT NULL`, cardinalidad > 0 y subconjunto del
  whitelist. Cada sección se ejecuta con su propio `IF ... THEN`, nunca dentro
  de un `jsonb_build_object` que evalúe las cinco.
- `p_usuario_id` solo se exige y se usa cuando `'vendedor' = ANY(p_secciones)`;
  en el resto se ignora. No se deriva el rol de una matriz genérica: se
  conservan las ramas actuales (admin pide ejecutivas + costo + equipo +
  contador; contador pide contador + costo; gerente equipo; vendedor vendedor).
- `costoTi` es opcional: `EXCEPTION WHEN OTHERS` (acotado a los SQLSTATE
  esperados) devuelve ausencia de la clave y no tumba el dashboard. **Límite
  documentado:** un `statement_timeout` (`query_canceled`) cancela la sentencia
  completa y no se puede rescatar dentro de la función; en ese caso el
  `try/catch` del servicio sigue devolviendo `null`, como hoy.
- `ALTER FUNCTION ... OWNER TO` el mismo owner que
  `public.obtener_metricas_dashboard_ejecutivo`: las RPC internas están
  revocadas de `service_role`, así que el anidamiento funciona por el owner, no
  por el rol del llamador.
- Privilegios: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` y
  `GRANT EXECUTE ... TO service_role`, igual que las RPC que agrega.
- `VOLATILE` porque agrega una función `VOLATILE`
  (`obtener_metricas_vendedor`); no por el `FOR KEY SHARE`, que ya vive dentro
  de esa función.

### 2. Tipos generados

Añadir la firma a `Functions` en `src/compartido/tipos/supabase.ts`, junto a las
RPC del dashboard. Sin `as any`.

### 3. `dashboard-servicio.ts`

`obtenerDashboardPorRol` hace **una** llamada
`rpc('obtener_dashboard_consolidado', …)` con las secciones del rol y mapea
**solo los bloques presentes**:

- `ejecutivas` → `mapearMetricasEjecutivas`.
- `costoTi` → `mapearCostoTiPeriodo` y **se inyecta en `ejecutivas.costoTi`**
  para el admin (hoy `dashboard-servicio.ts:84-85`); en contador se conserva su
  tarjeta (`:233-246`). `DashboardConsolidado` no tiene campo propio de costo
  TI (`tipos/dashboard.ts:236-248`).
- `equipo`, `vendedor`, `contador` → sus mappers.
- Construcción por asignación condicional: nunca claves con `undefined`. Los
  mappers lanzan si reciben `null` (`tipos/dashboard.ts:471,503,516,528`), así
  que no se les pasa una sección ausente.
- El resto del servicio (tarjetas, `produccion`, `distribucionGasto`, filtrado
  por rol, `redireccion`) no cambia.

### 4. Sin cambios

`page.tsx`, `operacion-dashboard.tsx`, `SeccionKpisSii`, `registrarLog`, el
filtro y los esquemas de validación.

## Contratos que se preservan

- Forma y claves de cada JSON, `version: 1`, `periodo` con cuatro fechas,
  `generadoEn`.
- `null` frente a `0` en venta neta, IVA, utilidad, margen, meta y comisión.
- Tarjetas `costo-ti-periodo` (admin) y `costo-ti-periodo-contador`.
- `p_usuario_id` sigue validando vendedor activo dentro de
  `obtener_metricas_vendedor`; no se relaja.
- Filtrado por rol en el servicio y gate de la acción; el log de auditoría
  enumera solo las secciones realmente devueltas.
- `SECURITY DEFINER`, `search_path=''`, `REVOKE`/`GRANT` solo a `service_role`.
- `logs`: un INSERT por acción, append-only, nunca lanza.

## Riesgos y mitigaciones

- **Sección no autorizada.** El servicio pide solo las secciones del rol; la RPC
  no conoce el rol, así que la frontera sigue siendo el servicio y la acción
  (esquema `.strict()`, solo `service_role`). Un test unitario por rol verifica
  el arreglo `p_secciones` y las claves del resultado.
- **`costoTi` en el lugar equivocado.** Se inyecta en `ejecutivas` y se prueba
  la tarjeta de admin y la de contador.
- **Orden de despliegue.** Sin fallback: si el Worker sale antes que la
  migración, el dashboard falla con «function not found». Antes de desplegar se
  ejecuta un preflight contra el remoto:
  `to_regprocedure('public.obtener_dashboard_consolidado(timestamptz,timestamptz,uuid,text[])') IS NOT NULL`,
  `has_function_privilege('service_role', …, 'EXECUTE')` y una llamada real como
  `service_role`. Después se registra la versión en el ledger.
- **Snapshot.** No hay consistencia entre secciones; solo `now()` común. Se
  documenta, no se promete.
- **Amplificación del cliente.** `useQuery` con `staleTime: 0` y el
  sincronizador pueden repetir la acción 1–2 veces por carga
  (`operacion-dashboard.tsx:31-42`, `sincronizador-dashboard-realtime.tsx:34-49`).
  Fuera de alcance: se mide y se decide en otra tanda.

## Verificación

- `tsc --noEmit`, ESLint del diff, mojibake.
- Unitarias focales de dashboard (mappers, tarjetas, esquemas) y **test nuevo
  de `obtenerDashboardPorRol`** con cliente falso: secciones pedidas por rol,
  un solo `rpc`, `Object.keys` del resultado sin claves `undefined`, ningún
  mapper recibe `null`, tarjeta de costo TI en admin y contador.
- **pgTAP nuevo** con fixture de contador (CxC pendiente/vencida, `pagos_ar`,
  CxP, `gastos`):
  - igualdad `consolidado->'ejecutivas'` y `->'contador'` con las RPC
    individuales, con al menos un valor no cero (`arVencidoMxn > 0`);
  - `pg_proc.prosecdef = true` y `proconfig = ARRAY['search_path=']`;
  - llamada real con `SET LOCAL ROLE service_role`;
  - `authenticated` y `anon` reciben `42501`.
- Integración y concurrencia; E2E de `/dashboard` por rol y de KPIs.
- Migración aplicada en local y verificada; después en remoto, preflight,
  ledger y despliegue.

## Rollback

Revertir el commit devuelve el servicio a las RPC individuales. La función
agregada puede quedarse sin uso (no borra datos) o retirarse con una migración
posterior.

## Reconciliación adversarial (ciclo 1)

- **BLOQUEADOR 1 — los mappers lanzan con `null`.** Corregido: la RPC omite las
  secciones no pedidas y el servicio mapea solo las presentes, con asignación
  condicional y sin claves `undefined`.
- **BLOQUEADOR 2 — `costoTi` no tiene campo en `DashboardConsolidado`.** El plan
  lo trataba como bloque suelto y el admin perdía la tarjeta. Corregido: se
  inyecta en `ejecutivas` y se conserva la tarjeta del contador.
- **ACCIONABLE 3 — permisos anidados dependen del owner.** Corregido: `OWNER TO`
  explícito y pgTAP de `prosecdef`, `proconfig`, llamada real como
  `service_role` y `42501` para `authenticated`/`anon`.
- **ACCIONABLE 4 — `p_secciones`/`p_usuario_id` sin validar.** Corregido:
  whitelist, cardinalidad, `p_usuario_id` solo con vendedor y ramas `IF`
  independientes.
- **ACCIONABLE 5 — `WHEN OTHERS` no captura `query_canceled`.** Documentado: un
  timeout cancela la sentencia completa; el `try/catch` del servicio mantiene
  el `null`.
- **ACCIONABLE 6 — contador sin pgTAP.** Añadido fixture con valores no cero.
- **ACCIONABLE 7 — despliegue sin compuerta.** Añadido preflight
  `to_regprocedure` + privilegio + llamada real y versión de migración fijada.
- **TRADE-OFF 8 — `VOLATILE` y snapshot.** Corregida la justificación: se
  mantiene por agregar una función `VOLATILE`; no hay snapshot único entre
  secciones.

## Implementación (2026-12-02)

- Migración `supabase/migrations/20261202130000_dashboard_consolidado.sql`:
  función `SECURITY DEFINER`, `VOLATILE`, `search_path = ''`, owner `postgres`,
  `EXECUTE` solo para `service_role`. Valida arreglo no vacío, whitelist y
  `p_usuario_id` cuando se pide `vendedor`. El costo TI captura cualquier error
  salvaje (no `query_canceled`) y omite la clave.
- Tipos: `obtener_dashboard_consolidado` en `Functions` de
  `src/compartido/tipos/supabase.ts` con `p_usuario_id: string | null`.
- Servicio: `obtenerDashboardPorRol` hace una sola llamada con las secciones
  del rol, mapea solo los bloques presentes e inyecta `costoTi` en
  `ejecutivas`; el contador conserva `costo-ti-periodo-contador`. Se retiraron
  los ayudantes por RPC.
- Pruebas: `tests/unitarias/dashboard-servicio.test.ts` (9 casos: secciones por
  rol, un solo `rpc`, costo ausente o inválido, operador sin llamada y error
  propagado) y `supabase/tests/c9_dashboard_consolidado.test.sql` (13
  aserciones: igualdad por sección, fixture de contador no cero, claves
  pedidas, validaciones, definición endurecida y llamada real como
  `service_role`).
- Resultados locales: `tsc` limpio; ESLint del diff limpio; unitarias completas
  404 archivos / 3 386 pruebas; integración 43/318; pgTAP 13/13.
