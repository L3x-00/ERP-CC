-- =============================================================================
-- Lote pausado por jornada: aparece en «Actualizar avance» y se cierra con el
-- mismo formulario del lote, pidiendo el motivo de las horas excedidas.
--
-- Reglas:
--   * La pausa automática por jornada pausa la única sesión de la corrida; la
--     corrida debe reflejarlo para que el tablero del operador la trate como un
--     lote pausado y no como trabajo en curso.
--   * El cierre del lote acepta la sesión pausada con
--     pendiente_actualizacion_avance=true y la reactiva DENTRO de la misma
--     transacción, fijando fecha_fin_declarada con el corte de la jornada. Si el
--     cierre falla, todo revierte y la sesión sigue pausada y pendiente.
--   * La reactivación previa evita el doble conteo: horas_netas_operador_dia
--     suma las sesiones pausadas, así que la sesión debe estar activa antes de
--     calcular las horas del día en cerrar_sesion_trabajo_operador.
--   * El motivo C31 (motivo_exceso) solo se permite en una pausa automática
--     pendiente de avance; una pausa manual conserva el flujo actual.
--
-- Aplicar SOLO local; el PO autoriza el remoto con su procedimiento.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. La pausa automática por jornada deja la corrida en PAUSADA.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pausar_sesiones_jornada_excedida(
  p_operador_id uuid DEFAULT NULL
)
RETURNS TABLE (
  sesion_id uuid,
  orden_id uuid,
  programacion_id uuid,
  horas_netas numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion record;
  v_jornada numeric;
  v_horas_brutas numeric;
  v_horas_netas numeric;
  v_horas_dia_previas numeric;
  v_restante numeric;
  v_dia date;
  v_bajo timestamptz;
  v_alto timestamptz;
  v_medio timestamptz;
  v_iteracion integer;
  v_fin_jornada timestamptz;
BEGIN
  FOR v_sesion IN
    SELECT sesion.id, sesion.orden_id, sesion.partida_id, sesion.operador_id,
           sesion.programacion_id, sesion.fecha_inicio, sesion.notas,
           sesion.corrida_id,
           programacion.recurso_id, programacion.fecha_programada, programacion.turno
    FROM public.sesiones_trabajo AS sesion
    JOIN public.programacion_areas AS programacion
      ON programacion.id = sesion.programacion_id
    WHERE sesion.estado_sesion = 'activa'
      AND sesion.fecha_fin_declarada IS NULL
      AND (p_operador_id IS NULL OR sesion.operador_id = p_operador_id)
    ORDER BY sesion.fecha_inicio
  LOOP
    v_jornada := privado.obtener_jornada_recurso_turno(
      v_sesion.recurso_id, v_sesion.fecha_programada, v_sesion.turno);

    -- C27: la jornada se consume por día, no por sesión. Las sesiones
    -- pausadas/finalizadas del mismo día ya gastaron su parte; la sesión en
    -- curso solo dispone de lo que resta.
    v_dia := (v_sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date;
    v_horas_dia_previas := coalesce(
      privado.horas_netas_operador_dia(v_sesion.operador_id, v_dia), 0);
    v_restante := v_jornada - v_horas_dia_previas;

    -- El día ya está agotado: este trabajo es tiempo extra y exige
    -- autorización en el cierre. Pausarlo al inicio impediría el trabajo
    -- autorizado, así que el barrido no interviene.
    CONTINUE WHEN v_restante <= 0;

    SELECT calculo.horas_brutas, calculo.horas_netas
    INTO v_horas_brutas, v_horas_netas
    FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, now()) AS calculo;

    CONTINUE WHEN coalesce(v_horas_netas, 0) < v_restante;

    -- Instante exacto en que esta sesión agota lo que resta de la jornada.
    v_bajo := v_sesion.fecha_inicio;
    v_alto := now();
    FOR v_iteracion IN 1..40 LOOP
      v_medio := v_bajo + (v_alto - v_bajo) / 2;
      SELECT calculo.horas_netas INTO v_horas_netas
      FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_medio) AS calculo;
      IF v_horas_netas >= v_restante THEN
        v_alto := v_medio;
      ELSE
        v_bajo := v_medio;
      END IF;
    END LOOP;
    v_fin_jornada := v_alto;

    SELECT calculo.horas_brutas, calculo.horas_netas
    INTO v_horas_brutas, v_horas_netas
    FROM privado.calcular_horas_sesion_trabajo(v_sesion.fecha_inicio, v_fin_jornada) AS calculo;

    -- Mismo orden de locks que el resto del motor de sesiones:
    -- partida -> orden -> programación -> corrida -> sesión.
    PERFORM 1 FROM public.partidas_orden_produccion AS partida
    WHERE partida.id = v_sesion.partida_id
    FOR UPDATE;
    PERFORM 1 FROM public.ordenes_produccion AS orden
    WHERE orden.id = v_sesion.orden_id
    FOR UPDATE;
    PERFORM 1 FROM public.programacion_areas AS programacion
    WHERE programacion.id = v_sesion.programacion_id
    FOR UPDATE;
    IF v_sesion.corrida_id IS NOT NULL THEN
      PERFORM 1 FROM public.corridas AS corrida
      WHERE corrida.id = v_sesion.corrida_id
      FOR UPDATE;
    END IF;
    PERFORM 1 FROM public.sesiones_trabajo AS sesion
    WHERE sesion.id = v_sesion.id AND sesion.estado_sesion = 'activa'
    FOR UPDATE;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    UPDATE public.sesiones_trabajo AS sesion
    SET fecha_fin = v_fin_jornada,
        horas_brutas = v_horas_brutas,
        horas_netas = v_horas_netas,
        piezas_producidas = 0,
        motivo_pausa = 'otro',
        motivo_pausa_codigo = 'FIN_JORNADA',
        motivo_pausa_nota = 'Pausa automática al cumplir la jornada del turno.',
        notas = nullif(concat_ws(' · ', nullif(btrim(sesion.notas), ''),
          'Pausa automática por jornada'), ''),
        pendiente_actualizacion_avance = true,
        estado_sesion = 'pausada'
    WHERE sesion.id = v_sesion.id
      AND sesion.estado_sesion = 'activa'
      AND sesion.fecha_fin_declarada IS NULL;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- La corrida acompaña el estado de sus sesiones: si ya no queda ninguna
    -- activa, el lote se muestra pausado (no «en proceso»). Con otro operador
    -- todavía activo en la corrida se conserva EN_PROCESO.
    IF v_sesion.corrida_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.sesiones_trabajo AS otra
         WHERE otra.corrida_id = v_sesion.corrida_id
           AND otra.id <> v_sesion.id
           AND otra.estado_sesion = 'activa'
       ) THEN
      UPDATE public.corridas AS corrida
      SET estado = 'PAUSADA'
      WHERE corrida.id = v_sesion.corrida_id
        AND corrida.estado = 'EN_PROCESO';
    END IF;

    -- C23: el total de la partida se deriva de las sesiones; no se acumula.
    PERFORM privado.recalcular_tiempo_real_partida(v_sesion.partida_id);

    UPDATE public.programacion_areas AS programacion
    SET estado_planeacion = 'bloqueada'
    WHERE programacion.id = v_sesion.programacion_id
      AND programacion.estado_planeacion = 'en_proceso'
      AND NOT EXISTS (
        SELECT 1 FROM public.sesiones_trabajo AS otra
        WHERE otra.programacion_id = v_sesion.programacion_id
          AND otra.id <> v_sesion.id
          AND otra.estado_sesion = 'activa'
      );

    INSERT INTO public.registros_tiempo_operador (partida_id, operador_id, accion, notas)
    VALUES (v_sesion.partida_id, v_sesion.operador_id, 'pausa',
      'Pausa automática al cumplir la jornada del turno');

    sesion_id := v_sesion.id;
    orden_id := v_sesion.orden_id;
    programacion_id := v_sesion.programacion_id;
    horas_netas := v_horas_netas;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid) IS
  'C15/C20/C23/C27: pausa las sesiones que agotan la jornada acumulada del día, deja la corrida pausada si no queda trabajo activo, deriva las horas de la partida y no bloquea operaciones ya completadas. Solo service_role.';

