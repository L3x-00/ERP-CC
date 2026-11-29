# Plan de Corrección Integrado de Base de Datos — ORCA MFG ERP

**Fecha:** 2026-11-28
**Versión:** 2.0 — corregido tras re-verificación adversarial de los dos documentos
**Entrada:** `docs/auditoria-integral-validada-2026-11-28.md`
**Verificación independiente (2026-11-29):** `docs/auditoria-independiente-bd-2026-11-29.md` — confirma los hallazgos contra el catálogo local (283/283 migraciones) y ajusta DB-00, DB-03 y DB-21.
**Objetivo:** datos más rápidos en cálculo y captura, consistentes, auditables y con privilegios mínimos, **sin arriesgar el sistema**.
**Enfoque:** mejoras incrementales, reversibles y verificables; sin reescritura de historia ni ventanas de inactividad.

---

## 0. Resultado de la re-verificación

El plan v1.0 fue sometido a tres revisiones independientes (seguridad de migraciones, cobertura auditoría↔plan y riesgo operativo). Veredicto: **no era seguro ejecutarlo tal cual**. Correcciones aplicadas en esta versión:

| Situación | Corrección |
|---|---|
| AUD-004 (FKs/`ON DELETE`) no tenía tarea | Nueva **DB-21**. |
| DB-13 reintroducía AUD-011, retirado por `EXPLAIN` | **Eliminada**. |
| DB-17 reintroducía AUD-010, retirado como plataforma | **Eliminada**; DB-17 pasa a ser solo verificación de publicación dentro de DB-16. |
| DB-07 etiquetaba AUD-008 (retirado) | Relabeled como *hardening preventivo*; sin ID de hallazgo. |
| DB-02 proponía rollback `ALTER CONSTRAINT … NOT VALID` | **Inexistente en PG 17**: eliminado; rollback real documentado. |
| DB-08 bloqueaba borrado antes de DB-11 crear la RPC de escape | **Reordenado**: DB-11 → DB-08 → DB-09. |
| DB-03 proponía quitar `SELECT` a `authenticated` | **Corregido**: conservar SELECT; revocar solo escritura/TRUNCATE/TRIGGER/REFERENCES. |
| DB-19 particionaba con PK `id uuid` simple y DB-18 usaba MVs como fuente | **Rediseñadas** como expand/contract y caché no autoritativa. |
| Métricas inventadas (511 487 ms, −60 %, p95 < 25/15 ms) | Alineadas a la línea base validada. |

---

## 1. Principios rectores

1. **Medir antes de cambiar.** Toda optimización parte de `pg_stat_statements`/`EXPLAIN ANALYZE`.
2. **Expandir antes que contraer.** Columnas/índices/funciones nuevas primero; retirar solo tras verificar.
3. **Auditoría inmutable.** Los eventos no se sobreescriben ni se borran por cascada; la retención decide el PO.
4. **Contrato de locks único.** Orden documentado, advisory locks con clave determinista y pruebas ABBA.
5. **Idempotencia con nombres existentes.** Reutilizar `solicitud_id`/`corridas_codigo_unico`; no inventar claves sin semántica.
6. **Menor privilegio sin romper `authenticated`.** RLS y grants se alinean entre local y remoto; las policies actuales son `TO authenticated` (95).
7. **Costos congelados.** Reportes financieros leen snapshots.
8. **Cambios en línea con rollback real.** `CREATE INDEX CONCURRENTLY` fuera de transacción, backfills por lotes y verificaciones de validez.

---

## 2. Métricas base y objetivos (corregidos)

