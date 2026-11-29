# Auditoría Integral validada de Base de Datos y Arquitectura Backend — ORCA MFG ERP

**Fecha:** 2026-11-28
**Estado:** reporte validado por revisión cruzada; base para el plan de corrección (Fase 2)
**Tipo:** diagnóstico estrictamente de solo lectura
**Alcance:** esquema `public`/`privado`, RLS, grants, índices, FKs, triggers, funciones, `pg_stat_statements`, `pg_stat_user_tables`, Storage y código backend (`src/`, `supabase/migrations/`)

## 0. Propósito de este documento

Servir de **línea base verificada** para construir después un plan de corrección por observación, priorizando la **velocidad de los datos en proceso**: cálculo de capacidad/costos/KPI y captura de RFQ, propuestas, órdenes y piso. Todo hallazgo aquí pasó una revisión independiente; los que se retiraron se conservan con su veredicto para no repetir el error de atribución.

No se modificó código ni datos al producir este reporte.

---

## 1. Alcance y método

1. Auditoría inicial sobre la base **remota** (`pwnecbcynnqnvfwmvrnn`) mediante `SELECT` a catálogos del sistema y lectura de `src/` y migraciones.
2. Tres revisiones independientes con contexto fresco: seguridad, rendimiento, integridad/concurrencia.
3. Reverificación personal en remoto de los puntos discrepantes.

**Nota crítica de entorno:** los agentes revisaron mayoritariamente la base **local**; el informe original se basó en la **remota**. Las diferencias de grants entre ambos entornos se documentan como hallazgo AUD-N-05.

**Regla cumplida:** solo `SELECT`; ni un solo `UPDATE`, `DELETE`, `DROP` o `ALTER` de auditoría.

---

## 2. Veredicto ejecutivo validado

**Salud aceptable con deuda media en integridad y rendimiento de aplicación.** No existe una brecha crítica verificable de exposición financiera desde la UI ni un cuello de botella de aplicación entre los consumidores dominantes de la base.

Controles correctos confirmados:

- RLS activo en **92/92** tablas `public`; 85 tablas tienen políticas.
- `service_role` solo en capa servidor (`src/nucleo/supabase/admin.ts` es `server-only`); 0 usos en componentes cliente.
- Sin JWT ni service keys quemadas en `src/`; `.env.*` ignorado por Git excepto `.env.example`.
- Montos en `NUMERIC` (143 columnas); fechas en `TIMESTAMP WITH TIME ZONE` (167 columnas); 0 `double precision`, 0 `money`, 0 `timestamp without time zone`.
- Adjuntos en 8 buckets privados de Storage + metadata en `archivos`; sin BLOBs.
- **16 funciones usan `pg_advisory_xact_lock`**; 123 usan `FOR UPDATE` y 18 `ON CONFLICT`.
- Snapshots de costos vigentes: `propuesta_revisiones.snapshot_cabecera`, `ordenes_produccion.snapshot_json`, `catalogo_materiales.costo_vigente/fecha_vigencia_costo`, `registros_consumo_material.costo_unitario_momento`, `rfq_versiones`.

Riesgos reales a corregir: grants amplios en remoto, 13 constraints `NOT VALID`, borrado de auditoría por cascada, idempotencia de corridas, N+1 por lote en captura y deriva local/remoto.

---

## 3. Trazabilidad de hallazgos originales

