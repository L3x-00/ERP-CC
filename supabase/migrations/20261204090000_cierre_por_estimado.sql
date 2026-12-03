-- =============================================================================
-- Cierre guiado por el tiempo estimado de la operación.
--
-- Regla:
--   * El inicio de la sesión no se edita. La hora real de conclusión sí.
--   * Si el tiempo neto supera el estimado en más de 1 h, el cierre exige una
--     hora real declarada y un motivo.
--   * Si el tiempo declarado supera el doble del estimado, se exige una
--     aprobación de supervisor.
--
-- La autoridad final es el trigger `privado.validar_cierre_estimado_sesion`.
-- Cubre todas las rutas que llevan una sesión a `finalizada`, incluidas las
-- RPC de operador, supervisor, lote y corrección de una pausa.
--
-- La aprobación reutiliza `autorizaciones_hora_extra` con
-- `tipo = 'EXCESO_ESTIMADO'` y estados propios
-- (`SOLICITADA_ESTIMADO`/`VIGENTE_ESTIMADO`). Así no se mezcla con la
-- autorización de jornada (C12/C15), que conserva sus estados y funciones sin
-- cambios.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tipo de autorización y estimado congelado al solicitar.
-- ---------------------------------------------------------------------------
ALTER TABLE public.autorizaciones_hora_extra
  ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'JORNADA',
  ADD COLUMN IF NOT EXISTS horas_estimadas numeric(8,2);

ALTER TABLE public.autorizaciones_hora_extra
  DROP CONSTRAINT IF EXISTS autorizaciones_hora_extra_tipo_valido;
ALTER TABLE public.autorizaciones_hora_extra
  ADD CONSTRAINT autorizaciones_hora_extra_tipo_valido
  CHECK (tipo IN ('JORNADA', 'EXCESO_ESTIMADO'));

ALTER TABLE public.autorizaciones_hora_extra
  DROP CONSTRAINT IF EXISTS autorizaciones_hora_extra_estado_valido;
ALTER TABLE public.autorizaciones_hora_extra
  ADD CONSTRAINT autorizaciones_hora_extra_estado_valido CHECK (
    estado IN (
      'SOLICITADA', 'VIGENTE', 'USADA', 'RECHAZADA', 'REVOCADA', 'JUSTIFICADA',
      'SOLICITADA_ESTIMADO', 'VIGENTE_ESTIMADO'
    ));

COMMENT ON COLUMN public.autorizaciones_hora_extra.tipo IS
  'JORNADA (C12/C15) o EXCESO_ESTIMADO (cierre superior al doble del estimado).';
COMMENT ON COLUMN public.autorizaciones_hora_extra.horas_estimadas IS
  'Estimado de la operación al momento de la solicitud; trazabilidad del exceso.';

CREATE UNIQUE INDEX IF NOT EXISTS ux_autorizaciones_exceso_estimado_activa
  ON public.autorizaciones_hora_extra (sesion_id, tipo)
  WHERE tipo = 'EXCESO_ESTIMADO'
    AND estado IN ('SOLICITADA_ESTIMADO', 'VIGENTE_ESTIMADO');

-- ---------------------------------------------------------------------------
-- 2. Estimado de la sesión.
--
-- Para una sesión de lote se suma el estimado de todos los ítems de la
-- corrida, igual que `lote.limiteHoras`. Para una sesión individual se usa la
-- programación de la sesión y, si no tiene horas, el tiempo estimado de la
-- partida repartido entre sus metas (misma precedencia de `estimarHorasProceso`).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION privado.horas_estimadas_sesion(p_sesion_id uuid)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_horas numeric;
  v_metas integer;
BEGIN
  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF v_sesion.corrida_id IS NOT NULL THEN
    SELECT coalesce(sum(item.horas), 0) INTO v_horas
    FROM (
      SELECT (
        SELECT coalesce(sum(programacion.horas_estimadas), 0)
        FROM public.programacion_areas AS programacion
        WHERE programacion.partida_id = corrida_item.partida_id
          AND programacion.estado_planeacion <> 'cancelada'
          AND coalesce(programacion.es_continuacion, false) = false
      ) AS horas
      FROM public.corrida_items AS corrida_item
      WHERE corrida_item.corrida_id = v_sesion.corrida_id
    ) AS item;
    RETURN round(coalesce(v_horas, 0), 2);
  END IF;

  SELECT programacion.horas_estimadas INTO v_horas
  FROM public.programacion_areas AS programacion
  WHERE programacion.id = v_sesion.programacion_id;
  IF coalesce(v_horas, 0) > 0 THEN
    RETURN round(v_horas, 2);
  END IF;

  SELECT count(*) INTO v_metas
  FROM public.metas_proceso_partida AS meta
  WHERE meta.partida_id = v_sesion.partida_id;

  SELECT greatest(
    round((coalesce(partida.tiempo_estimado_minutos, 0) / 60.0)
      / greatest(coalesce(v_metas, 0), 1), 2),
    0.25
  ) INTO v_horas
  FROM public.partidas_orden_produccion AS partida
  WHERE partida.id = v_sesion.partida_id;

  RETURN coalesce(v_horas, 0);
END;
$$;

COMMENT ON FUNCTION privado.horas_estimadas_sesion(uuid) IS
  'Horas estimadas de una sesión: estimado del lote o de la programación individual.';

REVOKE ALL ON FUNCTION privado.horas_estimadas_sesion(uuid)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Guardián único de todos los cierres.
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

  IF v_horas > v_estimado * 2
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

DROP TRIGGER IF EXISTS trg_validar_cierre_estimado_sesion ON public.sesiones_trabajo;
CREATE TRIGGER trg_validar_cierre_estimado_sesion
  BEFORE UPDATE ON public.sesiones_trabajo
  FOR EACH ROW
  EXECUTE FUNCTION privado.validar_cierre_estimado_sesion();

-- ---------------------------------------------------------------------------
-- 4. Solicitud y aprobación del exceso de estimado.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.solicitar_aprobacion_exceso_estimado(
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
  SELECT calculo.horas_netas INTO v_horas
  FROM privado.calcular_horas_sesion_trabajo(
    v_sesion.fecha_inicio, coalesce(v_sesion.fecha_fin_declarada, now())) AS calculo;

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

COMMENT ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid) IS
  'Crea o reabre la solicitud de aprobación cuando el cierre supera el doble del estimado. Solo service_role.';

REVOKE ALL ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solicitar_aprobacion_exceso_estimado(uuid, uuid)
  TO service_role;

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
  'Aprueba directamente el exceso de estimado (supervisor o administrador). Solo service_role.';

REVOKE ALL ON FUNCTION public.autorizar_exceso_estimado(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autorizar_exceso_estimado(uuid, uuid)
  TO service_role;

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
  'Aprueba (VIGENTE_ESTIMADO) o rechaza una solicitud de exceso de estimado. Solo service_role.';

REVOKE ALL ON FUNCTION public.resolver_exceso_estimado(uuid, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolver_exceso_estimado(uuid, boolean, uuid)
  TO service_role;
