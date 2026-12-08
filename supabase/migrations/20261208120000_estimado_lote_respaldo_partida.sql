-- =============================================================================
-- Estimado del lote con respaldo en el tiempo estimado de la partida.
--
-- Observación del PO 2026-12-08: al cerrar el lote LAS21 (O-1226_06) el
-- estimado mostraba 0.25 h porque solo el ítem IT01 tenía programación (AR).
-- IT02, que también participa en la corrida, no aportaba horas y el lote
-- quedaba subestimado a la mitad.
--
-- La regla vigente ya suma el estimado de cada ítem de la corrida
-- (`20261204090000_cierre_por_estimado.sql`). Cuando un ítem no tiene AR, el
-- cierre individual reparte su `tiempo_estimado_minutos` entre sus metas con
-- piso de 0.25 h. Esta migración aplica la misma precedencia al lote:
--   1. suma de `programacion_areas.horas_estimadas` vigentes del ítem;
--   2. si no hay ninguna, `tiempo_estimado_minutos / metas`, mínimo 0.25 h;
--   3. el lote es la suma de los estimados de sus ítems.
--
-- Así LAS21 pasa de 0.25 h a 0.50 h (0.25 de IT01 + 0.25 de IT02) y el cierre
-- por estimado, la aprobación de exceso y la UI parten del mismo número.
-- =============================================================================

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
  v_item_horas numeric;
  v_partida_id uuid;
  v_metas integer;
BEGIN
  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF v_sesion.corrida_id IS NOT NULL THEN
    v_horas := 0;
    FOR v_partida_id IN
      SELECT item.partida_id
      FROM public.corrida_items AS item
      WHERE item.corrida_id = v_sesion.corrida_id
    LOOP
      SELECT coalesce(sum(programacion.horas_estimadas), 0)
      INTO v_item_horas
      FROM public.programacion_areas AS programacion
      WHERE programacion.partida_id = v_partida_id
        AND programacion.estado_planeacion <> 'cancelada'
        AND coalesce(programacion.es_continuacion, false) = false;

      -- Ítem sin programación: mismo reparto y piso que el cierre individual.
      IF coalesce(v_item_horas, 0) <= 0 THEN
        SELECT count(*) INTO v_metas
        FROM public.metas_proceso_partida AS meta
        WHERE meta.partida_id = v_partida_id;

        SELECT greatest(
          round((coalesce(partida.tiempo_estimado_minutos, 0) / 60.0)
            / greatest(coalesce(v_metas, 0), 1), 2),
          0.25
        ) INTO v_item_horas
        FROM public.partidas_orden_produccion AS partida
        WHERE partida.id = v_partida_id;
      END IF;

      v_horas := v_horas + coalesce(v_item_horas, 0);
    END LOOP;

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
  'Horas estimadas de una sesión: suma el estimado de los ítems del lote (con respaldo en el tiempo estimado de la partida) o el de la programación individual.';

REVOKE ALL ON FUNCTION privado.horas_estimadas_sesion(uuid)
  FROM PUBLIC, anon, authenticated;
