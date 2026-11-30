-- Planeación: disponibilidad de piezas del proceso previo en una sola llamada.
--
-- La pantalla de Planeación consultaba `obtener_piezas_disponibles_proceso`
-- una vez por operación visible. Con la semana llena, esas llamadas más el
-- resto de lecturas rebasaban el límite de 50 subpeticiones por invocación de
-- Cloudflare Workers y la página entera fallaba. Este wrapper por lote conserva
-- la regla en `privado.piezas_disponibles_proceso` (misma fuente de verdad) y
-- devuelve el mismo dato con una sola petición.

CREATE OR REPLACE FUNCTION public.obtener_piezas_disponibles_procesos(
  p_meta_proceso_ids uuid[]
)
RETURNS TABLE (
  meta_proceso_id uuid,
  disponibles numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT meta.id, privado.piezas_disponibles_proceso(meta.id)
  FROM public.metas_proceso_partida AS meta
  WHERE meta.id = ANY (coalesce(p_meta_proceso_ids, ARRAY[]::uuid[]));
$$;

REVOKE ALL ON FUNCTION public.obtener_piezas_disponibles_procesos(uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.obtener_piezas_disponibles_procesos(uuid[])
  TO service_role;

COMMENT ON FUNCTION public.obtener_piezas_disponibles_procesos(uuid[]) IS
  'PLAN-1: disponibilidad de piezas del previo para varias operaciones en una sola lectura. Solo service_role.';
