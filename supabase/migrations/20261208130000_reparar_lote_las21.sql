-- =============================================================================
-- Reparación puntual del lote LAS21 (orden O-1226_06).
--
-- Observación del cliente 2026-12-08: el lote se cerró desde el cierre de lote
-- declarando un fin a las 15:23 (hora del taller) cuando el registro se hizo a
-- las 20:06 UTC. La sesión quedó finalizada con 0.24 h, el lote COMPLETADA, su
-- AR completada y el avance de ambos ítems al tope de sus metas. El cliente
-- pidió devolverlo a "en proceso" para cerrarlo de nuevo con el modal
-- corregido (motivo del exceso y hora real de conclusión).
--
-- La reparación conserva:
--   * fecha_inicio de la sesión (15:08:50 UTC), para que el tiempo transcurrido
--     sea el real;
--   * el consumo de material (`registros_consumo_material`), que no movió
--     inventario y ya está valorizado;
--   * la sesión, la corrida y la AR (no se borran, se reabren).
--
-- La reparación elimina:
--   * los 2 avances registrados en el cierre (60 pz IT01 y 50 pz IT02), porque
--     las metas ya están al tope y un nuevo cierre fallaría con
--     `cantidad_excede_meta_proceso`;
--   * los 2 tiempos por ítem de la sesión, que se vuelven a capturar al cerrar.
--
-- Guardas: la migración no hace nada si la sesión no existe (bases nuevas o de
-- CI). Si existe pero su firma no coincide con el incidente, aborta para no
-- tocar datos distintos. Todos los cambios y el evento de bitácora se aplican
-- en la misma transacción de la migración.
-- =============================================================================

DO $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_corrida public.corridas%ROWTYPE;
  v_orden public.ordenes_produccion%ROWTYPE;
  v_it01 CONSTANT uuid := '68f68274-aa40-4fcb-b2e6-9c604ed2971d';
  v_it02 CONSTANT uuid := '2887ab65-6121-4d95-bfa7-b98b04da825f';
  v_ar CONSTANT uuid := '41c3ef91-83d3-4e56-9230-16f08e27b81d';
  v_cierre CONSTANT timestamptz := '2026-12-08 20:06:41.455734+00';
  v_avances integer;
  v_tiempos integer;
  v_hecho_it01 numeric;
  v_hecho_it02 numeric;
BEGIN
  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo
  WHERE id = '70e13da0-2646-4141-a489-cdaf6d641ca5';

  IF NOT FOUND THEN
    RAISE NOTICE 'Reparación LAS21 no aplica: la sesión no existe en esta base.';
    RETURN;
  END IF;

  IF v_sesion.estado_sesion <> 'finalizada'
     OR v_sesion.corrida_id IS DISTINCT FROM '7e459dd1-7ece-4479-ae13-2ce831194581'::uuid
     OR v_sesion.fecha_inicio IS DISTINCT FROM '2026-12-08 15:08:50.191048+00'::timestamptz
     OR v_sesion.fecha_fin IS DISTINCT FROM '2026-12-08 15:23:00+00'::timestamptz
     OR coalesce(v_sesion.piezas_producidas, 0) <> 60 THEN
    RAISE EXCEPTION 'reparacion_las21_firma_sesion_inesperada';
  END IF;

  SELECT * INTO v_corrida
  FROM public.corridas
  WHERE id = v_sesion.corrida_id;

  IF NOT FOUND
     OR v_corrida.codigo <> 'LAS21'
     OR v_corrida.estado <> 'COMPLETADA' THEN
    RAISE EXCEPTION 'reparacion_las21_firma_corrida_inesperada';
  END IF;

  SELECT * INTO v_orden
  FROM public.ordenes_produccion
  WHERE id = v_sesion.orden_id;

  IF NOT FOUND
     OR v_orden.folio <> 'O-1226_06'
     OR v_orden.estado <> 'en_proceso' THEN
    RAISE EXCEPTION 'reparacion_las21_firma_orden_inesperada';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.programacion_areas
    WHERE id = v_ar
      AND estado_planeacion = 'completada'
  ) THEN
    RAISE EXCEPTION 'reparacion_las21_firma_ar_inesperada';
  END IF;

  SELECT count(*) INTO v_avances
  FROM public.registros_avance_partida
  WHERE partida_id IN (v_it01, v_it02);

  SELECT coalesce(sum(cantidad_producida), 0) INTO v_hecho_it01
  FROM public.registros_avance_partida
  WHERE partida_id = v_it01;

  SELECT coalesce(sum(cantidad_producida), 0) INTO v_hecho_it02
  FROM public.registros_avance_partida
  WHERE partida_id = v_it02;

  SELECT count(*) INTO v_tiempos
  FROM public.sesion_item_tiempos
  WHERE sesion_id = v_sesion.id;

  IF v_avances <> 2
     OR v_tiempos <> 2
     OR v_hecho_it01 <> 60
     OR v_hecho_it02 <> 50
     OR EXISTS (
       SELECT 1
       FROM public.registros_avance_partida
       WHERE partida_id IN (v_it01, v_it02)
         AND creado_en <> v_cierre
     ) THEN
    RAISE EXCEPTION 'reparacion_las21_avance_inesperado';
  END IF;

  DELETE FROM public.registros_avance_partida
  WHERE partida_id IN (v_it01, v_it02);

  DELETE FROM public.sesion_item_tiempos
  WHERE sesion_id = v_sesion.id;

  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'activa',
      fecha_fin = NULL,
      fecha_fin_declarada = NULL,
      horas_brutas = 0,
      horas_netas = 0,
      piezas_producidas = 0,
      motivo_exceso = NULL,
      motivo_exceso_detalle = NULL
  WHERE id = v_sesion.id;

  UPDATE public.corridas
  SET estado = 'EN_PROCESO'
  WHERE id = v_corrida.id;

  UPDATE public.programacion_areas
  SET estado_planeacion = 'en_proceso'
  WHERE id = v_ar;

  INSERT INTO public.orden_eventos_cambio (orden_id, tipo, detalle, motivo, actor_id)
  VALUES (
    v_orden.id,
    'reparacion_reapertura_lote',
    jsonb_build_object(
      'sesion_id', v_sesion.id,
      'corrida_id', v_corrida.id,
      'programacion_id', v_ar,
      'avances_eliminados', v_avances,
      'tiempos_eliminados', v_tiempos,
      'horas_registradas', v_sesion.horas_netas,
      'piezas_registradas', v_sesion.piezas_producidas,
      'fecha_fin_anulada', v_sesion.fecha_fin,
      'fecha_inicio_conservada', v_sesion.fecha_inicio
    ),
    'Reapertura del lote LAS21: el cierre se registró a las 20:06 con fin declarado a las 15:23. Se conserva el consumo de material y se reinicia el avance para cerrar de nuevo con motivo y hora real.',
    NULL
  );
END;
$$;