| Métrica | Línea base validada | Objetivo | Plazo |
|---|---|---|---|
| `obtener_carga_capacidad_diaria` | 3 060 llamadas · 181 087 ms · 59,2 ms/media | **−30 % `mean_exec_time`** (según informe §7) | Fase 1 |
| `pausar_sesiones_jornada_excedida` | 7 004 · 73 758 ms · 10,5 ms/media | −30 % media | Fase 1 |
| `obtener_metricas_dashboard_ejecutivo` | 1 790 · 54 662 ms · 30,5 ms/media | −30 % media | Fase 2 |
| `obtener_kpis_sii` | 1 004 · 39 583 ms · 39,4 ms/media | −30 % media | Fase 2 |
| Roles de BD | `supabase_admin` 31,98 M ms (WAL/platform) · `authenticator` **735,1 k ms** (PostgREST) · `postgres` **511,7 k ms** (auditorías y RPC) | −30 % en `postgres` | 30 días |
| FKs sin índice líder | 113 (7 críticas de negocio, 8 columnas FK) | 0 críticas; resto documentado | Fase 1 |
| Constraints `NOT VALID` | 13 en `public` | 0 en `public` | Fase 1 + revalidación Fase 2/3 |
| Deadlocks | 0 en snapshot; contrato probado en pgTAP | 0 en suite ABBA | Fase 2 |
| Grants peligrosos | `TRUNCATE/TRIGGER/REFERENCES` y escritura para `anon`/`authenticated` en remoto | 0, **conservando SELECT** | Fase 1 |
| Eventos de auditoría perdidos | Cascadas en `orden_eventos_cambio` y `pipeline→rfq_*` | 0 | Fase 2 |
| Deriva grants local/remoto | `permisos_rol` 4 vs 7 privilegios | 0 diferencias en CI | Fase 3 |

> Nota: los objetivos de p95 se fijan **después** de DB-00, no antes de medir. No se han inventado umbrales.

---

## 3. Dependencias y orden seguro

```text
DB-00 / DB-00b  (línea base)
   │
   ├── DB-01 (índices, FUERA de transacción)
   ├── DB-02 (validar 13 constraints; sin rollback NOT VALID)
   ├── DB-03 (revocar escritura/TRUNCATE, conservar SELECT)
   ├── DB-21 (estandarizar ON DELETE + pgTAP)
   │
   └──► DB-04 (optimizar RPC; depende de DB-01)
        DB-05 (lotes ordenados con Promise.all)
        DB-06 (listas blancas desde tipos + E2E)

DB-11 (RPC de mantenimiento CON GUC) ──► DB-08 (trigger anti-borrado) ──► DB-09 (archivar + quitar cascadas)
                                                                     ├──► DB-10 (idempotencia/retrabajo)
                                                                     ├──► DB-12 (IP/UA en logs)
                                                                     └──► DB-19 (particionado expand/contract, tras decisión PO)

DB-14 (search_path + CI) ──► DB-15 (roles; BLOQUEADO hasta hook/claims verificados)
DB-16 (Storage + Realtime verificado) ──► DB-18 (caché MVs no autoritativa)
DB-20 (checklist CI reforzado)
```

**Reglas de orden:**
- DB-01 antes de DB-04 (los índices cambian planes).
- **DB-11 antes de DB-08**: no se puede bloquear borrado físico sin RPC de escape.
- **DB-09 archiva/desvincula antes de quitar cascadas**, y solo en tablas de auditoría; no tocar cascadas operativas.
- DB-19 requiere decisión del PO sobre retención vs. auditoría inmutable.

---

## 4. Fase 0 — Instrumentación (sin cambios productivos)

| ID | Tarea | Aceptación |
|---|---|---|
| DB-00 | Capturar `pg_stat_statements` por rol/RPC y `EXPLAIN (ANALYZE, BUFFERS)` de las 4 RPC críticas. | Plan adjunto al PR; solo `SELECT`. **La línea base de −30 % es la ventana histórica remota del informe; en esta sesión el remoto no es accesible (`LegacyDbConnectError`), así que solo se puede medir en local o desde el dashboard.** |
| DB-00b | Panel con latencia por RPC, lock waits, deadlocks y WAL. | Lock waits/deadlocks se toman de `pg_stat_activity`/logs, no solo de `pg_stat_statements`. |

---

## 5. Fase 1 — Velocidad de cálculo y captura (quick wins)

