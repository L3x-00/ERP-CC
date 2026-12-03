-- C15/C12 - La justificación y la solicitud de horas extra miden el DÍA, no la sesión.
--
-- Defecto corregido: el cierre (C20/C27) suma las horas netas del operador en el
-- día laboral de Tijuana, pero `justificar_horas_extra_operador` (C15) y
-- `solicitar_horas_extra_operador` (C12) comparaban solo la sesión en curso.
-- Si el operador ya había cerrado horas en otra sesión del mismo día, el cierre
-- exigía autorización y las dos salidas del aviso respondían
-- `horas_extra_no_requeridas`: un callejón sin salida (OP-001251).
--
-- Ambas RPC conservan su firma y su contrato. La base del cálculo es la misma
-- que usa el cierre: horas netas de la sesión (hasta la hora real declarada, si
-- existe) más las horas ya cerradas o pausadas del operador en ese día.
-- El exceso se redondea hacia arriba a centésimas para que una autorización
-- VIGENTE cubra el mismo exceso que verá el cierre.

CREATE OR REPLACE FUNCTION public.justificar_horas_extra_operador(
  p_sesion_id uuid,
  p_operador_id uuid,
  p_motivo text
)
RETURNS TABLE (
  id uuid,
  orden_id uuid,
  sesion_id uuid,
  horas_autorizadas numeric,
  motivo text,
  estado text,
  creado_en timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_programacion public.programacion_areas%ROWTYPE;
  v_horas_netas numeric;
  v_horas_dia numeric;
  v_jornada numeric;
  v_exceso numeric;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_existente public.autorizaciones_hora_extra%ROWTYPE;
  v_dia date;
  v_fin timestamptz;
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL
     OR char_length(v_motivo) < 10 OR char_length(v_motivo) > 270 THEN
    RAISE EXCEPTION 'justificacion_horas_extra_invalida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;

  IF NOT FOUND OR v_sesion.operador_id <> p_operador_id
     OR v_sesion.estado_sesion <> 'activa' THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_programacion
  FROM public.programacion_areas AS programacion
  WHERE programacion.id = v_sesion.programacion_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'programacion_inexistente' USING ERRCODE = 'no_data_found';
  END IF;

  v_jornada := privado.obtener_jornada_recurso_turno(
    v_programacion.recurso_id, v_programacion.fecha_programada, v_programacion.turno);

  -- La hora real declarada manda, igual que en el cierre; sin ella, now().
  v_fin := coalesce(v_sesion.fecha_fin_declarada, now());
  SELECT calculo.horas_netas INTO v_horas_netas
  FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fin) AS calculo;

  v_dia := (v_sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date;
  v_horas_dia := greatest(coalesce(v_horas_netas, 0), 0)
    + coalesce(privado.horas_netas_operador_dia(v_sesion.operador_id, v_dia), 0);

  v_exceso := ceil(greatest(v_horas_dia - v_jornada, 0::numeric) * 100) / 100;

  IF v_exceso <= 0 THEN
    RAISE EXCEPTION 'horas_extra_no_requeridas' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_existente
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.sesion_id = p_sesion_id
    AND autorizacion.estado IN ('SOLICITADA', 'JUSTIFICADA')
  ORDER BY autorizacion.creado_en DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.autorizaciones_hora_extra AS autorizacion
    SET estado = 'JUSTIFICADA',
        horas_autorizadas = v_exceso,
        motivo = left('Justificación del operador: ' || v_motivo, 300),
        autorizado_por = p_operador_id
    WHERE autorizacion.id = v_existente.id;
  ELSE
    INSERT INTO public.autorizaciones_hora_extra (
      orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado
    ) VALUES (
      v_sesion.orden_id,
      p_sesion_id,
      v_exceso,
      left('Justificación del operador: ' || v_motivo, 300),
      p_operador_id,
      'JUSTIFICADA'
    )
    RETURNING * INTO v_existente;
  END IF;

  RETURN QUERY
  SELECT autorizacion.id, autorizacion.orden_id, autorizacion.sesion_id,
    autorizacion.horas_autorizadas, autorizacion.motivo, autorizacion.estado,
    autorizacion.creado_en
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.id = v_existente.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.solicitar_horas_extra_operador(
  p_sesion_id uuid,
  p_operador_id uuid
)
RETURNS TABLE (
  id uuid,
  orden_id uuid,
  sesion_id uuid,
  horas_autorizadas numeric,
  motivo text,
  estado text,
  creado_en timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_programacion public.programacion_areas%ROWTYPE;
  v_horas_netas numeric;
  v_horas_dia numeric;
  v_jornada numeric;
  v_exceso numeric;
  v_existente public.autorizaciones_hora_extra%ROWTYPE;
  v_dia date;
  v_fin timestamptz;
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL THEN
    RAISE EXCEPTION 'solicitud_horas_extra_invalida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;

  IF NOT FOUND OR v_sesion.operador_id <> p_operador_id OR v_sesion.estado_sesion <> 'activa' THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_programacion
  FROM public.programacion_areas AS programacion
  WHERE programacion.id = v_sesion.programacion_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'programacion_inexistente' USING ERRCODE = 'no_data_found';
  END IF;

  v_jornada := privado.obtener_jornada_recurso_turno(
    v_programacion.recurso_id, v_programacion.fecha_programada, v_programacion.turno);

  v_fin := coalesce(v_sesion.fecha_fin_declarada, now());
  SELECT calculo.horas_netas INTO v_horas_netas
  FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fin) AS calculo;

  v_dia := (v_sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date;
  v_horas_dia := greatest(coalesce(v_horas_netas, 0), 0)
    + coalesce(privado.horas_netas_operador_dia(v_sesion.operador_id, v_dia), 0);

  v_exceso := ceil(greatest(v_horas_dia - v_jornada, 0::numeric) * 100) / 100;

  IF v_exceso <= 0 THEN
    RAISE EXCEPTION 'horas_extra_no_requeridas' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_existente
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.sesion_id = p_sesion_id
    AND autorizacion.estado = 'SOLICITADA'
  ORDER BY autorizacion.creado_en DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    RETURN QUERY
    SELECT v_existente.id, v_existente.orden_id, v_existente.sesion_id,
      v_existente.horas_autorizadas, v_existente.motivo, v_existente.estado,
      v_existente.creado_en;
    RETURN;
  END IF;

  RETURN QUERY
  INSERT INTO public.autorizaciones_hora_extra (
    orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado
  ) VALUES (
    v_sesion.orden_id,
    p_sesion_id,
    greatest(v_exceso, 0.25),
    'Solicitud automática: el día excede la jornada del turno.',
    p_operador_id,
    'SOLICITADA'
  )
  RETURNING
    autorizaciones_hora_extra.id,
    autorizaciones_hora_extra.orden_id,
    autorizaciones_hora_extra.sesion_id,
    autorizaciones_hora_extra.horas_autorizadas,
    autorizaciones_hora_extra.motivo,
    autorizaciones_hora_extra.estado,
    autorizaciones_hora_extra.creado_en;
END;
$$;
