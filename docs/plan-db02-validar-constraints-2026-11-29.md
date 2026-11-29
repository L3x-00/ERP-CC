# Plan: DB-02 — validar los 13 constraints `NOT VALID` — 2026-11-29

## 0. Evidencia previa (solo SELECT, local y remoto)

- **Ejecución de la evidencia:** como rol `postgres` (dueño de los objetos), con `SET LOCAL row_security=off`; `VALIDATE` también ignora RLS, así que ambas lecturas ven todas las filas. La consulta exacta (formas `NOT (<predicado>)` para reflejar fielmente cada CHECK, incluidos `''`, `'  '` y URLs con espacio final) está publicada más abajo; devolvió **10 CHECK en cero y 3 FKs sin huérfanos** en local y remoto. Los 3 FKs:

```sql
SELECT count(*) FROM public.movimientos_inventario m
  WHERE m.orden_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ordenes_produccion o WHERE o.id=m.orden_id);
SELECT count(*) FROM public.pagos_ar p
  WHERE p.cuenta_bancaria_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cuentas_bancarias b WHERE b.id=p.cuenta_bancaria_id);
SELECT count(*) FROM public.reservas_material r
  WHERE r.orden_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ordenes_produccion o WHERE o.id=r.orden_id);
```
- Los 13 nombres y definiciones son idénticos en local y remoto.
- La semilla de CI está vacía (`supabase/seed.sql:3`), así que **CI no puede detectar una consulta de violaciones mal escrita**: el gate real es el re-chequeo de solo lectura inmediatamente antes de apply remoto, más las guardas `DO` dentro de la migración.

## 1. CLAIM

«Validar los 13 constraints no cambia datos ni reglas de negocio, no debilita RLS y pasa CI; la reversibilidad es real pero costosa (toma `ACCESS EXCLUSIVE`), no una ventana corta garantizada.»

**SQL de verificación (local y remoto, 0 filas en ambos):**

```sql
SELECT 'cuentas_por_cobrar_mxn_tc_uno' AS c, count(*) FROM public.cuentas_por_cobrar
  WHERE NOT (moneda <> 'MXN' OR tipo_cambio_origen = 1)
UNION ALL SELECT 'materiales_stock_no_negativo', count(*) FROM public.materiales
  WHERE NOT (stock_actual_control >= 0)
UNION ALL SELECT 'movimientos_inventario_entrada_compra_cantidad_check', count(*) FROM public.movimientos_inventario
  WHERE NOT (tipo_movimiento <> 'entrada_compra' OR (cantidad_compra IS NOT NULL AND cantidad_compra > 0))
UNION ALL SELECT 'notas_entrega_firma_url_segura', count(*) FROM public.notas_entrega
  WHERE NOT (firma_cliente_url IS NULL OR firma_cliente_url ~* '^https?://[^[:space:]]+$')
UNION ALL SELECT 'pagos_ar_mxn_tc_uno', count(*) FROM public.pagos_ar
  WHERE NOT (moneda_pago <> 'MXN' OR tipo_cambio_pago = 1)
UNION ALL SELECT 'partidas_orden_produccion_producida_no_excede_solicitada', count(*) FROM public.partidas_orden_produccion
  WHERE NOT (cantidad_producida <= cantidad_solicitada)
UNION ALL SELECT 'pipeline_seguimiento_con_accion', count(*) FROM public.pipeline
  WHERE NOT (fecha_seguimiento IS NULL OR proximo_paso IS NOT NULL)
UNION ALL SELECT 'reclamos_proceso_operador_horas_check', count(*) FROM public.reclamos_proceso_operador
  WHERE NOT (horas_estimadas > 0 AND horas_estimadas <= 8)
UNION ALL SELECT 'registros_avance_cantidad_consumida_positiva', count(*) FROM public.registros_avance_partida
  WHERE NOT (cantidad_consumida >= 0)
UNION ALL SELECT 'registros_avance_motivo_consumo_piezas_valido', count(*) FROM public.registros_avance_partida
  WHERE NOT (motivo_consumo_piezas IS NULL OR (char_length(btrim(motivo_consumo_piezas)) BETWEEN 3 AND 200));
```