REVOKE ALL ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 2. El motivo C31 admite la pausa automática pendiente de avance.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_motivo_exceso_sesion(
  p_sesion_id uuid,
  p_operador_id uuid,
  p_motivo text,
  p_detalle text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_motivo text := upper(btrim(coalesce(p_motivo, '')));
  v_detalle text := btrim(coalesce(p_detalle, ''));
  v_ya_aplicado boolean := false;
BEGIN
  IF p_sesion_id IS NULL OR p_operador_id IS NULL
     OR v_motivo NOT IN ('OLVIDE_CERRAR', 'OTRO')
     OR char_length(v_detalle) < 3 OR char_length(v_detalle) > 270 THEN
    RAISE EXCEPTION 'motivo_exceso_invalido' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_sesion
  FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;

  -- La pausa automática por jornada queda pendiente de declarar avance y sí
  -- admite el motivo; una pausa manual no.
  IF NOT FOUND OR v_sesion.operador_id <> p_operador_id
     OR NOT (
       v_sesion.estado_sesion = 'activa'
       OR (
         v_sesion.estado_sesion = 'pausada'
         AND v_sesion.pendiente_actualizacion_avance
       )
     ) THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = 'check_violation';
  END IF;

  -- Doble pulsación: el mismo motivo y detalle no se vuelven a escribir.
  IF v_sesion.motivo_exceso = v_motivo
     AND v_sesion.motivo_exceso_detalle = v_detalle THEN
    v_ya_aplicado := true;
  ELSE
    UPDATE public.sesiones_trabajo AS sesion
    SET motivo_exceso = v_motivo,
        motivo_exceso_detalle = v_detalle,
        actualizado_en = now()
    WHERE sesion.id = p_sesion_id;
  END IF;

  RETURN jsonb_build_object(
    'sesion_id', p_sesion_id,
    'motivo_exceso', v_motivo,
    'motivo_exceso_detalle', v_detalle,
    'ya_aplicado', v_ya_aplicado
  );
END;
$$;

COMMENT ON FUNCTION public.registrar_motivo_exceso_sesion(uuid, uuid, text, text) IS
  'C31/A12: registra de forma idempotente el motivo del exceso; admite la pausa automática por jornada pendiente de avance. Solo service_role.';

REVOKE ALL ON FUNCTION public.registrar_motivo_exceso_sesion(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_motivo_exceso_sesion(uuid, uuid, text, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Cierre del lote: acepta la sesión pausada por jornada y la reactiva en la
--    misma transacción con el corte registrado.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cerrar_sesion_lote(
  p_sesion_id uuid,
  p_items jsonb,
  p_notas text,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_sesion public.sesiones_trabajo%ROWTYPE;
  v_corrida public.corridas%ROWTYPE;
  v_item jsonb;
  v_partida_id uuid;
  v_partida_principal uuid;
  v_piezas numeric;
  v_minutos numeric;
  v_meta_id uuid;
  v_meta_piezas numeric;
  v_hecho_meta numeric;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_total_minutos numeric := 0;
  v_total_items integer := 0;
  v_piezas_principal numeric := NULL;
  v_meta_principal uuid := NULL;
  v_requiere_primera boolean := false;
  v_calculo record;
  v_cierre record;
  v_recurso_sesion uuid;
  v_items jsonb := '[]'::jsonb;
  v_estado_extra text;
BEGIN
  IF p_sesion_id IS NULL OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'cierre_lote_invalido' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 2 OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'cierre_lote_invalido' USING ERRCODE = '22023';
  END IF;

  -- Lectura sin lock para descubrir la corrida; los locks se toman en el orden
  -- canónico del inicio antes de escribir. Se acepta la sesión activa o la
  -- pausa automática por jornada que quedó pendiente de declarar avance.
  SELECT * INTO v_sesion FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id;
  IF NOT FOUND OR (
    v_sesion.estado_sesion <> 'activa'
    AND NOT (
      v_sesion.estado_sesion = 'pausada'
      AND v_sesion.pendiente_actualizacion_avance
    )
  ) THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = '23514';
  END IF;
  IF v_sesion.operador_id <> p_actor_id
     AND NOT privado.actor_con_permiso(p_actor_id, 'gestionar_produccion') THEN
    RAISE EXCEPTION 'sin_permiso_cierre_lote' USING ERRCODE = '42501';
  END IF;
  IF v_sesion.corrida_id IS NULL THEN
    RAISE EXCEPTION 'corrida_invalida' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_corrida FROM public.corridas AS corrida WHERE corrida.id = v_sesion.corrida_id;
  IF NOT FOUND OR v_corrida.estado = 'CANCELADA' THEN
    RAISE EXCEPTION 'corrida_invalida' USING ERRCODE = '23514';
  END IF;

  -- Validación del payload antes de bloquear.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_partida_id := (v_item ->> 'partida_id')::uuid;
    IF v_partida_id IS NULL THEN
      RAISE EXCEPTION 'cierre_lote_invalido' USING ERRCODE = '22023';
    END IF;
    IF v_partida_id = ANY (v_ids) THEN
      RAISE EXCEPTION 'item_duplicado' USING ERRCODE = '23514';
    END IF;
    v_ids := array_append(v_ids, v_partida_id);
    IF NOT EXISTS (
      SELECT 1 FROM public.corrida_items AS item
      WHERE item.corrida_id = v_sesion.corrida_id AND item.partida_id = v_partida_id
    ) THEN
      RAISE EXCEPTION 'item_fuera_de_corrida' USING ERRCODE = '23514';
    END IF;
    v_piezas := (v_item ->> 'piezas')::numeric;
    v_minutos := nullif(v_item ->> 'minutos', '')::numeric;
    IF v_piezas IS NULL OR v_piezas < 0 OR v_piezas <> trunc(v_piezas) THEN
      RAISE EXCEPTION 'cierre_lote_invalido' USING ERRCODE = '23514';
    END IF;
    -- D3: en un lote de 2+ ítems el tiempo se reparte; cada ítem debe declararlo.
    IF v_minutos IS NULL OR v_minutos <= 0 OR v_minutos > 1440 THEN
      RAISE EXCEPTION 'minutos_item_requeridos' USING ERRCODE = '23514';
    END IF;
    v_total_minutos := v_total_minutos + v_minutos;
    v_total_items := v_total_items + 1;
  END LOOP;
  IF v_total_items <> (
    SELECT count(*) FROM public.corrida_items AS item
    WHERE item.corrida_id = v_sesion.corrida_id
  ) THEN
    RAISE EXCEPTION 'items_incompletos' USING ERRCODE = '23514';
  END IF;

  -- Lock 1: partidas por id.
  PERFORM 1 FROM public.partidas_orden_produccion AS partida
  WHERE partida.id = ANY (v_ids)
  ORDER BY partida.id
  FOR UPDATE;

  -- Lock 2: órdenes por id.
  PERFORM 1 FROM public.ordenes_produccion AS orden
  WHERE orden.id IN (
    SELECT partida.orden_id FROM public.partidas_orden_produccion AS partida
    WHERE partida.id = ANY (v_ids)
  )
  ORDER BY orden.id
  FOR UPDATE;

  -- Lock 3: operador.
  PERFORM 1 FROM public.usuarios AS operador
  WHERE operador.id = v_sesion.operador_id
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'operador_no_activo' USING ERRCODE = '23514';
  END IF;

  -- Lock 4: metas de proceso por id (las usan el avance extra y el cierre).
  PERFORM 1 FROM public.metas_proceso_partida AS meta
  WHERE meta.id IN (
    SELECT privado.meta_proceso_corrida_b4(v_sesion.corrida_id, item.partida_id)
    FROM public.corrida_items AS item
    WHERE item.corrida_id = v_sesion.corrida_id
  )
  ORDER BY meta.id
  FOR UPDATE;

  -- Lock 5: programaciones de los ítems por id.
  PERFORM 1 FROM public.programacion_areas AS programacion
  WHERE programacion.partida_id = ANY (v_ids)
  ORDER BY programacion.id
  FOR UPDATE;

  -- Lock 6: recursos por id.
  PERFORM 1 FROM public.recursos_planeacion AS recurso
  WHERE recurso.id IN (
    SELECT programacion.recurso_id FROM public.programacion_areas AS programacion
    WHERE programacion.partida_id = ANY (v_ids)
  )
  ORDER BY recurso.id
  FOR UPDATE;

  -- Lock 7: corrida.
  PERFORM 1 FROM public.corridas AS corrida
  WHERE corrida.id = v_sesion.corrida_id
  FOR UPDATE;

  -- Lock 8: sesiones de la corrida por id.
  PERFORM 1 FROM public.sesiones_trabajo AS sesion
  WHERE sesion.corrida_id = v_sesion.corrida_id
  ORDER BY sesion.id
  FOR UPDATE;

  -- Relectura con locks: la sesión debe seguir activa (o pendiente por jornada)
  -- y pertenecer a la corrida.
  SELECT * INTO v_sesion FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND OR v_sesion.corrida_id IS NULL
     OR (
       v_sesion.estado_sesion <> 'activa'
       AND NOT (
         v_sesion.estado_sesion = 'pausada'
         AND v_sesion.pendiente_actualizacion_avance
       )
     ) THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = '23514';
  END IF;

  -- Pausa automática por jornada: se reactiva en esta misma transacción con el
  -- corte registrado en fecha_fin_declarada. fecha_fin se limpia porque una
  -- sesión activa no puede tener fin (constraint de coherencia); el cierre
  -- principal usará el corte declarado y volverá a fijar fecha_fin.
  -- Así horas_netas_operador_dia no cuenta dos veces la sesión y
  -- cerrar_sesion_trabajo_operador calcula hasta el fin real de la jornada. Si
  -- algo falla, el UPDATE revierte con el resto del cierre.
  IF v_sesion.estado_sesion = 'pausada' THEN
    UPDATE public.sesiones_trabajo AS sesion
    SET fecha_fin_declarada = coalesce(sesion.fecha_fin_declarada, sesion.fecha_fin, now()),
        fecha_fin = NULL,
        pendiente_actualizacion_avance = false,
        estado_sesion = 'activa'
    WHERE sesion.id = p_sesion_id
    RETURNING * INTO v_sesion;
  END IF;

  SELECT programacion.recurso_id INTO v_recurso_sesion
  FROM public.programacion_areas AS programacion
  WHERE programacion.id = v_sesion.programacion_id;

  -- Primera pieza: la RPC revalida; el formulario la registra antes.
  SELECT proceso.requiere_primera_pieza INTO v_requiere_primera
  FROM public.corridas AS corrida
  JOIN public.catalogo_procesos AS proceso ON proceso.id = corrida.proceso_id
  WHERE corrida.id = v_sesion.corrida_id;
  IF coalesce(v_requiere_primera, false)
     AND NOT privado.primera_pieza_aprobada(v_sesion.corrida_id) THEN
    RAISE EXCEPTION 'primera_pieza_pendiente' USING ERRCODE = '23514';
  END IF;

  -- Minutos contra la sesión (no contra el acumulado del lote). Con la pausa
  -- por jornada, fecha_fin_declarada ya quedó fijada al corte.
  SELECT * INTO v_calculo
  FROM privado.calcular_horas_sesion_trabajo(
    v_sesion.fecha_inicio, coalesce(v_sesion.fecha_fin_declarada, now()));
  IF v_total_minutos > greatest(coalesce(v_calculo.horas_netas, 0) * 60, 1) THEN
    RAISE EXCEPTION 'minutos_exceden_sesion' USING ERRCODE = '23514';
  END IF;

  -- Resolver metas y validar que no haya una programación activa en otro equipo.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_partida_id := (v_item ->> 'partida_id')::uuid;
    v_meta_id := privado.meta_proceso_corrida_b4(v_sesion.corrida_id, v_partida_id);
    IF v_partida_id = v_sesion.partida_id THEN
      v_piezas_principal := (v_item ->> 'piezas')::numeric;
      v_meta_principal := v_meta_id;
    ELSIF EXISTS (
      SELECT 1 FROM public.programacion_areas AS programacion
      WHERE programacion.partida_id = v_partida_id
        AND programacion.meta_proceso_id = v_meta_id
        AND programacion.estado_planeacion NOT IN ('cancelada', 'completada')
        AND programacion.recurso_id IS DISTINCT FROM v_recurso_sesion
    ) THEN
      RAISE EXCEPTION 'item_en_otro_recurso' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF v_piezas_principal IS NULL THEN
    RAISE EXCEPTION 'item_principal_requerido' USING ERRCODE = '23514';
  END IF;

  -- Consumo de todos los ítems (incluido el principal) antes de cerrar.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    PERFORM privado.registrar_consumo_item_lote(
      v_sesion.corrida_id,
      (v_item ->> 'partida_id')::uuid,
      p_sesion_id,
      (v_item ->> 'piezas')::numeric,
      CASE WHEN v_item ? 'consumo' THEN v_item -> 'consumo' ELSE NULL END,
      p_actor_id);
  END LOOP;

  -- Tiempos declarados de esta sesión (piezas y minutos por ítem).
  INSERT INTO public.sesion_item_tiempos (sesion_id, partida_id, piezas, minutos)
  SELECT p_sesion_id, fila.partida_id, fila.piezas, fila.minutos
  FROM jsonb_to_recordset(p_items) AS fila(
    partida_id uuid, piezas numeric, minutos numeric)
  ON CONFLICT (sesion_id, partida_id) DO UPDATE
    SET piezas = EXCLUDED.piezas, minutos = EXCLUDED.minutos;

  -- Avance de los ítems extra antes del cierre principal.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_partida_id := (v_item ->> 'partida_id')::uuid;
    v_piezas := (v_item ->> 'piezas')::numeric;
    IF v_partida_id <> v_sesion.partida_id AND v_piezas > 0 THEN
      PERFORM privado.registrar_avance_corrida_b4(
        v_partida_id,
        v_sesion.operador_id,
        v_piezas,
        0,
        privado.meta_proceso_corrida_b4(v_sesion.corrida_id, v_partida_id));
    END IF;
  END LOOP;

  -- Cierre principal: conserva jornada, horas extra, autorizaciones y estados.
  SELECT * INTO v_cierre
  FROM public.cerrar_sesion_trabajo_operador(
    p_sesion_id,
    v_sesion.operador_id,
    v_piezas_principal,
    'finalizada',
    NULL,
    p_notas,
    v_meta_principal);

  -- Resolver la programación de cada ítem extra por su meta de corrida.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_partida_id := (v_item ->> 'partida_id')::uuid;
    IF v_partida_id = v_sesion.partida_id THEN
      CONTINUE;
    END IF;
    v_meta_id := privado.meta_proceso_corrida_b4(v_sesion.corrida_id, v_partida_id);
    SELECT meta.meta_piezas INTO v_meta_piezas
    FROM public.metas_proceso_partida AS meta
    WHERE meta.id = v_meta_id;
    SELECT coalesce(sum(avance.cantidad_producida), 0) INTO v_hecho_meta
    FROM public.registros_avance_partida AS avance
    WHERE avance.meta_proceso_id = v_meta_id;
    v_estado_extra := CASE
      WHEN v_hecho_meta >= v_meta_piezas THEN 'completada'
      ELSE 'programada'
    END;
    UPDATE public.programacion_areas AS programacion
    SET estado_planeacion = v_estado_extra
    WHERE programacion.partida_id = v_partida_id
      AND programacion.meta_proceso_id = v_meta_id
      AND programacion.estado_planeacion <> 'cancelada';
  END LOOP;

  SELECT jsonb_agg(jsonb_build_object(
    'partida_id', tiempo.partida_id,
    'piezas', tiempo.piezas,
    'minutos', tiempo.minutos
  ) ORDER BY tiempo.partida_id)
  INTO v_items
  FROM public.sesion_item_tiempos AS tiempo
  WHERE tiempo.sesion_id = p_sesion_id;

  RETURN jsonb_build_object(
    'cierre', to_jsonb(v_cierre),
    'items', coalesce(v_items, '[]'::jsonb));
END;
$function$;

COMMENT ON FUNCTION public.cerrar_sesion_lote(uuid, jsonb, text, uuid) IS
  'Cierre de lote: consumo y avance por ítem, primera pieza revalidada, cierre principal con la RPC vigente y programaciones extra resueltas. Acepta la pausa automática por jornada pendiente de avance y la reactiva con el corte registrado.';

REVOKE ALL ON FUNCTION public.cerrar_sesion_lote(uuid, jsonb, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_sesion_lote(uuid, jsonb, text, uuid)
  TO service_role;
