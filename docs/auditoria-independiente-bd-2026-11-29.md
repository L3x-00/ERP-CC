# Auditoría independiente de base de datos — 2026-11-29

**Tipo:** verificación de segunda opinión, solo lectura, sobre `docs/auditoria-integral-validada-2026-11-28.md` y `docs/plan-correccion-integrado-bd-2026-11-28.md`.
**Método:** consultas a catálogos de PostgreSQL local (`postgres:17.6`, 283/283 migraciones aplicadas), lectura de migraciones y código, y revisión adversarial con contexto fresco del plan de Vercel y del diff de la primera tanda.
**Limitación crítica:** el proyecto está enlazado a `pwnecbcynnqnvfwmvrnn`, pero `supabase migration list --linked` falla con `LegacyDbConnectError` (sin credenciales de remoto en la sesión). **No se ha podido verificar el remoto.** Toda cifra de esta auditoría es local; las del informe de 2026-11-28 que se citan como remotas no son comparables hoy.

---

## 1. Veredicto de los hallazgos

| Hallazgo | Veredicto local | Evidencia |
|---|---|---|
| RLS activo en todas las tablas `public` | **CONFIRMADO y ampliado**: 94/94 tablas con RLS (informe: 92/92) | `pg_class.relrowsecurity` |
| Políticas | **CONFIRMADO**: 95 (85 SELECT, 5 UPDATE, 3 INSERT, 2 DELETE) | `pg_policies` |
| Grants `TRUNCATE/TRIGGER/REFERENCES` a `anon`/`authenticated` | **CONFIRMADO con precisión**: son **10 tablas × 3 privilegios**, no 30 tablas | `information_schema.role_table_grants` |
| `SELECT` conservado para `authenticated` | **CONFIRMADO**: 77 tablas | ídem |
| 13 constraints `NOT VALID` | **CONFIRMADO exacto**: los mismos 13 nombres | `pg_constraint.convalidated = false` |
| FKs sin índice líder | **CONFIRMADO con deriva**: 245 FKs totales, **142 sin índice líder** en local (informe remoto: 113 sobre 241) | `pg_constraint` + `pg_index.indkey[0]` |
| 8 pares FK críticos de DB-01 sin índice | **CONFIRMADO**: los 8 devuelven `indice = false` | `pg_indexes` / `pg_index` |
| Cascadas que destruyen auditoría | **CONFIRMADO exacto**: `orden_eventos_cambio`, `rfq_eventos`, `rfq_versiones` | `confdeltype='c'` |
| `logs` sin IP/user agent/sesión | **CONFIRMADO**: 10 columnas, ninguna de esas | `pg_attribute` |
| 7 `SECURITY DEFINER` con `search_path` no vacío | **CONFIRMADO exacto**: `es_admin`, `generar_folio_inventario`, `generar_folio_nota_entrega`, `generar_folio_op`, `generar_folio_orden`, `generar_folio_recibo`, `usuario_tiene_permiso` | `pg_proc.proconfig` |
| Realtime | **CONFIRMADO con deriva**: 42 tablas publicadas (informe: ~38); `archivos` no publicada | `pg_publication_tables` |
| `archivos.entidad_id` sin FK, `tema_codigo` libre | **CONFIRMADO** | `pg_constraint` (3 FKs, ninguna desde `entidad_id`) |
| Idempotencia de corridas | **CONFIRMADO con matiz**: solo `UNIQUE(codigo)`; no hay `request_id` en `corridas` | `pg_constraint` |
| Triggers append-only | **CONFIRMADO**: 7 `sin_borrado` (informe: 8; el octavo es de catálogo) | `pg_trigger` |
| Deriva local/remoto | **CONFIRMADO y agravado**: además de grants, difieren tablas (94 vs 92), FKs (245 vs 241), FKs sin índice (142 vs 113) y tablas publicadas (42 vs ~38) | comparación de catálogos |

**No se ha refutado ningún hallazgo confirmado del informe original.** Sí se corrige la precisión de AUD-N-01 (10 tablas, no 30) y se añade la deriva anterior.

