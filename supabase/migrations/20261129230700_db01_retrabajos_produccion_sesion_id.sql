-- DB-01 (8/8) — índice para la FK crítica retrabajos_produccion(sesion_id).
-- Una sola sentencia CONCURRENTLY por archivo: el CLI de CI ejecuta cada
-- migración en modo pipeline y rechaza una segunda sentencia de este tipo
-- con SQLSTATE 25001 (CUELLOS §89). No usar encabezados mágicos.

CREATE INDEX CONCURRENTLY idx_db01_retrabajos_produccion_sesion_id ON public.retrabajos_produccion (sesion_id);
