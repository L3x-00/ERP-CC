-- supabase:disable-transaction
-- DB-01 — índices para las 8 FKs críticas confirmadas por la auditoría
-- independiente 2026-11-29 (docs/auditoria-independiente-bd-2026-11-29.md).
-- Encabezado obligatorio: CREATE INDEX CONCURRENTLY no puede correr dentro
-- de la transacción con la que Supabase CLI envuelve cada migración.
-- Verificado con CLI 2.109.0 (migración temporal aplicada y limpiada).

CREATE INDEX CONCURRENTLY idx_db01_facturas_cliente_id ON public.facturas (cliente_id);
CREATE INDEX CONCURRENTLY idx_db01_facturas_orden_id ON public.facturas (orden_id);
CREATE INDEX CONCURRENTLY idx_db01_compras_material_id ON public.compras (material_id);
CREATE INDEX CONCURRENTLY idx_db01_pipeline_contacto_id ON public.pipeline (contacto_id);
CREATE INDEX CONCURRENTLY idx_db01_pipeline_proxima_accion_codigo ON public.pipeline (proxima_accion_codigo);
CREATE INDEX CONCURRENTLY idx_db01_notas_entrega_recibido_por_id ON public.notas_entrega (recibido_por_id);
CREATE INDEX CONCURRENTLY idx_db01_retrabajos_produccion_material_id ON public.retrabajos_produccion (material_id);
CREATE INDEX CONCURRENTLY idx_db01_retrabajos_produccion_sesion_id ON public.retrabajos_produccion (sesion_id);