---

## 2. Hallazgos nuevos de esta auditoría

1. **DB-01 es viable con CLI 2.109.0.** El plan decía «fuera de transacción, sin mecanismo probado». Se creó una migración temporal con `-- supabase:disable-transaction` y `CREATE INDEX CONCURRENTLY`, se aplicó con `supabase migration up --local`, se comprobó `indisvalid = true`, y se limpió (índice + fila de historial + archivo). Mecanismo validado; no hace falta apply directo del PO para el entorno local.
2. **DB-21 es ambiguo.** Dice «estandarizar `ON DELETE` por dominio» pero su guarda dice «solo documentación + tests, sin cambios de comportamiento». Estandarizar de verdad implicaría `ALTER CONSTRAINT`/recrear FKs. Se adopta la lectura segura: **documentación + pgTAP sin cambiar FKs**; cualquier cambio real de `ON DELETE` queda para una tanda propia.
3. **DB-00 no puede ejecutarse contra remoto.** `pg_stat_statements` existe en local, pero las muestras locales son de pgTAP/E2E, no producción. Los objetivos de −30 % del plan se apoyan en la ventana histórica de 79 días del informe; para medir «antes/después» real hay que dar credenciales de remoto al PO/Codex o ejecutar la consulta desde el dashboard.
4. **DB-03 debe listar 10 tablas, no 30**: `clientes`, `contador_folios`, `cotizacion_lineas`, `documentos_cliente`, `intentos_login`, `lotes_planeacion_correlation`, `permisos_rol`, `pipeline`, `reasignaciones_correlation`, `usuarios`.
5. **`notas_entrega` ya tiene `idx_notas_entrega_creado_por`**, pero no índice sobre `recibido_por_id`; el índice del plan no es duplicado.

---

## 3. Valoración del plan

- **Viable y prioritaria:** DB-01 (8 índices, ya confirmados ausentes), DB-02 (13 constraints, con verificación previa de violaciones), DB-03 (10 tablas, conservando SELECT), DB-14 (7 funciones).
- **Viable pero condicionada:** DB-04 (depende de DB-01 y de medición real), DB-05/DB-06 (código, sin cambios de contrato), DB-09/DB-10/DB-12 (requieren orden estricto y decisiones de retención), DB-18 (RLS de MVs), DB-19 (decisión del PO).
- **Bloqueada:** DB-15 (roles) y DB-19 (particionado con retención de auditoría), tal como el propio plan declara.
- **Corrección obligatoria:** DB-02 no tiene rollback a `NOT VALID` en PG 17; DB-21 debe reformularse como documentación; DB-00 debe declarar que la línea base es histórica y remota.

**Conclusión:** el plan v2.0 es la base correcta, con tres ajustes: precisión en DB-03, reformulación de DB-21 y explicitar la limitación de DB-00. No hay que rehacerlo.

---

## 4. Primera tanda (autorizada, sin esperar)

**DB-01 — índices para las 8 FKs críticas.** Una migración con `-- supabase:disable-transaction` y `CREATE INDEX CONCURRENTLY` sobre:

`facturas(cliente_id)`, `facturas(orden_id)`, `compras(material_id)`, `pipeline(contacto_id)`, `pipeline(proxima_accion_codigo)`, `notas_entrega(recibido_por_id)`, `retrabajos_produccion(material_id)`, `retrabajos_produccion(sesion_id)`.

Aceptación: `pg_index.indisvalid = true` en los 8; pgTAP nuevo; `EXPLAIN` sin `Seq Scan` en los joins representativos; typecheck/lint/unitarias/pgTAP en verde. Sin tocar remoto.

---

## 5. Evidencia reproducibles

```sql
SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relrowsecurity;

SELECT conname FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
JOIN pg_namespace n ON n.oid=t.relnamespace
WHERE n.nspname='public' AND NOT c.convalidated ORDER BY 1;

SELECT table_name FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee IN ('anon','authenticated')
AND privilege_type IN ('TRUNCATE','TRIGGER','REFERENCES');
```