| ID original | Veredicto tras revisión cruzada | Ajuste |
|---|---|---|
| AUD-001 | **CORREGIDO** | `ordenes_produccion` no tiene grant para `authenticated`; su política `USING true` es inerte. Riesgo real: `permisos`/`permisos_rol` con SELECT y grants amplios en remoto. |
| AUD-002 | **CORREGIDO** | `service_role` es `rolbypassrls=true`, **`rolsuper=false`**: BYPASSRLS con 7 privilegios en 92/92 tablas, no superusuario. |
| AUD-003 | **CONFIRMADO con matiz** | `public.logs` no guarda IP/UA; `auth.sessions` y `auth.audit_log_entries` sí. |
| AUD-004 | **CONFIRMADO con precisión** | 241 FKs (104 NO ACTION, 72 RESTRICT, 39 CASCADE, 26 SET NULL). Costeo bloquea contra `catalogo_materiales`, no contra `materiales` legacy. |
| AUD-005 | **CONFIRMADO** | 113 FKs sin índice líder; no hay falso positivo por índice compuesto. |
| AUD-006 | **CORREGIDO** | Soft delete también en `vigente`, `activo`, `desactivado_en` y 7 triggers `sin_borrado` en catálogos; borrado físico puntual en la app. |
| AUD-007 | **CONFIRMADO con precisión** | `entidad` acotada por CHECK; riesgo en `entidad_id` sin FK y `tema_codigo` libre. |
| AUD-008 | **RETIRADO** | Falso negativo: 16 funciones con `pg_advisory_xact_lock`. Orden de locks documentado y probado en pgTAP. |
| AUD-009 | **CONFIRMADO con matiz** | Existen `corridas_codigo_unico` y trigger anti-duplicado por partida en lote activo; el riesgo es reintento tras completar/cancelar. Bajar a Media/Baja. |
| AUD-010 | **RETIRADO como hallazgo de app** | WAL de Realtime (`supabase_admin`): 2,62 M llamadas / 31,3 M ms en 79 días ≈ 0,45 % de un núcleo. No aparece en `src/`. |
| AUD-011 | **RETIRADO** | `EXPLAIN ANALYZE`: `InitPlan`/`One-Time Filter`; permisos se evalúan una vez por sentencia, no por fila. `usuarios` tiene 3 filas y 1 página. |
| AUD-012 | **RETIRADO** | `pg_timezone_names` pertenece a `authenticator` (PostgREST), no a `src/`. |
| AUD-013 | **CONFIRMADO, severidad Baja** | 83 `.select('*')` en 22 archivos; real pero no entre los cuellos medidos. |
| AUD-014 | **CONFIRMADO con matiz** | N+1 **por lote**, no por fila; `dividirEnLotes` evita el 414 pero no paraleliza. |
| AUD-015 | **CORREGIDO** | Triggers append-only reales y extendidos a catálogos; el `DISABLE TRIGGER USER` fue una acción de sesión durante limpiezas, no código del repo. |

---

## 4. Hallazgos finales consolidados

### Seguridad

| ID | Severidad | Descripción | Ubicación | Impacto | Recomendación |
|---|---|---|---|---|---|
| **AUD-001** | Media | Políticas `SELECT ... USING true` para `authenticated` en `ordenes_produccion`, `permisos`, `permisos_rol`. En remoto, `anon`/`authenticated` tienen los 7 privilegios sobre `permisos_rol`; RLS permite solo SELECT y no cubre TRUNCATE/REFERENCES. | `pg_policies`, `role_table_grants` | Exposición de catálogo de permisos y riesgo de TRUNCATE por conexión directa. | Revocar privilegios de escritura/TRUNCATE; restringir políticas por rol. |
| **AUD-002** | Alta | `service_role` BYPASSRLS con 7 privilegios en 92/92 tablas; backend opera como superusuario de datos. | `src/nucleo/supabase/admin.ts`, `pg_roles` | Fuga de la key = control total. | Rotar/key en Vault; roles por dominio con menor privilegio. |
| **AUD-003** | Media | `logs` sin IP ni user agent (`auth.sessions` sí los tiene). | `public.logs`, `src/nucleo/auditoria/registrar-log.ts` | No se puede atribuir origen de una acción. | Agregar `direccion_ip`, `user_agent`, `sesion_id`. |
| **AUD-N-01** | Media | Grants `TRUNCATE`, `TRIGGER`, `REFERENCES` para `anon`/`authenticated` en `clientes`, `contador_folios`, `permisos_rol`, `pipeline`, `usuarios`, etc. RLS no aplica a TRUNCATE. | `role_table_grants` remoto | Riesgo real por conexión directa, no por PostgREST. | `REVOKE TRUNCATE, TRIGGER, REFERENCES FROM anon, authenticated`. |

### Integridad y consistencia