| ID | Acción | Aceptación | Guarda / rollback |
|---|---|---|---|
| **DB-01** | `CREATE INDEX CONCURRENTLY` en `facturas(cliente_id)`, `facturas(orden_id)`, `compras(material_id)`, `pipeline(contacto_id)`, `pipeline(proxima_accion_codigo)`, `notas_entrega(recibido_por_id)`, `retrabajos_produccion(material_id)`, **y índice separado `retrabajos_produccion(sesion_id)`**. Los 8 están ausentes en local (auditoría 2026-11-29). | `EXPLAIN` sin `Seq Scan`; `pg_index.indisvalid=true` en los 8. | **Mecanismo verificado en local y corregido en CI:** encabezado `-- supabase:disable-transaction` y **una sola sentencia `CREATE INDEX CONCURRENTLY` por archivo** (8 migraciones). El CLI de CI usa modo pipeline y rechaza la segunda sentencia concurrente con `SQLSTATE 25001`. Sin `IF NOT EXISTS` en reintentos: si queda inválido, `DROP INDEX CONCURRENTLY` + recreate. Crear índice **no valida** FKs `NOT VALID`. |
| **DB-02** | Validar las 13 constraints `NOT VALID` de `public`: `materiales_stock_no_negativo`, `partidas_orden_produccion_producida_no_excede_solicitada`, `cuentas_por_cobrar_mxn_tc_uno`, `pagos_ar_mxn_tc_uno`, `notas_entrega_firma_url_segura`, `reclamos_proceso_operador_horas_check`, `registros_avance_*` (2), `movimientos_inventario_entrada_compra_cantidad_check`, FKs `movimientos_inventario_orden_fk`, `reservas_material_orden_fk`, `pagos_ar_cuenta_bancaria_fk`, `pipeline_seguimiento_con_accion`. | 13 `convalidated=true`; 0 violaciones previas con `SELECT`. | `VALIDATE CONSTRAINT` toma `SHARE UPDATE EXCLUSIVE` (y `ROW SHARE` en referenciada): **no bloquea DML**, sí DDL. **No existe rollback a `NOT VALID` en PG 17**; si es indispensable, `DROP CONSTRAINT` + `ADD CONSTRAINT … NOT VALID` con lock breve. Fuera de alcance: `realtime.messages`. |
| **DB-03** | Revocar `TRUNCATE, TRIGGER, REFERENCES` y cualquier `INSERT/UPDATE/DELETE` sobrante a `anon`/`authenticated`; **conservar `GRANT SELECT`** en `permisos`, `permisos_rol`, `clientes`, `pipeline`, `cotizacion_lineas`, `contador_folios`. Comparar grants local/remoto antes y después. **El alcance real son 10 tablas, no 30** (el informe contó 3 privilegios × 10 tablas): `clientes`, `contador_folios`, `cotizacion_lineas`, `documentos_cliente`, `intentos_login`, `lotes_planeacion_correlation`, `permisos_rol`, `pipeline`, `reasignaciones_correlation`, `usuarios`. | `role_table_grants` idéntico en ambos entornos; E2E de login vendedor/contador/operador (menú y permisos intactos). | La matriz RBAC admin ya usa `service_role`; el riesgo real son `obtener-usuario.ts:58-61` y `obtener-usuario-servidor.ts:61-64`, que sí necesitan SELECT. RLS no cubre TRUNCATE/REFERENCES/TRIGGER. |
| **DB-21** (nueva) | Documentar la política `ON DELETE` por dominio (cliente→RESTRICT, material en catálogo→RESTRICT, eventos→sin cascada) y agregar pgTAP con los 5 casos críticos de borrado. **Sin `ALTER CONSTRAINT` ni cambios de comportamiento**: la auditoría independiente detectó que «estandarizar» y «sin cambios» eran contradictorios; se adopta la lectura segura. Un cambio real de `ON DELETE` va en una tanda propia. | 241 FKs documentadas por dominio; pgTAP en verde. | Solo documentación + tests; sin cambios de comportamiento. Cubre **AUD-004**, antes sin tarea. |
| **DB-04** | Optimizar las 4 RPC con base en DB-00. | −30 % `mean_exec_time`; mismos resultados en pgTAP. | `CREATE OR REPLACE` **conserva owner y ACL** si la firma es idéntica: re-aplicar `REVOKE/GRANT` solo si hay `DROP+CREATE` o cambio de firma. No renombrar parámetros (caso `p_actor`/`p_actor_id`). Conservar columnas de retorno de `obtener_carga_capacidad_diaria`. Copiar el cuerpo de la última migración que redefine cada función. |
| **DB-05** | Paralelizar **solo lotes con ids ya conocidos**: `const lotes = await Promise.all(...); lotes.flat()` conservando orden por índice. | Misma salida; E2E de propuesta y cliente en verde; p95 medido. | Concurrencia 2–4 y circuit breaker; `catch` devuelve `null` como hoy; **no paralelizar** cadenas dependientes (revisiones→ítems, autorización→datos) ni la verificación de permisos. Evitar saturar `obtener_carga_capacidad_diaria`. |
| **DB-06** | Proyección explícita de columnas en servicios con `.select('*')`, derivando la lista blanca de `src/compartido/tipos/supabase.ts` y los mappers. | Typecheck + E2E de PIN, catálogos y propuesta. | Columnas obligatorias a conservar: `pin_operador`, `pin_cambiado_en`, `ancho_mm`, `largo_mm`, `snapshot_cabecera`, `requiere_revision_*`, `prefijo_corrida`, `tarifa_hora`, `estacion_tarifa`, `firma_cliente_url`, `motivo_anulacion`. Verificar `information_schema.column_privileges` especialmente en `logs` y `sesiones_trabajo`. |
| **DB-07** *(hardening, no corrección de hallazgo retirado)* | Publicar contrato de locks y ejecutar suite ABBA de los 5 pares críticos. | 0 deadlocks; pgTAP en verde. | No cambia comportamiento; el orden de locks ya existe y está probado en parte. |

