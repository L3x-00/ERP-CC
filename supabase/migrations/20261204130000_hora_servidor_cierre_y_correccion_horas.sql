-- =============================================================================
-- Cierre con la hora del servidor y corrección administrativa de horas.
--
-- Problema observado (2026-12-03, OP-001251): el operador abrió la ficha por la
-- mañana y la cerró por la tarde. El reloj del aviso se congeló al montar y el
-- campo de hora se prellenó con `inicio + estimado`, así que el cierre registró
-- 16:00 como fin y 8.06 h netas aunque el trabajo real fue de 2 h. Además,
-- cualquier hora posterior a la de apertura se rechazaba como futura.
--
-- Reglas de esta migración:
--   1. `registrar_hora_fin_sesion(NULL)` sella el `now()` del servidor. Ya no
--      hace falta que el navegador mande una hora para cerrar. Si una hora
--      declarada ya existe (reintento tras una aprobación), se conserva para no
--      mover las horas que el supervisor autorizó.
--   2. Toda corrección que baje `horas_netas` de una sesión ya finalizada debe
--      mover `fecha_fin`. Un trigger lo impide; así el cálculo por intervalo, la
--      carga diaria y la matriz no quedan desincronizados. Se excluye
--      `sesion_invalida` porque el descarte administrativo ya no cuenta horas.
--   3. `corregir_horas_sesion_administrativa` aplica la corrección de forma
--      auditada: mueve `fecha_fin`/`fecha_fin_declarada`, recalcula brutas,
--      netas y el tiempo real de la partida, y deja un registro en `logs`.
--
-- Solo service_role ejecuta la RPC. El remoto se aplica con el procedimiento del
-- PO; no usar `supabase db push`.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Hora de fin declarada: NULL significa «ahora» en el servidor.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_hora_fin_sesion(
  p_sesion_id uuid,
  p_operador_id uuid,
  p_fecha_fin timestamptz
)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_fecha_fin timestamptz;
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL THEN
    RAISE EXCEPTION 'hora_fin_invalida' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_sesion.operador_id <> p_operador_id
     OR (
       v_sesion.estado_sesion <> 'activa'
       AND NOT (
         v_sesion.estado_sesion = 'pausada'
         AND v_sesion.pendiente_actualizacion_avance
       )
     ) THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  -- Sin hora explícita se sella el reloj del servidor en este instante. Si ya
  -- había una hora declarada, se conserva: es la que se usó para aprobar un
  -- exceso y el reintento debe cerrar con esas mismas horas.
  v_fecha_fin := coalesce(p_fecha_fin, v_sesion.fecha_fin_declarada, now());

  IF v_fecha_fin > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'fecha_fin_futura' USING ERRCODE = 'check_violation';
  END IF;
  IF v_fecha_fin < v_sesion.fecha_inicio THEN
    RAISE EXCEPTION 'fecha_fin_anterior_inicio' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.sesiones_trabajo AS sesion
  SET fecha_fin_declarada = v_fecha_fin
  WHERE sesion.id = p_sesion_id;
  RETURN v_fecha_fin;
END;
$$;

COMMENT ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) IS
  'C20: guarda la hora real declarada; NULL sella el now() del servidor. Conserva una hora ya declarada para no mover horas aprobadas. Solo service_role.';

REVOKE ALL ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Coherencia: bajar horas de una sesión finalizada exige mover `fecha_fin`.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION privado.validar_correccion_horas_sesion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Solo sesiones ya cerradas que siguen contando. El descarte administrativo
  -- (`sesion_invalida = true`) queda fuera porque no suma horas.
  IF OLD.estado_sesion = 'finalizada'
     AND NEW.estado_sesion = 'finalizada'
     AND coalesce(NEW.sesion_invalida, false) = false
     AND NEW.horas_netas IS DISTINCT FROM OLD.horas_netas
     AND NEW.horas_netas < OLD.horas_netas
     AND NEW.fecha_fin IS NOT DISTINCT FROM OLD.fecha_fin THEN
    RAISE EXCEPTION 'correccion_horas_requiere_fecha_fin' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION privado.validar_correccion_horas_sesion() IS
  'Una corrección que baja horas_netas de una sesión finalizada debe mover fecha_fin para conservar el cálculo por intervalo.';

DROP TRIGGER IF EXISTS trg_validar_correccion_horas_sesion ON public.sesiones_trabajo;
CREATE TRIGGER trg_validar_correccion_horas_sesion
  BEFORE UPDATE ON public.sesiones_trabajo
  FOR EACH ROW
  EXECUTE FUNCTION privado.validar_correccion_horas_sesion();