| ID | Severidad | Descripción | Impacto | Recomendación |
|---|---|---|---|---|
| **AUD-004** | Media | 241 FKs con reglas mixtas; cliente con órdenes activas y material en costeo (`catalogo_materiales`) quedan bloqueados. | Regla correcta pero implícita y frágil ante migraciones. | Estandarizar `ON DELETE` por dominio + pgTAP de los 5 casos críticos. |
| **AUD-005** | Media | 113 FKs sin índice líder, p. ej. `facturas.cliente_id/orden_id`, `compras.material_id`, `pipeline.contacto_id`, `retrabajos_produccion.material_id`. | `Seq Scan` en joins, cascadas y reportes al crecer volumen. | Índices btree simples; medir con `EXPLAIN` en staging. |
| **AUD-N-02** | Media | 13 constraints `NOT VALID` (10 CHECK + 3 FK): stock negativo, producida > solicitada, MXN con TC≠1, URL de firma, FKs de movimientos/reservas/pagos. Hoy 0 violaciones. | Restore/import masivo podría introducir inconsistencias sin detección. | `VALIDATE CONSTRAINT` en ventana controlada. |
| **AUD-N-03** | Media/Alta | `orden_eventos_cambio` es `ON DELETE CASCADE` y no hay trigger `BEFORE DELETE` en órdenes; `pipeline` cascada a eventos/versiones; la app borra oportunidades físicamente. | Borrar orden o RFQ elimina su auditoría histórica. | Auditoría inmutable o archivado previo; pgTAP de retención. |
| **AUD-006 / N-04** | Media | Soft delete extendido pero incompleto; `generar-pdf-revision.ts:243` hace `delete()` sobre `archivos`, rompiendo `vigente`/`reemplaza_a`. | Pérdida de cadena de versiones. | Usar `retirado_en`/`vigente=false`. |
| **AUD-007** | Media | `archivos.entidad_id` polimórfico sin FK; `tema_codigo` texto libre. | Huérfanos y archivos inaccesibles/fugados. | CHECK ya existe para entidad; agregar FK lógica/tema catálogo y job de conciliación. |

### Rendimiento y velocidad

| ID | Severidad | Descripción | Impacto | Recomendación |
|---|---|---|---|---|
| **AUD-014** | Media | `dividirEnLotes` fragmenta pero no paraleliza: bucles `for … await` en `leer-disponibilidad-propuesta.ts:126,147,189,202` y `obtener-historial-cliente.ts:83`. | Un round-trip serial por lote en captura y lectura de propuestas. | `Promise.all` con concurrencia limitada. |
| **AUD-013** | Baja | 83 `.select('*')` en 22 archivos (`catalogos-servicio` 22, `obtener-propuesta` 9, `configuracion-servicio` 7, `obtener-entregas` 6). | Payload y acoplamiento; no está entre los cuellos medidos. | Proyección explícita de columnas. |
| **AUD-N-07** | Media | RPC de negocio con mayor tiempo real: ver tabla de la sección 5. | 26,5 % del tiempo del rol de app en una sola RPC. | `EXPLAIN ANALYZE` y optimización dirigida. |
| **AUD-N-05** | Media | Deriva local/remoto en grants: `permisos_rol` 4 privilegios en local vs 7 en remoto. | Falsos positivos/negativos entre entornos. | Verificación de grants/RLS en CI. |
| **AUD-N-06** | Baja | 7 `SECURITY DEFINER` con `search_path` no vacío. | Riesgo teórico de resolución de nombres. | Homogeneizar a `search_path = ''`. |

### Concurrencia y arquitectura

| ID | Severidad | Descripción | Recomendación |
|---|---|---|---|
| **AUD-009** | Media/Baja | Sin idempotencia para reintentos de `crear_corrida` tras completar/cancelar; `UNIQUE(codigo)` y trigger anti-duplicado cubren el caso activo. | Clave de idempotencia o política explícita de retrabajo documentada. |
| **AUD-015** | Media | 8 triggers append-only con `RAISE` incondicional + `impedir_borrado_catalogo` en 7 catálogos; la limpieza administrativa requiere desactivarlos por nombre. | RPC administrativa auditada en sustitución de la desactivación ad hoc. |

