-- DB-02 — validar los 13 constraints NOT VALID.
-- Evidencia: definiciones idénticas local/remoto y 0 violaciones en ambos.
-- Guarda DO por constraint: aborta si falta o si hay filas que violan.
-- SET LOCAL es no-op en supabase migration up --local (sentencias sueltas);
-- en db push / CI / remoto sí aplica.
SET LOCAL row_security = 'off';
SET LOCAL lock_timeout = '15s';

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cuentas_por_cobrar_mxn_tc_uno' AND conrelid = 'public.cuentas_por_cobrar'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint cuentas_por_cobrar_mxn_tc_uno';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cuentas_por_cobrar t WHERE NOT (moneda <> 'MXN' OR tipo_cambio_origen = 1)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan cuentas_por_cobrar_mxn_tc_uno';
  END IF;
END $db02$;
ALTER TABLE public.cuentas_por_cobrar VALIDATE CONSTRAINT cuentas_por_cobrar_mxn_tc_uno;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'materiales_stock_no_negativo' AND conrelid = 'public.materiales'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint materiales_stock_no_negativo';
  END IF;
  IF EXISTS (SELECT 1 FROM public.materiales t WHERE NOT (stock_actual_control >= 0)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan materiales_stock_no_negativo';
  END IF;
END $db02$;
ALTER TABLE public.materiales VALIDATE CONSTRAINT materiales_stock_no_negativo;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'movimientos_inventario_entrada_compra_cantidad_check' AND conrelid = 'public.movimientos_inventario'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint movimientos_inventario_entrada_compra_cantidad_check';
  END IF;
  IF EXISTS (SELECT 1 FROM public.movimientos_inventario m WHERE NOT (tipo_movimiento <> 'entrada_compra' OR (cantidad_compra IS NOT NULL AND cantidad_compra > 0))) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan movimientos_inventario_entrada_compra_cantidad_check';
  END IF;
END $db02$;
ALTER TABLE public.movimientos_inventario VALIDATE CONSTRAINT movimientos_inventario_entrada_compra_cantidad_check;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'movimientos_inventario_orden_fk' AND conrelid = 'public.movimientos_inventario'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint movimientos_inventario_orden_fk';
  END IF;
  IF EXISTS (SELECT 1 FROM public.movimientos_inventario m WHERE orden_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ordenes_produccion o WHERE o.id = m.orden_id)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan movimientos_inventario_orden_fk';
  END IF;
END $db02$;
ALTER TABLE public.movimientos_inventario VALIDATE CONSTRAINT movimientos_inventario_orden_fk;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notas_entrega_firma_url_segura' AND conrelid = 'public.notas_entrega'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint notas_entrega_firma_url_segura';
  END IF;
  IF EXISTS (SELECT 1 FROM public.notas_entrega t WHERE NOT (firma_cliente_url IS NULL OR firma_cliente_url ~* '^https?://[^[:space:]]+$')) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan notas_entrega_firma_url_segura';
  END IF;
END $db02$;
ALTER TABLE public.notas_entrega VALIDATE CONSTRAINT notas_entrega_firma_url_segura;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pagos_ar_cuenta_bancaria_fk' AND conrelid = 'public.pagos_ar'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint pagos_ar_cuenta_bancaria_fk';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pagos_ar p WHERE cuenta_bancaria_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cuentas_bancarias b WHERE b.id = p.cuenta_bancaria_id)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan pagos_ar_cuenta_bancaria_fk';
  END IF;
END $db02$;
ALTER TABLE public.pagos_ar VALIDATE CONSTRAINT pagos_ar_cuenta_bancaria_fk;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pagos_ar_mxn_tc_uno' AND conrelid = 'public.pagos_ar'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint pagos_ar_mxn_tc_uno';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pagos_ar p WHERE NOT (moneda_pago <> 'MXN' OR tipo_cambio_pago = 1)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan pagos_ar_mxn_tc_uno';
  END IF;
END $db02$;
ALTER TABLE public.pagos_ar VALIDATE CONSTRAINT pagos_ar_mxn_tc_uno;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'partidas_orden_produccion_producida_no_excede_solicitada' AND conrelid = 'public.partidas_orden_produccion'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint partidas_orden_produccion_producida_no_excede_solicitada';
  END IF;
  IF EXISTS (SELECT 1 FROM public.partidas_orden_produccion t WHERE NOT (cantidad_producida <= cantidad_solicitada)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan partidas_orden_produccion_producida_no_excede_solicitada';
  END IF;
END $db02$;
ALTER TABLE public.partidas_orden_produccion VALIDATE CONSTRAINT partidas_orden_produccion_producida_no_excede_solicitada;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pipeline_seguimiento_con_accion' AND conrelid = 'public.pipeline'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint pipeline_seguimiento_con_accion';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pipeline t WHERE NOT (fecha_seguimiento IS NULL OR proximo_paso IS NOT NULL)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan pipeline_seguimiento_con_accion';
  END IF;
END $db02$;
ALTER TABLE public.pipeline VALIDATE CONSTRAINT pipeline_seguimiento_con_accion;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclamos_proceso_operador_horas_check' AND conrelid = 'public.reclamos_proceso_operador'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint reclamos_proceso_operador_horas_check';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reclamos_proceso_operador t WHERE NOT (horas_estimadas > 0 AND horas_estimadas <= 8)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan reclamos_proceso_operador_horas_check';
  END IF;
END $db02$;
ALTER TABLE public.reclamos_proceso_operador VALIDATE CONSTRAINT reclamos_proceso_operador_horas_check;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registros_avance_cantidad_consumida_positiva' AND conrelid = 'public.registros_avance_partida'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint registros_avance_cantidad_consumida_positiva';
  END IF;
  IF EXISTS (SELECT 1 FROM public.registros_avance_partida t WHERE NOT (cantidad_consumida >= 0)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan registros_avance_cantidad_consumida_positiva';
  END IF;
END $db02$;
ALTER TABLE public.registros_avance_partida VALIDATE CONSTRAINT registros_avance_cantidad_consumida_positiva;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registros_avance_motivo_consumo_piezas_valido' AND conrelid = 'public.registros_avance_partida'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint registros_avance_motivo_consumo_piezas_valido';
  END IF;
  IF EXISTS (SELECT 1 FROM public.registros_avance_partida t WHERE NOT (motivo_consumo_piezas IS NULL OR (char_length(btrim(motivo_consumo_piezas)) BETWEEN 3 AND 200))) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan registros_avance_motivo_consumo_piezas_valido';
  END IF;
END $db02$;
ALTER TABLE public.registros_avance_partida VALIDATE CONSTRAINT registros_avance_motivo_consumo_piezas_valido;

DO $db02$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservas_material_orden_fk' AND conrelid = 'public.reservas_material'::regclass) THEN
    RAISE EXCEPTION 'DB-02: falta el constraint reservas_material_orden_fk';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reservas_material r WHERE orden_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ordenes_produccion o WHERE o.id = r.orden_id)) THEN
    RAISE EXCEPTION 'DB-02: hay filas que violan reservas_material_orden_fk';
  END IF;
END $db02$;
ALTER TABLE public.reservas_material VALIDATE CONSTRAINT reservas_material_orden_fk;