Los 3 FKs se verifican con `NOT EXISTS` sobre la tabla referenciada (MATCH SIMPLE: `NULL` pasa, igual que en `VALIDATE`).

## 2. Cambio propuesto (una tanda)

- Migración `20261129231000_db02_validar_constraints.sql`: 13 sentencias `ALTER TABLE ... VALIDATE CONSTRAINT ...` en un solo archivo/transacción (no hay `CONCURRENTLY`), cada una precedida de una guarda `DO` que aborta si el constraint no existe o si la consulta de violaciones devuelve filas. `SET LOCAL row_security='off'; SET LOCAL lock_timeout='15s';` al inicio de la migración, junto a las guardas. **`SET LOCAL` fuera de transacción es no-op en `migration up --local`** (CUELLOS §89): el timeout solo se ejerce de verdad en `db push`/CI y en el apply remoto. Con 15 s y RPCs que toman `FOR UPDATE` sobre `ordenes_produccion`, el primer intento en horario hábil podría fallar con `lock_not_available` sin haberse visto en local; runbook: reintentar fuera de pico, no subir el valor para «forzar» el apply.
- Sin `DROP CONSTRAINT`, sin reescribir definiciones, sin datos nuevos.
- pgTAP `db02_constraints_validadas.test.sql`: 13 aserciones de `convalidated=true`. Se actualiza `b1_reconciliacion_esquema.test.sql:101-105`, que exigía que las dos constraints MXN/TC siguieran `NOT VALID`; ahora exige que estén validadas. Limitación declarada: la semilla de CI no tiene datos de negocio, así que el gate fuerte es la guarda + el re-chequeo previo al apply remoto; no se inventa un fixture negativo con FKs complejas.
- Registro en `errores.md` y documentación del plan.

## 3. Riesgos y guardas

- **`VALIDATE` ignora RLS**: se ejecuta como dueño, igual que la consulta de evidencia. La afirmación «no bloquea DML» se matiza: toma `SHARE UPDATE EXCLUSIVE` (y `ROW SHARE` en la referenciada), compatible con `ROW EXCLUSIVE`, pero un `DELETE`/`UPDATE` de filas referenciadas puede esperar; con `lock_timeout='15s'` la espera se acota.
- `statement_timeout` remoto es 120 s y `lock_timeout=0`; el re-chequeo de 0 violaciones se repite **inmediatamente antes** del apply remoto. Runbook: si aborta, no hay datos cambiados; reintentar cuando no haya DDL/DML largo.
- **No hay rollback a `NOT VALID` en PG17** (`ALTER CONSTRAINT` solo admite DEFERRABLE/INHERIT). La reversión real es `DROP CONSTRAINT` + `ADD CONSTRAINT ... NOT VALID` con la definición exacta publicada en la evidencia, y toma `ACCESS EXCLUSIVE`: es posible pero **no es una ventana corta**. Se documenta, no se ejecuta. Tras Fase 2/3 hay que re-validar (plan maestro líneas 131 y 160) y comprobar paridad por huella de esquema (línea 180).

- Las guardas + `VALIDATE` duplican el escaneo (hasta tres pasadas en `movimientos_inventario`); cada sentencia debe caber en `statement_timeout=120 s`. Con 0–4 filas hoy es trivial, pero queda registrado para volumen real.

## 4. Verificación

- `supabase migration up --local`; `supabase test db` completo (131 archivos); comprobación `convalidated=true` en local; sin mojibake.
- CI en 8 capas antes de fusionar.

## 5. Reglas intocables

CRIT-2, P6/P7, P10, lotes de 2+ ítems y flujos PR #345–#355: la validación no altera constraints, solo su estado de verificación.