---

## 5. Cuellos de botella reales de la aplicación

Ventana `pg_stat_statements`: desde 2026-09-09, 79 d 20 h, 4,77 M sentencias, 4,24 M llamadas, 34,13 M ms totales.

| RPC | Llamadas | Tiempo total | Media | Prioridad |
|---|---:|---:|---:|---|
| `obtener_carga_capacidad_diaria` | 3 060 | 181 087 ms | 59,2 ms | **P0** — 26,5 % del tiempo del rol de app |
| `pausar_sesiones_jornada_excedida` | 7 004 | 73 758 ms | 10,5 ms | **P0** — alta frecuencia |
| `obtener_metricas_dashboard_ejecutivo` | 1 790 | 54 662 ms | 30,5 ms | **P1** |
| `obtener_kpis_sii` | 1 004 | 39 583 ms | 39,4 ms | **P1** |

Por rol: `supabase_admin` 31,98 M ms (WAL/Realtime), `authenticator` 735 k ms (introspección PostgREST), `postgres` 511 k ms. **El ruido de plataforma no es accionable desde `src/`.**

Se descartaron como falsos positivos: “locks prolongados” (0 esperas; la sesión larga es `WalSenderWaitForWal`) y “secuencias sin índice en negocio” (las de `idx_scan=0` son tablas de Auth de 1–3 filas).

---

## 6. Matriz de riesgos

| Riesgo | Probabilidad | Impacto | Nivel |
|---|---|---|---|
| AUD-N-03 pérdida de auditoría por borrado | Media | Alto | **Alto** |
| AUD-001 / AUD-N-01 grants amplios en remoto | Media | Alto | **Alto** |
| AUD-N-07 / AUD-014 velocidad de cálculo y captura | Alta | Medio | **Medio-Alto** |
| AUD-N-02 constraints `NOT VALID` | Media | Medio | Medio |
| AUD-005 FKs sin índice | Media | Medio | Medio |
| AUD-N-05 deriva local/remoto | Alta | Medio | Medio |
| AUD-009 corridas / reintentos | Media | Medio | Medio |
| AUD-003 logs sin IP | Media | Medio | Medio |
| AUD-013 `.select('*')` | Alta | Bajo | Bajo |
| AUD-010/011/012 | — | — | Retirados |

---

## 7. Plan de corrección priorizado — base para Fase 2

Criterio de prioridad: **velocidad de cálculo, velocidad de captura y trazabilidad**, en ese orden para P0; integridad y seguridad en P1; refactorización estructural en P2.

### P0 — Velocidad de cálculo y captura (hacer primero)

| # | Hallazgo | Acción propuesta | Verificación |
|---|---|---|---|
| 1 | AUD-N-07 | `EXPLAIN ANALYZE` sobre `obtener_carga_capacidad_diaria`, `pausar_sesiones_jornada_excedida`, `obtener_metricas_dashboard_ejecutivo` y `obtener_kpis_sii`; optimizar consultas e índices derivados. | `pg_stat_statements` antes/después; meta: −30 % `mean_exec_time`. |
| 2 | AUD-014 | Paralelizar lotes con `Promise.all` limitado en `leer-disponibilidad-propuesta.ts` y `obtener-historial-cliente.ts`. | Unitarias focales + E2E de propuesta/cliente; medir round-trips. |
| 3 | AUD-013 | Sustituir `.select('*')` por columnas explícitas en los 8 servicios con más usos. | ESLint/typecheck + comparación de payload. |
| 4 | AUD-005 | Crear índices para las 7 FKs críticas de negocio. | `EXPLAIN` sin `Seq Scan` en esos joins. |

### P1 — Integridad, seguridad y trazabilidad

