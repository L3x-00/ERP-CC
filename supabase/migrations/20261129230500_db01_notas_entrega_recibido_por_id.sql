-- DB-01 (6/8) — índice para la FK crítica notas_entrega(recibido_por_id).
-- Una sola sentencia CONCURRENTLY por archivo: el CLI de CI ejecuta cada
-- migración en modo pipeline y rechaza una segunda sentencia de este tipo
-- con SQLSTATE 25001 (CUELLOS §89). No usar encabezados mágicos.

CREATE INDEX CONCURRENTLY idx_db01_notas_entrega_recibido_por_id ON public.notas_entrega (recibido_por_id);
