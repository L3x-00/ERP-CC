-- =============================================================================
-- Cierre de lote pausado por jornada: el operador justifica el exceso con la
-- hora real capturada y el cierre se completa en el mismo intento.
--
-- Problema observado (2026-12-01, LAS09):
--   * La pausa por jornada deja la sesión en `pausada` +
--     `pendiente_actualizacion_avance=true`.
--   * Si el operador declara una hora real posterior al corte, el cierre exige
--     una autorización. `justificar_horas_extra_operador` y
--     `solicitar_horas_extra_operador` solo aceptan `estado_sesion='activa'`,
--     así que desde la pausa no hay ninguna salida: el operador queda
--     bloqueado hasta que un administrador interviene.
--
-- Reglas de esta migración:
--   * La justificación mide el exceso del DÍA (sesión + demás sesiones
--     pausadas/finalizadas), igual que `cerrar_sesion_trabajo_operador`; medir
--     solo la sesión dejaba autorizaciones cortas y el cierre volvía a fallar.
--   * Usa `coalesce(fecha_fin_declarada, now())`, el mismo fin que el cierre.
--   * Acepta la pausa automática pendiente de avance, nunca una pausa manual.
--   * Si no hay exceso devuelve `autorizacion_id = NULL` sin error.
--   * Operador dueño -> JUSTIFICADA atada a la sesión. Administrador ->
--     VIGENTE con las horas exactas del exceso.
--
-- No cambia firmas existentes ni la RPC de cierre. Solo service_role.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.registrar_justificacion_cierre_sesion(
  p_sesion_id uuid,
  p_operador_id uuid,
  p_actor_id uuid,
  p_motivo text
)
RETURNS TABLE (
  autorizacion_id uuid,
  estado text,
  exceso numeric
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
  v_estado text;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_existente public.autorizaciones_hora_extra%ROWTYPE;
  v_dia date;
  v_fin timestamptz;
  v_id uuid;
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL OR p_actor_id IS NULL
     OR char_length(v_motivo) < 10 OR char_length(v_motivo) > 270 THEN
    RAISE EXCEPTION 'justificacion_horas_extra_invalida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sesion.operador_id <> p_operador_id
     OR NOT (
       v_sesion.estado_sesion = 'activa'
       OR (
         v_sesion.estado_sesion = 'pausada'
         AND v_sesion.pendiente_actualizacion_avance
       )
     ) THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_programacion
  FROM public.programacion_areas AS programacion
  WHERE programacion.id = v_sesion.programacion_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'programacion_inexistente' USING ERRCODE = 'no_data_found';
  END IF;

  v_fin := coalesce(v_sesion.fecha_fin_declarada, now());

  SELECT calculo.horas_netas INTO v_horas_netas
  FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fin) AS calculo;

  v_jornada := privado.obtener_jornada_recurso_turno(
    v_programacion.recurso_id, v_programacion.fecha_programada, v_programacion.turno);

  v_dia := (v_sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date;

  -- Horas del día sin contar esta sesión. Al cerrar, la pausa se reactiva y
  -- `horas_netas_operador_dia` deja de contarla; la justificación debe medir el
  -- mismo exceso que verá `cerrar_sesion_trabajo_operador`.
  SELECT coalesce(sum(sesion.horas_netas), 0)
  INTO v_horas_dia
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.operador_id = v_sesion.operador_id
    AND sesion.id <> v_sesion.id
    AND sesion.estado_sesion IN ('pausada', 'finalizada')
    AND (sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date = v_dia;

  v_horas_dia := coalesce(v_horas_netas, 0) + coalesce(v_horas_dia, 0);

  -- Sin exceso no hace falta autorización. Se redondea hacia arriba a centésimas
  -- porque la columna es numeric(6,2) y el cierre compara el exceso sin redondear.
  IF v_horas_dia <= v_jornada THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, 0::numeric;
    RETURN;
  END IF;
  v_exceso := ceil((v_horas_dia - v_jornada) * 100) / 100;

  IF p_actor_id = v_sesion.operador_id THEN
    v_estado := 'JUSTIFICADA';
  ELSE
    v_estado := 'VIGENTE';
  END IF;

  SELECT * INTO v_existente
  FROM public.autorizaciones_hora_extra AS autorizacion
  WHERE autorizacion.sesion_id = p_sesion_id
    AND autorizacion.estado IN ('SOLICITADA', 'JUSTIFICADA', 'VIGENTE')
  ORDER BY autorizacion.creado_en DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.autorizaciones_hora_extra AS autorizacion
    SET estado = v_estado,
        horas_autorizadas = greatest(v_exceso, autorizacion.horas_autorizadas),
        motivo = left('Cierre de lote: ' || v_motivo, 300),
        autorizado_por = p_actor_id
    WHERE autorizacion.id = v_existente.id
    RETURNING autorizacion.id INTO v_id;
  ELSE
    INSERT INTO public.autorizaciones_hora_extra (
      orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado
    ) VALUES (
      v_sesion.orden_id,
      p_sesion_id,
      v_exceso,
      left('Cierre de lote: ' || v_motivo, 300),
      p_actor_id,
      v_estado
    )
    RETURNING id INTO v_id;
  END IF;

  RETURN QUERY SELECT v_id, v_estado, v_exceso;
END;
$$;

COMMENT ON FUNCTION public.registrar_justificacion_cierre_sesion(uuid, uuid, uuid, text) IS
  'Cierre de lote: justifica (operador) o autoriza (administrador) el exceso del día usando la hora real declarada, también desde una pausa por jornada pendiente. Solo service_role.';

REVOKE ALL ON FUNCTION public.registrar_justificacion_cierre_sesion(uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_justificacion_cierre_sesion(uuid, uuid, uuid, text)
  TO service_role;