**Checkpoint Fase 1:** repetir DB-00; PR por corte con typecheck, lint, Vitest focal, pgTAP focal y evidencia. El PO fusiona.

---

## 6. Fase 2 — Consistencia y trazabilidad

| ID | Acción | Aceptación | Guarda |
|---|---|---|---|
| **DB-11** *(va primero)* | Crear `privado.mantenimiento_append_only` con `SECURITY DEFINER`, `search_path=''`, verificación de permiso de actor, `set_config('sii.mantenimiento','on',true)`, bitácora en `logs` y `correlation_id`. | GUC vuelve a `off` tras la RPC; limpiezas migradas a esta función. | Usar `true` (local), nunca `false` con pooling; sin `session_replication_role=replica` (desactiva cascadas de FK, CUELLOS §123). |
| **DB-08** *(después de DB-11)* | Soft delete y trigger anti-borrado con GUC `sii.mantenimiento`. Incluir en el mismo corte el cambio de `generar-pdf-revision.ts:243` de `delete()` a `vigente=false`/`retirado_en`. | 0 `DELETE` directos en esas tablas; compensación de PDF ya no lanza. | El trigger `BEFORE DELETE` de archivado (DB-09) debe dispararse **antes** del bloqueo. Owner/superuser también queda sujeto al GUC. |
| **DB-09** | Archivar/desvincular eventos y versiones **antes** de quitar cascadas de auditoría: `orden_eventos_cambio`, `rfq_eventos`, `rfq_versiones`, `pipeline→cotizacion_lineas/rfq_items`. **No tocar** cascadas operativas (`partidas_nota_entrega`, etc.). | Borrar orden/RFQ de prueba conserva auditoría; E2E nuevo de `retirar-oportunidad`; `entregas-flujo` en verde. | `retirar-oportunidad.ts:67` depende hoy de cascadas: crear trigger de archivado primero o el retiro falla por FK. Trigger `BEFORE DELETE`, `SECURITY DEFINER`, `search_path=''`. |
| **DB-10** | Definir semántica de idempotencia/retrabajo reutilizando `solicitud_id` (notas, pagos, retrabajos, consumos) y `corridas_codigo_unico`; solo añadir `request_id` donde no exista. | Doble clic y reintento tras completar no duplican; se documenta cuándo sí se permite nueva corrida. | `UNIQUE(request_id) WHERE request_id IS NOT NULL` con `ON CONFLICT` usando el **mismo predicado**. AUD-009 se reformula: no es “sin idempotencia”, es “política de reintento no documentada”. |
| **DB-12** | Agregar `direccion_ip`, `user_agent`, `sesion_id` a `logs`, con `GRANT SELECT/INSERT` **por columna** en la misma migración y entrega explícita desde la Server Action (`headers()`). | Registro de prueba con IP; `column_privileges` verificados. | IP/UA son datos personales: definir retención. Sin backfill necesario (defaults NULL). |
| **DB-20** *(checklist reforzado, ver también Fase 3)* | Ampliar checklist de CI con los casos reales. | Ver sección 9. | El clasificador `catalogo-pruebas.mjs:191` ya escala migraciones a `pgtap: true`; agregar patrones `total` para `src/nucleo/autenticacion/` y `src/modulos/permisos/`. |

