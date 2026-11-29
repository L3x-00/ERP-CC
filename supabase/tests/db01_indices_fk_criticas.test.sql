-- DB-01 — los ocho índices concurrentes existen, son válidos y su columna
-- líder es la de la FK. Verificado contra el catálogo, sin depender de datos.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(8);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_facturas_cliente_id'
      AND i.indrelid = 'public.facturas'::regclass
      AND a.attname = 'cliente_id' AND i.indisvalid
  ),
  'facturas(cliente_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_facturas_orden_id'
      AND i.indrelid = 'public.facturas'::regclass
      AND a.attname = 'orden_id' AND i.indisvalid
  ),
  'facturas(orden_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_compras_material_id'
      AND i.indrelid = 'public.compras'::regclass
      AND a.attname = 'material_id' AND i.indisvalid
  ),
  'compras(material_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_pipeline_contacto_id'
      AND i.indrelid = 'public.pipeline'::regclass
      AND a.attname = 'contacto_id' AND i.indisvalid
  ),
  'pipeline(contacto_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_pipeline_proxima_accion_codigo'
      AND i.indrelid = 'public.pipeline'::regclass
      AND a.attname = 'proxima_accion_codigo' AND i.indisvalid
  ),
  'pipeline(proxima_accion_codigo) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_notas_entrega_recibido_por_id'
      AND i.indrelid = 'public.notas_entrega'::regclass
      AND a.attname = 'recibido_por_id' AND i.indisvalid
  ),
  'notas_entrega(recibido_por_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_retrabajos_produccion_material_id'
      AND i.indrelid = 'public.retrabajos_produccion'::regclass
      AND a.attname = 'material_id' AND i.indisvalid
  ),
  'retrabajos_produccion(material_id) con índice válido'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE c.relname = 'idx_db01_retrabajos_produccion_sesion_id'
      AND i.indrelid = 'public.retrabajos_produccion'::regclass
      AND a.attname = 'sesion_id' AND i.indisvalid
  ),
  'retrabajos_produccion(sesion_id) con índice válido'
);

SELECT * FROM finish();
ROLLBACK;
