-- supabase:disable-transaction
-- DB-01 (7/8) — índice para la FK crítica retrabajos_produccion(material_id).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_retrabajos_produccion_material_id ON public.retrabajos_produccion (material_id);
