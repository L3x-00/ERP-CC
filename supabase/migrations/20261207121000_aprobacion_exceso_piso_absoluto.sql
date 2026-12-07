-- =============================================================================
-- Piso absoluto para la aprobación del exceso de estimado.
--
-- Regla vigente: el cierre pide aprobación cuando el tiempo declarado supera el
-- doble del estimado. Con estimados por debajo de una hora el doble se alcanza
-- demasiado pronto (0.5 h para una operación de 0.25 h), así que un doblado
-- normal termina pidiendo supervisor. Se agrega un piso: el exceso real debe
-- superar una hora completa salvo que el estimado ya sea de una hora o más.
--
--   horas > 2 * estimado AND (estimado >= 1 OR horas > estimado + 1)
--
-- La regla vive en un único helper y la usan el trigger, la solicitud y la
-- autorización, para que interfaz, servidor y supervisor no diverjan.
-- =============================================================================

CREATE OR REPLACE FUNCTION privado.requiere_aprobacion_exceso_estimado(
  p_estimado numeric,
  p_horas numeric
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(p_estimado, 0) > 0
     AND coalesce(p_horas, 0) > p_estimado * 2
     AND (p_estimado >= 1 OR coalesce(p_horas, 0) > p_estimado + 1);
$$;

COMMENT ON FUNCTION privado.requiere_aprobacion_exceso_estimado(numeric, numeric) IS
  'Exceso que exige supervisor: más del doble del estimado y más de una hora de exceso cuando el estimado es menor a una hora.';

REVOKE ALL ON FUNCTION privado.requiere_aprobacion_exceso_estimado(numeric, numeric)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Guardián único de todos los cierres.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION privado.validar_cierre_estimado_sesion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_estimado numeric;
  v_horas numeric;
  v_declarada boolean;
BEGIN
  IF NEW.estado_sesion <> 'finalizada'
     OR OLD.estado_sesion IS NOT DISTINCT FROM 'finalizada' THEN
    RETURN NEW;
  END IF;

  -- Una sesión invalidada por una corrección no vuelve a validarse.
  IF NEW.sesion_invalida IS TRUE THEN
    RETURN NEW;
  END IF;

  -- Cerrar una pausa sin producir conserva el fin y las horas ya registradas:
  -- no agrega tiempo nuevo y no necesita motivo ni aprobación. La corrección de
  -- avance sí cambia `fecha_fin`, así que pasa por la validación normal.
  IF OLD.estado_sesion = 'pausada'
     AND NEW.fecha_fin IS NOT DISTINCT FROM OLD.fecha_fin THEN
    RETURN NEW;
  END IF;

  v_estimado := privado.horas_estimadas_sesion(NEW.id);
  IF coalesce(v_estimado, 0) <= 0 OR NEW.fecha_fin IS NULL THEN
    RETURN NEW;
  END IF;

  v_horas := coalesce(
    (SELECT calculo.horas_netas
     FROM privado.calcular_horas_sesion_trabajo(NEW.fecha_inicio, NEW.fecha_fin) AS calculo),
    NEW.horas_netas,
    0
  );

  -- La corrección de una pausa pendiente de avance declara las horas con las
  -- que se cierra; se toma su fin como hora declarada. Esa ruta no captura
  -- motivo, así que se registra el olvido de cierre para dejar rastro.
  v_declarada := NEW.fecha_fin_declarada IS NOT NULL
    OR (OLD.estado_sesion = 'pausada' AND OLD.pendiente_actualizacion_avance IS TRUE);

  IF v_horas <= v_estimado + 1 THEN
    RETURN NEW;
  END IF;

  IF OLD.estado_sesion = 'pausada'
     AND OLD.pendiente_actualizacion_avance IS TRUE
     AND NEW.motivo_exceso IS NULL THEN
    NEW.motivo_exceso := 'OLVIDE_CERRAR';
    NEW.motivo_exceso_detalle := coalesce(
      NEW.motivo_exceso_detalle,
      'Corrección de avance de una pausa por jornada'
    );
  END IF;

  IF NOT v_declarada THEN
    RAISE EXCEPTION 'hora_fin_requerida' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.motivo_exceso IS NULL THEN
    RAISE EXCEPTION 'motivo_exceso_requerido' USING ERRCODE = 'check_violation';
  END IF;

  IF privado.requiere_aprobacion_exceso_estimado(v_estimado, v_horas)
     AND NOT EXISTS (
       SELECT 1
       FROM public.autorizaciones_hora_extra AS autorizacion
       WHERE autorizacion.sesion_id = NEW.id
         AND autorizacion.tipo = 'EXCESO_ESTIMADO'
         AND autorizacion.estado IN ('VIGENTE_ESTIMADO', 'USADA')
         AND autorizacion.horas_autorizadas >= round(v_horas, 2)
     ) THEN
    RAISE EXCEPTION 'aprobacion_supervisor_requerida' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION privado.validar_cierre_estimado_sesion() IS
  'Exige hora real, motivo y aprobación cuando una sesión cierra por encima del estimado.';

-- ---------------------------------------------------------------------------
-- 2. Solicitud de aprobación del exceso (misma firma vigente).
-- ---------------------------------------------------------------------------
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

  IF NOT privado.requiere_aprobacion_exceso_estimado(v_estimado, v_horas) THEN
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
    left('Cierre sobre el umbral de aprobación: '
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
  'Crea o reabre la solicitud de aprobación cuando el cierre supera el umbral de exceso. Acepta las horas declaradas del avance. Solo service_role.';

REVOKE ALL ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid, numeric)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Autorización directa por supervisor.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.autorizar_exceso_estimado(
  p_sesion_id uuid,
  p_actor_id uuid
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
  IF p_sesion_id IS NULL OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'solicitud_exceso_invalida' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (
    privado.actor_con_permiso(p_actor_id, 'aprobar_ordenes')
    OR privado.actor_con_permiso(p_actor_id, 'gestionar_produccion')
  ) THEN
    RAISE EXCEPTION 'sin_permiso_exceso_estimado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND OR v_sesion.estado_sesion NOT IN ('activa', 'pausada') THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  v_estimado := privado.horas_estimadas_sesion(p_sesion_id);
  SELECT calculo.horas_netas INTO v_horas
  FROM privado.calcular_horas_sesion_trabajo(
    v_sesion.fecha_inicio, coalesce(v_sesion.fecha_fin_declarada, now())) AS calculo;

  IF NOT privado.requiere_aprobacion_exceso_estimado(v_estimado, v_horas) THEN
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
    UPDATE public.autorizaciones_hora_extra AS autorizacion
    SET estado = 'VIGENTE_ESTIMADO',
        horas_autorizadas = round(v_horas, 2),
        horas_estimadas = v_estimado,
        autorizado_por = p_actor_id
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
    left('Exceso de estimado autorizado: '
      || round(v_horas, 2) || ' h declaradas vs ' || v_estimado || ' h estimadas', 300),
    p_actor_id,
    'VIGENTE_ESTIMADO',
    'EXCESO_ESTIMADO',
    v_estimado
  )
  RETURNING
    autorizaciones_hora_extra.id,
    autorizaciones_hora_extra.estado,
    autorizaciones_hora_extra.horas_autorizadas;
END;
$$;

COMMENT ON FUNCTION public.autorizar_exceso_estimado(uuid, uuid) IS
  'Aprueba directamente el exceso de estimado sobre el umbral (supervisor o administrador). Solo service_role.';

REVOKE ALL ON FUNCTION public.autorizar_exceso_estimado(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autorizar_exceso_estimado(uuid, uuid)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Resolución de una solicitud pendiente.
--    Una solicitud creada con la regla anterior (solo el doble) ya no debe
--    aprobarse si hoy no alcanza el piso: se rechaza la aprobación en vez de
--    dejar una autorización que el cierre ya no necesita.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolver_exceso_estimado(
  p_id uuid,
  p_aprobar boolean,
  p_autorizador_id uuid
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
  v_solicitud public.autorizaciones_hora_extra%ROWTYPE;
BEGIN
  IF p_id IS NULL OR p_autorizador_id IS NULL THEN
    RAISE EXCEPTION 'solicitud_exceso_invalida' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (
    privado.actor_con_permiso(p_autorizador_id, 'aprobar_ordenes')
    OR privado.actor_con_permiso(p_autorizador_id, 'gestionar_produccion')
  ) THEN
    RAISE EXCEPTION 'sin_permiso_exceso_estimado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_solicitud
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.id = p_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_solicitud.tipo <> 'EXCESO_ESTIMADO'
     OR v_solicitud.estado <> 'SOLICITADA_ESTIMADO' THEN
    RAISE EXCEPTION 'solicitud_no_pendiente' USING ERRCODE = 'check_violation';
  END IF;

  IF p_aprobar
     AND coalesce(v_solicitud.horas_estimadas, 0) > 0
     AND NOT privado.requiere_aprobacion_exceso_estimado(
       v_solicitud.horas_estimadas,
       v_solicitud.horas_autorizadas
     ) THEN
    RAISE EXCEPTION 'aprobacion_supervisor_no_requerida' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.autorizaciones_hora_extra AS autorizacion
  SET estado = CASE WHEN p_aprobar THEN 'VIGENTE_ESTIMADO' ELSE 'RECHAZADA' END,
      autorizado_por = p_autorizador_id
  WHERE autorizacion.id = p_id;

  RETURN QUERY
  SELECT autorizacion.id, autorizacion.estado, autorizacion.horas_autorizadas
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.id = p_id;
END;
$$;

COMMENT ON FUNCTION public.resolver_exceso_estimado(uuid, boolean, uuid) IS
  'Aprueba (VIGENTE_ESTIMADO) o rechaza una solicitud de exceso de estimado. No aprueba solicitudes que ya no alcanzan el piso vigente. Solo service_role.';

REVOKE ALL ON FUNCTION public.resolver_exceso_estimado(uuid, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolver_exceso_estimado(uuid, boolean, uuid)
  TO service_role;
