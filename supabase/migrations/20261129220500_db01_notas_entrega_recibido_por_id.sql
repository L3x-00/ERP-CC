-- supabase:disable-transaction
-- DB-01 (6/8) — índice para la FK crítica notas_entrega(recibido_por_id).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_notas_entrega_recibido_por_id ON public.notas_entrega (recibido_por_id);
