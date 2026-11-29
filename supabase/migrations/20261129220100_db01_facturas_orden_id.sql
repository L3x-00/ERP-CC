-- supabase:disable-transaction
-- DB-01 (2/8) — índice para la FK crítica facturas(orden_id).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_facturas_orden_id ON public.facturas (orden_id);