**Checkpoint Fase 2:** auditoría inmutable verificada, 0 duplicados por reintento, IP en logs; re-validar constraints tras los cambios de esquema (DB-02 queda desactualizado si no se repite).

---

## 7. Fase 3 — Arquitectura (condicionada)

| ID | Acción | Aceptación | Guarda / estado |
|---|---|---|---|
| **DB-14** | Homogeneizar `search_path=''` en las 7 funciones con `proconfig` no vacío; CI verifica `proconfig`, GRANTs y columnas. | 0 diferencias; CI falla ante drift. | VIABLE. |
| **DB-15** | Roles por dominio. | — | **BLOQUEADO.** Las 95 policies son `TO authenticated`; `es_admin()` tiene EXECUTE solo para `authenticated`; el hook `custom_access_token` está desactivado en `config.toml`. Requiere: activar/probar hook, `GRANT <rol> TO authenticator` y `GRANT authenticated TO <rol>` (o reformular las 95 policies), replicar GRANTs de tabla **y columna**, pgTAP completo por rol y E2E de login. Mientras tanto: mantener `service_role` y `SECURITY DEFINER` con chequeo de permiso. |
| **DB-16** | Conciliación Storage↔`archivos` en dos fases: marcar `retirado_en` → verificar 0 referencias (`reemplaza_a`, `vigente`) → borrar objeto. Agregar catálogo de `tema_codigo` y FK lógica verificable de `entidad_id`. | 0 huérfanos; PDFs retirados conservan cadena. | No borrar objeto en la misma transacción de la marca. |
| **DB-17** *(convertida en verificación dentro de DB-16)* | `SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime'` antes de cualquier cambio; inventario de canales usados en `src/`. | Unión de tablas susceptibles intacta; smoke E2E por canal. | **No eliminar publicaciones “por WAL”.** Una tabla no publicada invalida todo el canal (CUELLOS §67). ~38 tablas están suscritas; `archivos` no; `orden_eventos_cambio` no meterse. |
| **DB-18** | Caché **no autoritativa** para dashboards/KPIs: vistas materializadas con `REVOKE SELECT` a `anon/authenticated`, refresh solo vía función `SECURITY DEFINER`, campo `refresgado_en` en la respuesta. | Misma salida; latencia medida; frescura explícita. | Las MVs **no aplican RLS** y `REFRESH` toma `ACCESS EXCLUSIVE` (o `EXCLUSIVE` si `CONCURRENTLY`, con UNIQUE no parcial). Prohibir su uso para costeo, cobros o decisiones contables. Si se requiere RLS por fila, usar vista normal con `security_invoker=true`. Sin objetivo p95 inventado. |
| **DB-19** | Particionado expand/contract de `logs`, `orden_eventos_cambio` y `movimientos_inventario`: tabla nueva `PARTITION BY RANGE (creado_en)` con `PRIMARY KEY (creado_en, id)`, copia por lotes, swap, índices `CREATE INDEX ON ONLY padre` + `CREATE INDEX CONCURRENTLY` por partición + `ALTER INDEX … ATTACH PARTITION`. | Consultas por rango con `partition pruning`; 0 FKs entrantes verificadas; decisión del PO sobre retención. | Una PK `id uuid` simple **no es válida** en tabla particionada; no se puede convertir con `ALTER TABLE`. No usar `CONCURRENTLY` en el padre. **Retención de `orden_eventos_cambio` contradice DB-09**: separar y pedir autorización antes de borrar particiones de auditoría. |
| **DB-20** | Checklist de CI reforzado. | Ver sección 9. | — |

---