| # | Hallazgo | Acción propuesta | Verificación |
|---|---|---|---|
| 5 | AUD-001 / AUD-N-01 | Revocar `TRUNCATE/TRIGGER/REFERENCES`, ajustar políticas de `permisos`/`permisos_rol` y alinear grants local/remoto. | Query de grants en ambos entornos; pgTAP de RLS. |
| 6 | AUD-N-02 | Validar los 13 constraints `NOT VALID`. | `convalidated=true` y suite pgTAP en verde. |
| 7 | AUD-N-03 / AUD-006 / N-04 | Auditoría inmutable: no cascada en `orden_eventos_cambio`/`rfq_eventos`; archivar antes de borrar; `vigente=false` en vez de `delete()` de archivos. | pgTAP de retención; E2E de borrado de oportunidad. |
| 8 | AUD-003 | Agregar IP/user agent/sesión a `logs`. | Registro de prueba con IP verificable. |
| 9 | AUD-009 | Definir idempotencia/retrabajo de corridas. | Prueba de doble clic y de reintento tras completar. |

### P2 — Refactorización estructural

| # | Hallazgo | Acción propuesta |
|---|---|---|
| 10 | AUD-002 | Roles de menor privilegio por dominio; dejar `service_role` para tareas administrativas. |
| 11 | AUD-015 | RPC administrativa auditada para mantenimiento de tablas append-only; eliminar la desactivación ad hoc de triggers. |
| 12 | AUD-N-06 / N-05 | Homogeneizar `search_path` y agregar verificación de grants/RLS a CI. |

---

## 8. Limitaciones

- No se ejecutó carga sintética con volumen real: las recomendaciones de índices son preventivas.
- El origen de la consulta WAL y de `pg_timezone_names` se atribuyó a plataforma con base en rol y ausencia en `src/`, sin acceso a logs internos de Supabase.
- La base operativa está vacía tras la limpieza del 27/11; las métricas son acumuladas históricas.
- No se validó el impacto real de los grants sobre conexiones directas distintas de PostgREST.

---

## 9. Próximo paso

Con este documento como base, el siguiente trabajo es convertir la tabla P0/P1/P2 en fichas ejecutables por observación (una rama y un PR por corte), empezando por **AUD-N-07** y **AUD-014** por su efecto directo en la velocidad de cálculo y captura. Cada corte debe incluir gates proporcionales: `EXPLAIN` o medición antes/después, pruebas focales, typecheck/lint y evidencia en el PR.


## Apéndice — Re-verificación cruzada final (2026-11-28)

Este informe fue sometido a una segunda ronda de revisión adversarial junto con `docs/plan-correccion-integrado-bd-2026-11-28.md`. Tres agentes con contexto fresco revisaron seguridad de migraciones, cobertura hallazgo↔tarea y riesgo operativo.

**Sobre la auditoría:** se mantienen todos los veredictos publicados. Ningún hallazgo confirmado resultó falso y ningún hallazgo retirado debe reincorporarse. Se refuerzan dos matices:

- **AUD-009:** ya existe idempotencia bajo otros nombres (`solicitud_id` en notas/pagos/retrabajos/consumos y `corridas_codigo_unico` global); el riesgo real es la **política de reintento tras completar/cancelar**, no ausencia total de control.
- **AUD-001:** el riesgo confirmado son los grants de `anon`/`authenticated` sobre `permisos_rol` en **remoto**; `ordenes_produccion` no tiene grant para `authenticated`, por lo que su política `USING true` es inerte vía PostgREST. Además, RLS no cubre `TRUNCATE`, `REFERENCES` ni `TRIGGER`.

**Sobre el plan:** la versión 1.0 no era segura de ejecutar. Dejaba AUD-004 sin tarea, reintroducía AUD-010 y AUD-011 (retirados), etiquetaba mal AUD-008, proponía un rollback inexistente en PostgreSQL 17 (`ALTER CONSTRAINT … NOT VALID`), bloqueaba borrados antes de crear la RPC de escape e inventaba métricas. Todo eso quedó corregido en la **versión 2.0** del plan, que incorpora además 10 bloqueantes antes de ejecutar y declara DB-15 y DB-19 como tareas **BLOQUEADAS** hasta autorización adicional.

Conclusión: la auditoría es válida como línea base; el plan corregido es el único que debe usarse para desarrollar los cortes de corrección.
