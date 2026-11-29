-- DB-01 (5/8) — índice para la FK crítica pipeline(proxima_accion_codigo).
-- Una sola sentencia CONCURRENTLY por archivo: el CLI de CI ejecuta cada
-- migración en modo pipeline y rechaza una segunda sentencia de este tipo
-- con SQLSTATE 25001 (CUELLOS §89). No usar encabezados mágicos.

CREATE INDEX CONCURRENTLY idx_db01_pipeline_proxima_accion_codigo ON public.pipeline (proxima_accion_codigo);
