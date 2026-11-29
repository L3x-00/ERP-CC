# Plan: DB-03 — alinear grants y quitar privilegios peligrosos — 2026-11-29

## 0. Evidencia

- `information_schema.role_table_grants` en **local y remoto**: `anon` y `authenticated` tienen `TRUNCATE`, `TRIGGER` y `REFERENCES` sobre las mismas **10 tablas** (antes se informaron 30 por contar 3 privilegios × 10 tablas): `clientes`, `contador_folios`, `cotizacion_lineas`, `documentos_cliente`, `intentos_login`, `lotes_planeacion_correlation`, `permisos_rol`, `pipeline`, `reasignaciones_correlation`, `usuarios`.
- `SELECT` de `authenticated`: **77 tablas en local, 82 en remoto**. Las 5 extra son `contador_folios`, `documentos_cliente`, `intentos_login`, `lotes_planeacion_correlation`, `reasignaciones_correlation`.
- Uso en código: `contador_folios`, `documentos_cliente`, `lotes_planeacion_correlation` y `reasignaciones_correlation` tienen **0 consultas directas** en `src/`; `intentos_login` tiene 2 (`src/nucleo/autenticacion/limitar-intentos.ts:63,104`) y ambas usan `crearClienteSupabaseAdmin()` (service_role), no `authenticated`. `permisos_rol` sí se lee por el cliente (`obtener-usuario.ts:59`, `obtener-usuario-servidor.ts:62`): **su SELECT se conserva**.
- RLS: 94/94 tablas activo; las policies son `TO authenticated` y no cubren `TRUNCATE`, `REFERENCES` ni `TRIGGER`, así que revocarlos no cambia ningún flujo permitido por PostgREST.

## 1. CLAIM

«Revocar TRUNCATE/TRIGGER/REFERENCES en 10 tablas y SELECT en 5 no rompe flujos de usuario, no debilita RLS y alinea local/remoto.»

## 2. Cambio propuesto

- Migración idempotente, por cada una de las 9 tablas distintas de `usuarios`: `REVOKE ALL ON <tabla> FROM anon, authenticated;` (cubre `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` y `MAINTAIN`), seguido de `GRANT SELECT ON <tabla> TO authenticated;` **solo** para `clientes`, `cotizacion_lineas`, `permisos_rol` y `pipeline`, que son las 4 que tienen SELECT en local. El resto queda sin privileges para `anon`/`authenticated`, como en local.
- **Caso especial `usuarios`:** tiene grants **por columna**. `REVOKE ALL ON TABLE` también los elimina, y `obtener-usuario.ts:35-42` / `obtener-usuario-servidor.ts:38-45` leen 8 columnas con el cliente JWT. Después de revocar se re-otorgan exactamente: `GRANT SELECT (id, email, nombre_completo, rol, activo, creado_en, actualizado_en, ultimo_login_at) ON public.usuarios TO authenticated;` y `GRANT REFERENCES` **no se re-otorga**: `information_schema.column_privileges` lo expandía desde el grant de tabla `Dxtm`; tras `REVOKE ALL` el estado correcto es cero REFERENCES. **`pin_operador` queda sin SELECT**.
- `contador_folios` se revoca aunque el plan maestro lo listaba entre los SELECT conservados: tiene 0 usos directos en `src/` y local ya no tiene ese grant. Es una enmienda justificada al plan maestro.
- `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;` y lo mismo `FOR ROLE supabase_admin`, más `REVOKE ALL ON SEQUENCES FROM anon, authenticated` para ambos roles (las secuencias nuevas hoy heredan `w`, que permite `nextval`/`setval`). Así las tablas y secuencias nuevas creadas por migraciones o Studio no heredan privilegios peligrosos.
- Sin tocar `service_role`, ACLs de RPC ni RLS. Las policies de INSERT/UPDATE/DELETE sobre `pipeline`, `cotizacion_lineas`, `comentarios_registro`, `notificaciones_usuario` y `usuarios` quedan inertes, igual que hoy en local; los writes van por RPC `SECURITY DEFINER`/service_role.
- pgTAP: para **las 10 tablas**, incluida `usuarios`, `has_table_privilege('anon'|'authenticated', tabla, 'TRUNCATE|REFERENCES|TRIGGER|INSERT|UPDATE|DELETE') = false`; para las 4 con SELECT conservado, `= true`; para las otras, `SELECT=false`. Para `usuarios` además: `has_column_privilege(...)=true` en las 8 columnas permitidas, `false` en `pin_operador`, y `has_column_privilege(col,'REFERENCES')=false` en las 10 columnas. **Limitación declarada:** en local gran parte ya está así, así que esas aserciones no prueban el delta remoto; el gate real es `relacl`/`aclexplode` + `column_privileges` post-apply.
- RPCs que consumen las tablas de correlación sin SELECT: `crear_lote_y_programar_planeacion` y `reclamar_proceso_operador`/`reasignar_partida_operador`, todas `SECURITY DEFINER` con `EXECUTE` restringido; `intentos_login` se lee solo desde `crearClienteSupabaseAdmin()` (`src/nucleo/autenticacion/limitar-intentos.ts:63,104`).
- E2E: `dashboard-roles.spec.ts` se salta sin `E2E_DASHBOARD_*` y esos secretos no están en CI, así que **no es gate**. Se usa pgTAP + integración de permisos, y se reporta la limitación.

