-- supabase:disable-transaction
-- DB-01 (5/8) — índice para la FK crítica pipeline(proxima_accion_codigo).
-- Un índice concurrente por archivo: el CLI de CI ejecuta la migración en modo
-- pipeline y rechaza una segunda sentencia CONCURRENTLY (SQLSTATE 25001).

CREATE INDEX CONCURRENTLY idx_db01_pipeline_proxima_accion_codigo ON public.pipeline (proxima_accion_codigo);
