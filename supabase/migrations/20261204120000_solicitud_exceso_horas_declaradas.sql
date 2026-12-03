-- =============================================================================
-- La solicitud de exceso de estimado debe usar el tiempo declarado del avance.
--
-- La corrección de una pausa por jornada (`actualizar_avance_sesion_pausada`)
-- escribe `fecha_fin` pero no `fecha_fin_declarada`. Si el trigger rechaza el
-- cierre por superar el doble del estimado, la acción del servidor solicita la
-- aprobación después de que la transacción falló. Sin este parámetro la RPC
-- medía `now()` y registraba las horas transcurridas (por ejemplo 8 h) en vez
-- de las horas realmente declaradas por el operador (por ejemplo 2 h).
-- =============================================================================

DROP FUNCTION IF EXISTS public.solicitar_aprobacion_exceso_estimado(uuid, uuid);

CREATE OR REPLACE FUNCTION public.solicitar_aprobacion_exceso_estimado(
  p_sesion_id uuid,
  p_actor_id uuid,
  p_horas_declaradas numeric DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  estado text,
  horas_autorizadas numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_estimado numeric;
  v_horas numeric;
  v_existente public.autorizaciones_hora_extra%ROWTYPE;
BEGIN
  IF p_sesion_id IS NULL OR p_actor_id IS NULL
     OR (p_horas_declaradas IS NOT NULL AND p_horas_declaradas < 0) THEN
    RAISE EXCEPTION 'solicitud_exceso_invalida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND OR v_sesion.estado_sesion NOT IN ('activa', 'pausada') THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;
  IF v_sesion.operador_id <> p_actor_id
     AND NOT privado.actor_con_permiso(p_actor_id, 'gestionar_produccion') THEN
    RAISE EXCEPTION 'sin_permiso_exceso_estimado' USING ERRCODE = '42501';
  END IF;

  v_estimado := privado.horas_estimadas_sesion(p_sesion_id);
  IF p_horas_declaradas IS NOT NULL THEN
    -- El avance ya declara horas netas del bloque; se respetan tal cual.
    v_horas := round(p_horas_declaradas, 2);
  ELSE
    SELECT calculo.horas_netas INTO v_horas
    FROM privado.calcular_horas_sesion_trabajo(
      v_sesion.fecha_inicio, coalesce(v_sesion.fecha_fin_declarada, now())) AS calculo;
  END IF;

  IF coalesce(v_estimado, 0) <= 0
     OR coalesce(v_horas, 0) <= v_estimado * 2 THEN
    RAISE EXCEPTION 'aprobacion_supervisor_no_requerida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_existente
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.sesion_id = p_sesion_id
    AND autorizacion.tipo = 'EXCESO_ESTIMADO'
    AND autorizacion.estado IN ('SOLICITADA_ESTIMADO', 'VIGENTE_ESTIMADO')
  ORDER BY autorizacion.creado_en DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    -- Un aumento del tiempo declarado reabre la aprobación: una autorización
    -- anterior no cubre horas que el supervisor no vio.
    UPDATE public.autorizaciones_hora_extra AS autorizacion
    SET estado = 'SOLICITADA_ESTIMADO',
        horas_autorizadas = greatest(autorizacion.horas_autorizadas, round(v_horas, 2)),
        horas_estimadas = v_estimado
    WHERE autorizacion.id = v_existente.id;
    RETURN QUERY
    SELECT autorizacion.id, autorizacion.estado, autorizacion.horas_autorizadas
    FROM public.autorizaciones_hora_extra AS autorizacion
    WHERE autorizacion.id = v_existente.id;
    RETURN;
  END IF;

  RETURN QUERY
  INSERT INTO public.autorizaciones_hora_extra (
    orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado,
    tipo, horas_estimadas
  ) VALUES (
    v_sesion.orden_id,
    p_sesion_id,
    round(v_horas, 2),
    left('Cierre superior al doble del estimado: '
      || round(v_horas, 2) || ' h declaradas vs ' || v_estimado || ' h estimadas', 300),
    p_actor_id,
    'SOLICITADA_ESTIMADO',
    'EXCESO_ESTIMADO',
    v_estimado
  )
  RETURNING
    autorizaciones_hora_extra.id,
    autorizaciones_hora_extra.estado,
    autorizaciones_hora_extra.horas_autorizadas;
END;
$$;

COMMENT ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid, numeric) IS
  'Crea o reabre la solicitud de aprobación cuando el cierre supera el doble del estimado. Acepta las horas declaradas del avance. Solo service_role.';

REVOKE ALL ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid, numeric)
  TO service_role;
