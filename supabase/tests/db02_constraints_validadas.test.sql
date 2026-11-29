-- DB-02 — los 13 constraints quedaron validados (convalidated=true).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(13);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'cuentas_por_cobrar_mxn_tc_uno' AND conrelid = 'public.cuentas_por_cobrar'::regclass AND convalidated
), 'cuentas_por_cobrar_mxn_tc_uno validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'materiales_stock_no_negativo' AND conrelid = 'public.materiales'::regclass AND convalidated
), 'materiales_stock_no_negativo validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'movimientos_inventario_entrada_compra_cantidad_check' AND conrelid = 'public.movimientos_inventario'::regclass AND convalidated
), 'movimientos_inventario_entrada_compra_cantidad_check validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'movimientos_inventario_orden_fk' AND conrelid = 'public.movimientos_inventario'::regclass AND convalidated
), 'movimientos_inventario_orden_fk validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'notas_entrega_firma_url_segura' AND conrelid = 'public.notas_entrega'::regclass AND convalidated
), 'notas_entrega_firma_url_segura validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'pagos_ar_cuenta_bancaria_fk' AND conrelid = 'public.pagos_ar'::regclass AND convalidated
), 'pagos_ar_cuenta_bancaria_fk validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'pagos_ar_mxn_tc_uno' AND conrelid = 'public.pagos_ar'::regclass AND convalidated
), 'pagos_ar_mxn_tc_uno validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'partidas_orden_produccion_producida_no_excede_solicitada' AND conrelid = 'public.partidas_orden_produccion'::regclass AND convalidated
), 'partidas_orden_produccion_producida_no_excede_solicitada validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'pipeline_seguimiento_con_accion' AND conrelid = 'public.pipeline'::regclass AND convalidated
), 'pipeline_seguimiento_con_accion validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'reclamos_proceso_operador_horas_check' AND conrelid = 'public.reclamos_proceso_operador'::regclass AND convalidated
), 'reclamos_proceso_operador_horas_check validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'registros_avance_cantidad_consumida_positiva' AND conrelid = 'public.registros_avance_partida'::regclass AND convalidated
), 'registros_avance_cantidad_consumida_positiva validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'registros_avance_motivo_consumo_piezas_valido' AND conrelid = 'public.registros_avance_partida'::regclass AND convalidated
), 'registros_avance_motivo_consumo_piezas_valido validado');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname = 'reservas_material_orden_fk' AND conrelid = 'public.reservas_material'::regclass AND convalidated
), 'reservas_material_orden_fk validado');

SELECT * FROM finish();
ROLLBACK;