## 3. Riesgos

- Un `authenticated` con conexión directa (no PostgREST) pierde capacidades que RLS ya no podía controlar: ese es el objetivo.
- El remoto ya tiene los mismos 3 privilegios peligrosos; la migración es no-op ahí para esos y sí quita los 5 SELECT.
- No se toca `service_role` ni ACLs de RPC.

## 4. Aplicación remota

Este PR **no aplica nada en remoto**. Requiere autorización explícita y `dangerous-actions`: son cambios de permisos en producción. La verificación post-apply compara `relacl`/`aclexplode` y `column_privileges` en ambos entornos (no solo `role_table_grants`, que no ve privilegios por columna ni defaults; CUELLOS §13).

## 5. Reglas intocables

CRIT-2, P6/P7, P10, lotes 2+: sin cambios de código ni de reglas. E2E de login por rol (vendedor/contador/operador) en CI.

## 6. Incidencia local y pendiente

- ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin falla con permission denied to change default privileges cuando lo ejecuta postgres (no es superusuario ni tiene membership). La migración lo envuelve en DO con pg_has_role(...) y lo omite; en remoto puede ocurrir lo mismo. **Pendiente del PO:** ejecutar esos dos ALTER DEFAULT PRIVILEGES desde un rol con membership (dashboard) o confirmar que Studio no crea tablas en public.
- Verificado: pgTAP 169/169, suite completa 132 archivos / 2790 pruebas e integración 43/317 en verde tras el cambio.

## 7. Cross-review del diff

- Sin BLOCKER. El login lee solo las 8 columnas re-otorgadas; no hay vistas `security_invoker` ni RPC invoker que necesiten los privilegios revocados.
- HIGH documentado: `REVOKE ALL ON TABLES` en los defaults de `postgres` suena extremo, pero el defacl anterior ya solo daba `Dxtm` (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) a anon/authenticated: no había SELECT/DML por defecto que quitar. Cada tabla nueva debe declarar sus GRANT explícitos (patrón ya usado por `20260921000004_grants_base_instalacion_limpia.sql`). Los defaults de `supabase_admin` siguen con `arwdDxtm` y EXECUTE sobre funciones: queda pendiente del PO.
- MEDIUM corregido: la guarda usa `to_regrole(...) IS NOT NULL` para no fallar en Postgres sin ese rol.
- MEDIUM declarado: 5 aserciones SELECT son vacuas en local; el gate real es `relacl`/`column_privileges` post-apply en remoto.