## 8. Matriz de riesgos del plan (corregida)

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| DB-15 rompa RLS por roles nuevos | Alta si se ejecuta | **Crítico** | Bloqueado hasta hook/claims + pgTAP por rol. |
| DB-08 sin RPC de escape | Cierto en v1 | **Alto** | DB-11 primero + GUC local. |
| DB-09 rompa retiro de oportunidad por FK | Media | **Alto** | Archivar antes de quitar cascada + E2E nuevo. |
| DB-18 exponga datos por MV sin RLS | Media | **Alto** | `REVOKE SELECT`, refresh `SECURITY DEFINER`, solo caché. |
| DB-19 destruya auditoría | Media | **Alto** | Decisión PO; partición separada de retención. |
| DB-03 vacíe permisos de no-admin | Media | **Alto** | Conservar SELECT; E2E de login por rol. |
| DB-01 índice inválido por timeout | Media | Medio | Sin transacción, `indisvalid`, sin `IF NOT EXISTS`. |
| DB-02 creepa backlog | Bajo | Medio | `NOT VALID` sí aplica a filas nuevas; re-validar tras Fase 2/3. |
| DB-05 cambie orden/contrato de error | Media | Medio | `flat()` ordenado, `catch→null`, concurrencia 2–4. |
| DB-06 omita columnas usadas | Media | Medio | Listas desde tipos + E2E de PIN/catálogos. |
| DB-17 tumbe canales Realtime | Media | Medio | Verificación previa; no quitar por WAL. |

---

## 9. Checklist de CI reforzado (DB-20)

Cada PR de base de datos debe verificar:

- [ ] `CREATE INDEX CONCURRENTLY` **fuera de transacción** y `pg_index.indisvalid=true`.
- [ ] `VALIDATE CONSTRAINT` con lista explícita; **no** proponer rollback a `NOT VALID`.
- [ ] `CREATE OR REPLACE` conserva firma, nombres de parámetros y columnas de retorno; re-aplicar GRANT solo si cambia firma.
- [ ] `DROP+CREATE` de función: `REVOKE FROM PUBLIC` + `GRANT` en la misma transacción.
- [ ] Al añadir columnas, `GRANT SELECT/INSERT` **por columna** donde existan column privileges.
- [ ] Grants local vs remoto comparados; SELECT a `authenticated` conservado donde la app lo necesita.
- [ ] `pg_publication_tables` consultado antes de tocar Realtime.
- [ ] pgTAP completo cuando se toquen `permisos_rol`, RLS o RPC de permisos (`orca-ejecutar-tanda` / `gates.ps1 -Pgtap`).
- [ ] Patrones `total` en el clasificador para `src/nucleo/autenticacion/` y `src/modulos/permisos/`.
- [ ] Paridad remota por **huella de esquema**, nunca por `migration list` (CUELLOS §3).
- [ ] CI verde sobre el `headSha` real; el PO fusiona.

---

## 10. Secuencia final recomendada

1. **DB-00 / DB-00b**.
2. **DB-01, DB-02, DB-03, DB-21** (paralelos entre sí).
3. **DB-04** (depende de DB-01) → mayor retorno en cálculo.
4. **DB-05, DB-06, DB-07** → captura y concurrencia.
5. **Checkpoint Fase 1** con el PO.
6. **DB-11 → DB-08 → DB-09 → DB-10 → DB-12 → DB-14 → DB-20**.
7. **Checkpoint Fase 2**.
8. **DB-16 (+ verificación DB-17) → DB-18**. **DB-15 y DB-19 quedan BLOQUEADOS** hasta autorización/diseño adicional.
9. Cierre: nueva auditoría con las mismas métricas de la sección 2.

---

## 11. Definición de terminado por corte

Cada PR incluye: ID del hallazgo que atiende (o `_hardening_`), línea base y medición posterior, typecheck/lint, Vitest focal, pgTAP (completo si toca permisos/RLS), E2E del flujo afectado, migraciones en orden con estado local/remoto, `CUELLOS` actualizado si aparece caso nuevo y CI verde sobre el head real.

---

## 12. Nota final

Esta versión 2.0 es la que se considera **segura para ejecutar por cortes**. Las tareas DB-15 y DB-19 no están listas para producción: requieren decisiones de arquitectura y del PO. El resto tiene rollback explícito y guardas verificadas. La entrada sigue siendo `docs/auditoria-integral-validada-2026-11-28.md`, con su apéndice de re-verificación.
