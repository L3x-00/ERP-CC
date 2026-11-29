# Plan: verificación remota y primera tanda de base de datos — 2026-11-29

## 0. Estado verificado (solo SELECT)

- Repo `main` = `916aa22`, limpio. `node_modules/.bin` presente. Cloudflare `https://erp-cc.cc-manufacturing.workers.dev/` responde. Vercel solo aparece en menciones documentales/test intencionales.
- `supabase projects list`: `ERP-CC` / `pwnecbcynnqnvfwmvrnn`, activo. `supabase db query --linked "select 1 as ok"` → `ok=1`.
- `supabase migration list --linked` falla con `LegacyDbConnectError`: la API de consultas funciona; la conexión directa a Postgres remoto necesita contraseña de BD.
- Catálogo local/remoto coincide en: 94 tablas, 94 con RLS, 95 políticas, 245 FKs, 13 constraints `NOT VALID`, 3 cascadas de auditoría, 7 `SECURITY DEFINER` con `search_path` no vacío, 42 tablas en Realtime, 10 tablas con grants peligrosos.
- Deriva: `migraciones_aplicadas` 283 local vs 277 remoto; `SELECT` de `authenticated` 77 local vs 82 remoto.
- Los 8 pares candidatos no tienen índice líder en ningún entorno. `retrabajos_produccion.catalogo_material_id` tampoco y es la FK real usada en costeo (auditoría §5.2); `material_id` apunta a `materiales` legacy y tiene 0 filas no nulas.

## 1. Hallazgos confirmados y correcciones a los documentos de entrada

- Confirmados en ambos entornos: todos los anteriores salvo los dos puntos siguientes.
- **Corrección A (deriva de migraciones):** no es deriva de esquema. Las 6 migraciones faltantes `20261128100000…150000` ya están aplicadas por otros medios: las 2 tablas nuevas existen con RLS, la columna `reasignacion_correlation_id` existe y el hash normalizado de las 4 RPC implicadas es idéntico local↔remoto, con ACLs idénticas. Falta solo el *ledger*. Arreglo: verificar huella y luego `supabase migration repair --status applied <versiones> --linked` (CUELLOS §83/§87). **No re-ejecutar** esas migraciones: contienen `DROP FUNCTION`/`CREATE`/`REVOKE`/`GRANT`.
- **Corrección B (deriva de grants):** las 5 tablas con `SELECT` extra en remoto (`contador_folios`, `documentos_cliente`, `intentos_login`, `lotes_planeacion_correlation`, `reasignaciones_correlation`) no se arreglan con las 6 migraciones: ninguna contiene `GRANT/REVOKE` de tabla. Va en DB-03 con prueba de que la app accede por RPC `SECURITY DEFINER`.
- **Corrección C (métrica):** 142 FKs sin índice líder **excluye índices parciales**; incluyéndolos son 117 (113 validados + 4 de las 2 tablas nuevas). Consulta usada:

```sql
WITH fk AS (
  SELECT c.conrelid, a.attnum
  FROM pg_constraint c
  JOIN pg_class t ON t.oid=c.conrelid
  JOIN pg_namespace n ON n.oid=t.relnamespace
  JOIN LATERAL unnest(c.conkey) WITH ORDINALITY k(attnum,ord) ON true
  JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
  WHERE n.nspname='public' AND c.contype='f' AND k.ord=1
)
SELECT count(*) FROM fk f WHERE NOT EXISTS (
  SELECT 1 FROM pg_index i
  WHERE i.indrelid=f.conrelid AND i.indkey[0]=f.attnum AND i.indpred IS NULL
);
```

Sin `AND i.indpred IS NULL` da 117. Un índice parcial no sirve para el chequeo de FK, por eso se usa la primera definición.
- **Corrección D (DB-00):** la línea base remota se verificó: ~206 647 ms `obtener_carga_capacidad_diaria`, 78 083 ms `pausar_sesiones`, 54 764 ms dashboard, 39 678 ms KPI. Ya no depende de datos históricos.

## 2. Tanda 1 — DB-01: 8 índices de FKs críticas

Pares definitivos (8): `facturas(cliente_id)`, `facturas(orden_id)`, `compras(material_id)`, `pipeline(contacto_id)`, `pipeline(proxima_accion_codigo)`, `notas_entrega(recibido_por_id)`, `retrabajos_produccion(material_id)` → **se sustituye** por `retrabajos_produccion(catalogo_material_id)`, y `retrabajos_produccion(sesion_id)`. Resultado final: 7 pares originales + `catalogo_material_id`. **`material_id` queda fuera**: apunta a `materiales` legacy y tiene 0 filas no nulas; la FK real de costeo es `catalogo_material_id`.

- **Un `CREATE INDEX CONCURRENTLY` por archivo**, cada uno en su propia migración. Sin encabezado mágico: el CLI 2.109.0 no contiene `disable-transaction`; lo que funciona es una sentencia por archivo, verificado en CI con run `46312541227` (`SQLSTATE 25001` al haber dos).
- Gate local: `supabase migration up --local` ejecuta sentencias sueltas y puede aprobar lo que CI rechaza; por eso se valida además con `db push` contra base desechable o con el run de CI.
- Aceptación: (a) pgTAP con 8 comprobaciones combinadas de existencia, `indisvalid=true` y columna líder; (b) índice usable con `enable_seqscan=off`. **No se exige «EXPLAIN sin Seq Scan»**: las tablas tienen 0–4 filas y el planner siempre elige Seq Scan. DB-01 es preventivo, no una optimización medida.
- **Runbook de índice inválido:** si queda `indisvalid=false`, `DROP INDEX CONCURRENTLY IF EXISTS <nombre>` en archivo de una sola sentencia y reintento. En remoto, `statement_timeout=120000` y `lock_timeout=0`. Se prefiere `db push` con los archivos de una sola sentencia (funciona en CI y registra el ledger). Si se aplica con `psql -c "SET statement_timeout=0" -c "SET lock_timeout='5s'" -c "CREATE INDEX CONCURRENTLY …"` (cada `-c` es su propia transacción; agruparlos en un archivo falla con 25001), **hay que registrar inmediatamente cada versión con `supabase migration repair --status applied <version> --linked`** para no recrear la deriva de B1.
- Precondiciones remoto: conexión directa 5432 (no pooler), 0 transacciones largas y 0 slots activos, 0 índices inválidos preexistentes, 0 colisiones de nombre, verificación final de `indisvalid`. Rollback: `DROP INDEX CONCURRENTLY`. Un índice no muta datos: no hace falta backup de datos.
- Los 13 `NOT VALID` **no** bloquean DB-01: los 3 FKs `NOT VALID` no están entre los 8 pares y crear índice no valida FKs.