-- ---------------------------------------------------------------------------
-- 3. Corrección administrativa auditada de las horas de una sesión cerrada.
--
-- La hora de fin se reconstruye desde el inicio sumando las horas reales. Si el
-- tramo cruza la comida, se extiende el fin lo mismo que descuenta el motor para
-- que las horas netas queden exactamente en `p_horas_reales`.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.corregir_horas_sesion_administrativa(
  p_sesion_id uuid,
  p_horas_reales numeric,
  p_actor_id uuid,
  p_motivo text,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  estado_sesion text,
  horas_brutas numeric,
  horas_netas numeric,
  fecha_fin timestamptz,
  tiempo_real_minutos numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_fecha_fin timestamptz;
  v_horas_brutas numeric;
  v_horas_netas numeric;
  v_comida numeric;
  v_minutos numeric;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF p_sesion_id IS NULL OR p_actor_id IS NULL
     OR p_horas_reales IS NULL OR p_horas_reales <= 0
     OR p_horas_reales > 24 * 31 THEN
    RAISE EXCEPTION 'correccion_horas_invalida' USING ERRCODE = '22023';
  END IF;
  IF NOT (
    privado.actor_con_permiso(p_actor_id, 'gestionar_produccion')
    OR privado.actor_con_permiso(p_actor_id, 'aprobar_ordenes')
  ) THEN
    RAISE EXCEPTION 'sin_permiso_correccion_horas' USING ERRCODE = '42501';
  END IF;
  IF v_motivo IS NOT NULL AND char_length(v_motivo) > 500 THEN
    RAISE EXCEPTION 'motivo_correccion_invalido' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_sesion.estado_sesion <> 'finalizada'
     OR coalesce(v_sesion.sesion_invalida, false) THEN
    RAISE EXCEPTION 'sesion_no_finalizada' USING ERRCODE = '23514';
  END IF;

  -- Esta ruta corrige de más a menos. Subir horas exige un cierre nuevo para
  -- que pasen las validaciones de estimado y aprobación.
  IF p_horas_reales >= coalesce(v_sesion.horas_netas, 0) THEN
    RAISE EXCEPTION 'correccion_no_reduce_horas' USING ERRCODE = '22023';
  END IF;

  v_fecha_fin := v_sesion.fecha_inicio + (p_horas_reales || ' hours')::interval;
  SELECT calculo.horas_brutas - calculo.horas_netas INTO v_comida
  FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fecha_fin) AS calculo;
  v_fecha_fin := v_fecha_fin + (coalesce(v_comida, 0) || ' hours')::interval;

  SELECT calculo.horas_brutas, calculo.horas_netas
  INTO v_horas_brutas, v_horas_netas
  FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fecha_fin) AS calculo;

  IF v_fecha_fin > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'fecha_fin_futura' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.sesiones_trabajo AS sesion
  SET fecha_fin = v_fecha_fin,
      fecha_fin_declarada = v_fecha_fin,
      horas_brutas = v_horas_brutas,
      horas_netas = p_horas_reales
  WHERE sesion.id = p_sesion_id;

  v_minutos := privado.recalcular_tiempo_real_partida(v_sesion.partida_id);

  INSERT INTO public.logs (
    usuario_id, nombre_usuario, rol, accion, modulo, recurso_id, detalles,
    correlation_id
  )
  SELECT
    usuario.id,
    usuario.nombre_completo,
    usuario.rol,
    'corregir_horas_sesion_administrativa',
    'produccion',
    v_sesion.id::text,
    jsonb_build_object(
      'sesionId', v_sesion.id,
      'partidaId', v_sesion.partida_id,
      'operadorId', v_sesion.operador_id,
      'horasNetasAnteriores', v_sesion.horas_netas,
      'horasNetasNuevas', p_horas_reales,
      'fechaFinAnterior', v_sesion.fecha_fin,
      'fechaFinNueva', v_fecha_fin,
      'motivo', v_motivo
    ),
    p_correlation_id
  FROM public.usuarios AS usuario
  WHERE usuario.id = p_actor_id;

  RETURN QUERY
  SELECT v_sesion.id, 'finalizada'::text, v_horas_brutas, p_horas_reales,
    v_fecha_fin, v_minutos;
END;
$$;

COMMENT ON FUNCTION public.corregir_horas_sesion_administrativa(uuid, numeric, uuid, text, uuid) IS
  'Corrige a la baja las horas de una sesión finalizada: mueve fecha_fin, recalcula brutas/netas y el tiempo real de la partida, y audita. Solo service_role.';

REVOKE ALL ON FUNCTION public.corregir_horas_sesion_administrativa(uuid, numeric, uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.corregir_horas_sesion_administrativa(uuid, numeric, uuid, text, uuid)
  TO service_role;
