-- =============================================================================
-- Cierre de lote con hora real por ítem y pausa por jornada en el tablero admin.
--
-- Reglas:
--   * Una sesión pausada por jornada y pendiente de avance puede declarar su
--     hora real de fin antes del cierre del lote. La hora se guarda en
--     fecha_fin_declarada y cerrar_sesion_lote la conserva al reactivar.
--   * La misma condición aplica a la limpieza de la hora declarada: si el cierre
--     falla, el Server Action no debe dejar una hora huérfana en una pausa.
--   * Una pausa manual (pendiente_actualizacion_avance = false) sigue rechazada,
--     igual que una sesión finalizada o de otro operador.
--   * Backfill: una corrida histórica que quedó EN_PROCESO antes de la
--     sincronización de la pausa por jornada pasa a PAUSADA. Solo si no tiene
--     ninguna sesión activa y sí una pausa pendiente; es idempotente.
--
-- Aplicar SOLO local; el PO autoriza el remoto con su procedimiento.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Hora real declarada: se admite la pausa por jornada pendiente de avance.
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
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL OR p_fecha_fin IS NULL THEN
    RAISE EXCEPTION 'hora_fin_invalida' USING ERRCODE = 'check_violation';
  END IF;
  IF p_fecha_fin > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'fecha_fin_futura' USING ERRCODE = 'check_violation';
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
  IF p_fecha_fin < v_sesion.fecha_inicio THEN
    RAISE EXCEPTION 'fecha_fin_anterior_inicio' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.sesiones_trabajo AS sesion
  SET fecha_fin_declarada = p_fecha_fin
  WHERE sesion.id = p_sesion_id;
  RETURN p_fecha_fin;
END;
$$;

COMMENT ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) IS
  'C20: guarda la hora real declarada por el operador; también en una pausa automática pendiente de avance. Solo service_role.';

REVOKE ALL ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_hora_fin_sesion(uuid, uuid, timestamptz) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Limpieza: misma condición para no dejar una hora huérfana si el cierre falla.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limpiar_hora_fin_sesion(
  p_sesion_id uuid,
  p_operador_id uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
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
  UPDATE public.sesiones_trabajo AS sesion
  SET fecha_fin_declarada = NULL
  WHERE sesion.id = p_sesion_id;
END;
$$;

COMMENT ON FUNCTION public.limpiar_hora_fin_sesion(uuid, uuid) IS
  'C20: descarta la hora real declarada tras un cierre fallido, también en una pausa automática pendiente. Solo service_role.';

REVOKE ALL ON FUNCTION public.limpiar_hora_fin_sesion(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.limpiar_hora_fin_sesion(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Backfill: sincroniza la corrida con su pausa pendiente.
-- ---------------------------------------------------------------------------
UPDATE public.corridas AS corrida
SET estado = 'PAUSADA'
WHERE corrida.estado = 'EN_PROCESO'
  AND EXISTS (
    SELECT 1
    FROM public.sesiones_trabajo AS sesion
    WHERE sesion.corrida_id = corrida.id
      AND sesion.estado_sesion = 'pausada'
      AND sesion.pendiente_actualizacion_avance
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.sesiones_trabajo AS sesion
    WHERE sesion.corrida_id = corrida.id
      AND sesion.estado_sesion = 'activa'
  );