## 3. Cuestionamiento adversarial (ciclo 1)

Modelo: `opengateway/deepseek/deepseek-v4.1-flash-eco` (verificado en catálogo), rol solo revisor. CLAIM: «DB-01 no rompe reglas de negocio ni RLS y es ejecutable en CI». 11 hallazgos: 2 BLOCKER, 4 HIGH, 3 MEDIUM, 2 LOW. Reconciliados en §1–§2:

| Hallazgo | Resolución |
|---|---|
| B1 ledger remoto | Separado en ticket de `repair`, fuera de DB-01 |
| B2 grants | Separado en DB-03 |
| H3 encabezado inerte | Eliminado del mecanismo; una sentencia por archivo es la regla (run `46312541227`). CUELLOS §89 **se crea en la tanda** (en `main` salta de §88 a §90) |
| H4 índice inválido | Runbook añadido |
| H5 EXPLAIN | Criterio sustituido; DB-01 declarado preventivo |
| H6 columna equivocada | `catalogo_material_id` sustituye a `material_id` |
| M7 metodología 142/117 | Publicada |
| M8 precondiciones remoto | Añadidas |
| M9 gate local | Añadida nota |
| L10/L11 | Wording corregido |

Ciclo 2: verificación corta del plan corregido con el mismo modelo antes de escribir código.

## 4. Tandas siguientes (no incluidas)

- DB-02: validar 13 constraints (0 violaciones comprobadas antes).
- DB-03: `REVOKE SELECT` en 5 tablas + revoke de `TRUNCATE/TRIGGER/REFERENCES` en 10, previa prueba de que la app no los necesita.
- Ledger: `migration repair` de 6 versiones previa verificación de huella.
- DB-04/05/06: optimización de RPC/captura con medición remota.

## 5. Reglas intocables

CRIT-2, P6/P7, P10, lotes de 2+ ítems y flujos de PR #345–#355. DB-01 no cambia código, constraints ni políticas.

## 6. Reparación del ledger remoto (ejecutada 2026-11-29)

- Operación autorizada por el PO con la skill `dangerous-actions`: INSERT de 6 filas en `supabase_migrations.schema_migrations` del remoto vía `supabase db query --linked`. No se re-ejecutó ninguna migración ni se tocó datos de negocio.
- Versiones: `20261128100000` … `20261128150000`, con `name` tomado de los archivos locales y `statements='{}'` (solo metadato). `ON CONFLICT DO NOTHING`; el ledger remoto pasó de 277 a **283** filas.
- Huella verificada antes del INSERT: 2 tablas nuevas con RLS y columna `reasignacion_correlation_id`; md5 normalizado (sin comentarios ni espacios) de las **5** RPC implicadas idéntico en local y remoto; índice `idx_reclamos_reasignacion_correlation`, comentarios, constraints y DML de `20261128130000` verificados por el revisor adversarial.
- Quedan **10 migraciones pendientes en remoto** (`20261129230000`…`20261129232000`), que son los PR #360/#361/#362 y deben aplicarse por el PO. `supabase db push --linked --dry-run` no pudo ejecutarse: falta `SUPABASE_DB_PASSWORD` para conexión directa 5432.
- Rollback: `DELETE FROM supabase_migrations.schema_migrations WHERE version BETWEEN '20261128100000' AND '20261128150000'` (solo si se decide revertir el registro).

## 7. Aplicación remota y sincronización final (2026-11-29)

- El PO autorizó aplicar en remoto todas las migraciones pendientes. `supabase db push --linked` sigue sin conexión directa (falta `SUPABASE_DB_PASSWORD`), así que se aplicó cada archivo con `supabase db query --linked --file`, que sí funciona.
- Orden aplicado: 8 migraciones DB-01 (una sentencia `CREATE INDEX CONCURRENTLY` por archivo), DB-02 (13 `VALIDATE CONSTRAINT` con guardas) y DB-03 (`REVOKE ALL` + re-otorgamiento de columnas y defaults). Después se registraron las 10 versiones en `supabase_migrations` con su `name` y `statements='{}'`.
- Verificación remota: 8 índices `idx_db01_*` con `indisvalid=true`; 0 constraints `NOT VALID`; 0 privilegios peligrosos para `anon`/`authenticated`; `SELECT` de `authenticated` en las mismas 4 tablas; 8 columnas de `usuarios` con SELECT y `pin_operador` sin él.
- Ledger: local 293 / remoto 293, con el **mismo conjunto de versiones** (sin diferencias en ningún sentido). Catálogo comparado 14/14 métricas iguales; FKs sin índice líder bajaron de 142 a 134 en ambos entornos.
- Rollback de los INSERT de ledger: `DELETE FROM supabase_migrations.schema_migrations WHERE version >= '20261129230000'`. Los cambios de esquema no se revierten automáticamente.
