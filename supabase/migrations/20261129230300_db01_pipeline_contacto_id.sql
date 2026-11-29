-- DB-01 (4/8) — índice para la FK crítica pipeline(contacto_id).
-- Una sola sentencia CONCURRENTLY por archivo: el CLI de CI ejecuta cada
-- migración en modo pipeline y rechaza una segunda sentencia de este tipo
-- con SQLSTATE 25001 (CUELLOS §89). No usar encabezados mágicos.

CREATE INDEX CONCURRENTLY idx_db01_pipeline_contacto_id ON public.pipeline (contacto_id);
