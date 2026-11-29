-- DB-01 — ocho índices concurrentes: existencia, validez y columna líder.
-- Una aserción compuesta por índice; verificado contra el catálogo, sin datos.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(8);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_facturas_cliente_id'
    AND i.indrelid = 'public.facturas'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.facturas'::regclass AND attname = 'cliente_id')
    AND i.indisvalid
), 'facturas(cliente_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_facturas_orden_id'
    AND i.indrelid = 'public.facturas'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.facturas'::regclass AND attname = 'orden_id')
    AND i.indisvalid
), 'facturas(orden_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_compras_material_id'
    AND i.indrelid = 'public.compras'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.compras'::regclass AND attname = 'material_id')
    AND i.indisvalid
), 'compras(material_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_pipeline_contacto_id'
    AND i.indrelid = 'public.pipeline'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.pipeline'::regclass AND attname = 'contacto_id')
    AND i.indisvalid
), 'pipeline(contacto_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_pipeline_proxima_accion_codigo'
    AND i.indrelid = 'public.pipeline'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.pipeline'::regclass AND attname = 'proxima_accion_codigo')
    AND i.indisvalid
), 'pipeline(proxima_accion_codigo): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_notas_entrega_recibido_por_id'
    AND i.indrelid = 'public.notas_entrega'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.notas_entrega'::regclass AND attname = 'recibido_por_id')
    AND i.indisvalid
), 'notas_entrega(recibido_por_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_retrabajos_produccion_catalogo_material_id'
    AND i.indrelid = 'public.retrabajos_produccion'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.retrabajos_produccion'::regclass AND attname = 'catalogo_material_id')
    AND i.indisvalid
), 'retrabajos_produccion(catalogo_material_id): índice válido con columna líder correcta');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'idx_db01_retrabajos_produccion_sesion_id'
    AND i.indrelid = 'public.retrabajos_produccion'::regclass
    AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                       WHERE attrelid = 'public.retrabajos_produccion'::regclass AND attname = 'sesion_id')
    AND i.indisvalid
), 'retrabajos_produccion(sesion_id): índice válido con columna líder correcta');

SELECT * FROM finish();
ROLLBACK;
