-- supabase:disable-transaction
-- DB-01 (4/8) — índice para la FK crítica pipeline(contacto_id).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_pipeline_contacto_id ON public.pipeline (contacto_id);
