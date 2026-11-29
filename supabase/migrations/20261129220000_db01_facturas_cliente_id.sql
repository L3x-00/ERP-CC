-- supabase:disable-transaction
-- DB-01 (1/8) — índice para la FK crítica facturas(cliente_id).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_facturas_cliente_id ON public.facturas (cliente_id);
