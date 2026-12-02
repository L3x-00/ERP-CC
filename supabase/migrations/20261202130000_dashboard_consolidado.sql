-- =============================================================================
-- Optimización de llamadas a Supabase — tanda C (2026-12-02).
--
-- El dashboard ejecutaba hasta 4 RPC del dashboard en serie (ejecutivas, costo
-- TI, equipo y contador) más `obtener_kpis_sii`. Esta función compone en una
-- sola invocación las secciones que el rol tiene autorizadas.
--
-- No reimplementa reglas contables: delega en las RPC públicas existentes para
-- que los números, el redondeo y los privilegios vigentes no cambien. Solo
-- agrega round-trips; en READ COMMITTED cada sentencia conserva su snapshot y
-- todas comparten `now()` al inicio de la transacción.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.obtener_dashboard_consolidado(
  p_fecha_inicio timestamptz,
  p_fecha_fin timestamptz,
  p_usuario_id uuid,
  p_secciones text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_permitidas constant text[] := ARRAY['ejecutivas', 'costoTi', 'equipo', 'contador', 'vendedor'];
  v_resultado jsonb := '{}'::jsonb;
  v_costo jsonb;
BEGIN
  IF p_secciones IS NULL OR cardinality(p_secciones) = 0 THEN
    RAISE EXCEPTION 'secciones_dashboard_invalidas' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (p_secciones <@ v_permitidas) THEN
    RAISE EXCEPTION 'secciones_dashboard_invalidas' USING ERRCODE = 'check_violation';
  END IF;
  IF 'vendedor' = ANY(p_secciones) AND p_usuario_id IS NULL THEN
    RAISE EXCEPTION 'usuario_vendedor_requerido' USING ERRCODE = 'check_violation';
  END IF;

  IF 'ejecutivas' = ANY(p_secciones) THEN
    v_resultado := v_resultado || jsonb_build_object(
      'ejecutivas',
      public.obtener_metricas_dashboard_ejecutivo(p_fecha_inicio, p_fecha_fin)
    );
  END IF;

  -- OBS-29/TI: costo opcional. Igual que el servicio, un fallo de esta sección
  -- no tumba el dashboard; `WHEN OTHERS` no captura `query_canceled`, así que
  -- un statement_timeout sí cancela la invocación completa.
  IF 'costoTi' = ANY(p_secciones) THEN
    BEGIN
      v_costo := public.obtener_costo_ti_periodo(p_fecha_inicio, p_fecha_fin);
    EXCEPTION
      WHEN OTHERS THEN
        v_costo := NULL;
    END;
    IF v_costo IS NOT NULL THEN
      v_resultado := v_resultado || jsonb_build_object('costoTi', v_costo);
    END IF;
  END IF;

  IF 'equipo' = ANY(p_secciones) THEN
    v_resultado := v_resultado || jsonb_build_object(
      'equipo',
      public.obtener_metricas_pipeline_equipo(p_fecha_inicio, p_fecha_fin)
    );
  END IF;

  IF 'contador' = ANY(p_secciones) THEN
    v_resultado := v_resultado || jsonb_build_object(
      'contador',
      public.obtener_metricas_contador(p_fecha_inicio, p_fecha_fin)
    );
  END IF;

  IF 'vendedor' = ANY(p_secciones) THEN
    v_resultado := v_resultado || jsonb_build_object(
      'vendedor',
      public.obtener_metricas_vendedor(p_usuario_id, p_fecha_inicio, p_fecha_fin)
    );
  END IF;

  RETURN v_resultado;
END;
$$;

-- El anidamiento a las RPC públicas funciona por el owner de la función: las
-- funciones privadas están revocadas incluso de `service_role`. Se fija el
-- mismo owner que las RPC que agrega.
ALTER FUNCTION public.obtener_dashboard_consolidado(timestamptz, timestamptz, uuid, text[])
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.obtener_dashboard_consolidado(timestamptz, timestamptz, uuid, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.obtener_dashboard_consolidado(timestamptz, timestamptz, uuid, text[])
  TO service_role;

COMMENT ON FUNCTION public.obtener_dashboard_consolidado(timestamptz, timestamptz, uuid, text[])
  IS 'Compone las secciones autorizadas del dashboard por rol en una sola invocación; delega en las RPC existentes.';
