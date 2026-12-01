-- =============================================================================
-- Cierre de lote en un solo formulario, con trazabilidad por ítem.
--
-- Reglas:
--   * Un lote de Planeación comparte recurso, fecha y turno.
--   * El cierre captura, por ítem, piezas de la sesión activa, minutos,
--     primera pieza (se registra antes con registrar_inspeccion_b2) y consumo.
--   * El consumo de todos los ítems, incluido el principal, se asienta antes de
--     cerrar la sesión para satisfacer validar_consumo_cierre_b2.
--   * El principal se cierra con cerrar_sesion_trabajo_operador (conserva
--     jornada, horas extra, autorizaciones y estados); los extra usan
--     registrar_avance_corrida_b4 y luego resuelven su programación por meta.
--   * cerrar_sesion_integrada queda como camino legacy, sin cambios.
--
-- Aplicar SOLO local; el PO autoriza el remoto con su procedimiento.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. D1: un lote de Planeación = un recurso, una fecha y un turno.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_lote_y_programar_planeacion(
  p_orden_id uuid,
  p_proceso_id uuid,
  p_items jsonb,
  p_actor_id uuid,
  p_correlation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_partida_id uuid;
  v_meta_id uuid;
  v_cantidad numeric;
  v_fecha date;
  v_turno text;
  v_recurso_id uuid;
  v_horas numeric;
  v_jornada numeric;
  v_ocupadas numeric;
  v_total numeric := 0;
  v_codigo text;
  v_corrida_id uuid;
  v_programacion_ids uuid[] := ARRAY[]::uuid[];
  v_recurso_lote uuid := NULL;
  v_fecha_lote date := NULL;
  v_turno_lote text := NULL;
  v_proceso public.catalogo_procesos%ROWTYPE;
  v_orden public.ordenes_produccion%ROWTYPE;
  v_reescrito boolean := false;
BEGIN
  IF p_orden_id IS NULL OR p_proceso_id IS NULL OR p_actor_id IS NULL
     OR p_correlation_id IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 2 OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'lote_planeacion_invalido' USING ERRCODE = '22023';
  END IF;

  IF NOT privado.actor_con_permiso(p_actor_id, 'gestionar_planeacion') THEN
    RAISE EXCEPTION 'sin_permiso_planeacion' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_orden FROM public.ordenes_produccion AS orden
  WHERE orden.id = p_orden_id FOR UPDATE;
  IF NOT FOUND OR v_orden.estado IN ('completada', 'cancelada') THEN
    RAISE EXCEPTION 'orden_no_programable' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_proceso FROM public.catalogo_procesos AS proceso WHERE proceso.id = p_proceso_id;
  IF NOT FOUND OR NOT v_proceso.activo THEN
    RAISE EXCEPTION 'proceso_invalido' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.lotes_planeacion_correlation AS historial
    WHERE historial.correlation_id = p_correlation_id
  ) THEN
    SELECT corrida_id INTO v_corrida_id
    FROM public.lotes_planeacion_correlation
    WHERE correlation_id = p_correlation_id;
    SELECT codigo INTO v_codigo FROM public.corridas WHERE id = v_corrida_id;
    v_reescrito := true;
  END IF;

  IF NOT v_reescrito THEN
    FOR v_item IN SELECT entrada.value FROM jsonb_array_elements(p_items) AS entrada(value) LOOP
      v_partida_id := (v_item ->> 'partida_id')::uuid;
      v_meta_id := (v_item ->> 'meta_proceso_id')::uuid;
      v_cantidad := (v_item ->> 'cantidad')::numeric;
      v_fecha := (v_item ->> 'fecha')::date;
      v_turno := v_item ->> 'turno';
      v_recurso_id := (v_item ->> 'recurso_id')::uuid;
      v_horas := (v_item ->> 'horas')::numeric;

      IF v_partida_id IS NULL OR v_meta_id IS NULL OR v_fecha IS NULL
         OR v_turno NOT IN ('matutino', 'vespertino', 'nocturno')
         OR v_recurso_id IS NULL OR v_horas IS NULL OR v_horas <= 0 OR v_horas > 24
         OR v_cantidad IS NULL OR v_cantidad <= 0 THEN
        RAISE EXCEPTION 'lote_planeacion_invalido' USING ERRCODE = '22023';
      END IF;

      -- D1: el lote es un solo bloque físico; si cambia el equipo, la fecha o
      -- el turno, Planeación debe crear dos lotes.
      IF v_recurso_lote IS NULL THEN
        v_recurso_lote := v_recurso_id;
        v_fecha_lote := v_fecha;
        v_turno_lote := v_turno;
      ELSIF v_recurso_id IS DISTINCT FROM v_recurso_lote
            OR v_fecha IS DISTINCT FROM v_fecha_lote
            OR v_turno IS DISTINCT FROM v_turno_lote THEN
        RAISE EXCEPTION 'lote_recursos_distintos' USING ERRCODE = '23514';
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM public.metas_proceso_partida AS meta
        WHERE meta.id = v_meta_id AND meta.partida_id = v_partida_id AND meta.secuencia = 1
      ) THEN
        RAISE EXCEPTION 'meta_proceso_no_corresponde' USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.partidas_orden_produccion AS partida
        WHERE partida.id = v_partida_id AND partida.orden_id = p_orden_id
      ) THEN
        RAISE EXCEPTION 'orden_partida_inconsistente' USING ERRCODE = '22023';
      END IF;
      IF coalesce((
        SELECT sum(avance.cantidad_producida)
        FROM public.registros_avance_partida AS avance
        WHERE avance.meta_proceso_id = v_meta_id
      ), 0) + v_cantidad > (
        SELECT meta.meta_piezas FROM public.metas_proceso_partida AS meta WHERE meta.id = v_meta_id
      ) THEN
        RAISE EXCEPTION 'corrida_cantidad_invalida' USING ERRCODE = '23514';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.reclamos_proceso_operador AS reclamo
        WHERE reclamo.meta_proceso_id = v_meta_id AND reclamo.estado = 'activo'
      ) THEN
        RAISE EXCEPTION 'operacion_ya_reclamada' USING ERRCODE = '23514';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.corrida_items AS item
        JOIN public.corridas AS corrida ON corrida.id = item.corrida_id
        WHERE item.partida_id = v_partida_id
          AND corrida.estado IN ('PLANIFICADA', 'EN_PROCESO', 'PAUSADA')
      ) THEN
        RAISE EXCEPTION 'corrida_partida_ya_en_lote' USING ERRCODE = '23514';
      END IF;

      SELECT coalesce(sum(programacion.horas_estimadas), 0)
      INTO v_ocupadas
      FROM public.programacion_areas AS programacion
      WHERE programacion.recurso_id = v_recurso_id
        AND programacion.fecha_programada = v_fecha
        AND programacion.turno = v_turno
        AND programacion.estado_planeacion NOT IN ('cancelada', 'completada');
      v_jornada := privado.jornada_laboral_dia(v_fecha);
      IF v_ocupadas + v_horas > v_jornada THEN
        RAISE EXCEPTION 'recurso_capacidad_excedida' USING ERRCODE = '23514';
      END IF;
      -- Cada iteración suma la del lote que se está creando.
      INSERT INTO public.programacion_areas (
        orden_id, partida_id, recurso_id, secuencia, fecha_programada, turno,
        horas_estimadas, orden_prioridad, estado_planeacion, meta_proceso_id
      ) VALUES (
        p_orden_id, v_partida_id, v_recurso_id, 1, v_fecha, v_turno,
        v_horas, 1, 'programada', v_meta_id
      );
      v_total := v_total + v_cantidad;
    END LOOP;

    v_codigo := privado.corrida_siguiente_codigo(p_orden_id, v_proceso.prefijo_corrida);
    INSERT INTO public.corridas (
      orden_id, codigo, proceso_id, cantidad_planificada, creado_por
    ) VALUES (
      p_orden_id, v_codigo, p_proceso_id, v_total, p_actor_id
    ) RETURNING id INTO v_corrida_id;

    FOR v_item IN SELECT entrada.value FROM jsonb_array_elements(p_items) AS entrada(value) LOOP
      v_partida_id := (v_item ->> 'partida_id')::uuid;
      INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad)
      SELECT v_corrida_id, v_partida_id,
             coalesce(partida.codigo_item, partida.codigo_pieza),
             (v_item ->> 'cantidad')::numeric
      FROM public.partidas_orden_produccion AS partida
      WHERE partida.id = v_partida_id;
    END LOOP;

    INSERT INTO public.lotes_planeacion_correlation (correlation_id, corrida_id, actor_id)
    VALUES (p_correlation_id, v_corrida_id, p_actor_id);

    INSERT INTO public.logs (nombre_usuario, rol, accion, modulo, recurso_id, detalles)
    SELECT coalesce(usuario.nombre_completo, usuario.email), usuario.rol,
           'crear_lote_desde_planeacion', 'planeacion', v_corrida_id::text,
           jsonb_build_object('ordenId', p_orden_id, 'codigo', v_codigo,
                              'items', jsonb_array_length(p_items))
    FROM public.usuarios AS usuario WHERE usuario.id = p_actor_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_corrida_id,
    'orden_id', p_orden_id,
    'codigo', v_codigo,
    'proceso_id', p_proceso_id,
    'items', jsonb_array_length(p_items),
    'ya_aplicado', v_reescrito
  );
END;
$$;

REVOKE ALL ON FUNCTION public.crear_lote_y_programar_planeacion(uuid, uuid, jsonb, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crear_lote_y_programar_planeacion(uuid, uuid, jsonb, uuid, uuid)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Consumo de material propio de UN ítem del lote.
--    El material del cliente y los ítems sin catálogo no exigen consumo.
-- -----------------------------------------------------------------------------
-- La firma vigente agrega las piezas del ítem; retira la variante previa si
-- existiera para no dejar sobrecargas ambiguas.
DROP FUNCTION IF EXISTS privado.registrar_consumo_item_lote(uuid, uuid, uuid, jsonb, uuid);

CREATE OR REPLACE FUNCTION privado.registrar_consumo_item_lote(
  p_corrida_id uuid,
  p_partida_id uuid,
  p_sesion_id uuid,
  p_piezas numeric,
  p_consumo jsonb,
  p_actor_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_material_partida uuid;
  v_requiere boolean;
  v_material public.catalogo_materiales%ROWTYPE;
  v_usada numeric;
  v_scrap numeric;
  v_motivo text;
  v_total numeric;
  v_tipo_cambio numeric;
  v_costo_mxn numeric;
  v_consumo_id uuid;
BEGIN
  IF p_corrida_id IS NULL OR p_partida_id IS NULL OR p_sesion_id IS NULL
     OR p_actor_id IS NULL OR p_piezas IS NULL OR p_piezas < 0 THEN
    RAISE EXCEPTION 'consumo_item_invalido' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.corrida_items AS item
    WHERE item.corrida_id = p_corrida_id AND item.partida_id = p_partida_id
  ) THEN
    RAISE EXCEPTION 'item_fuera_de_corrida' USING ERRCODE = '23514';
  END IF;

  SELECT partida.catalogo_material_id INTO v_material_partida
  FROM public.partidas_orden_produccion AS partida
  WHERE partida.id = p_partida_id;

  v_requiere := privado.partida_requiere_consumo_material(p_partida_id);

  IF p_consumo IS NULL OR jsonb_typeof(p_consumo) = 'null' THEN
    IF v_requiere AND p_piezas > 0 THEN
      RAISE EXCEPTION 'consumo_material_requerido' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;

  IF NOT v_requiere THEN
    RAISE EXCEPTION 'item_no_requiere_consumo' USING ERRCODE = '23514';
  END IF;

  v_usada := coalesce((p_consumo ->> 'cantidad_usada')::numeric, 0);
  v_scrap := coalesce((p_consumo ->> 'cantidad_scrap')::numeric, 0);
  v_motivo := btrim(coalesce(p_consumo ->> 'motivo', ''));
  v_total := v_usada + v_scrap;

  IF v_usada < 0 OR v_scrap < 0 OR v_total <= 0 THEN
    RAISE EXCEPTION 'cantidad_consumo_invalida' USING ERRCODE = '23514';
  END IF;
  IF v_motivo = '' OR char_length(v_motivo) > 200 THEN
    RAISE EXCEPTION 'motivo_consumo_requerido' USING ERRCODE = '23514';
  END IF;
  IF (p_consumo ->> 'material_id') IS NOT NULL
     AND (p_consumo ->> 'material_id')::uuid IS DISTINCT FROM v_material_partida THEN
    RAISE EXCEPTION 'material_no_corresponde_item' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_material
  FROM public.catalogo_materiales AS material
  WHERE material.id = v_material_partida AND material.activo = true
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'material_inexistente_o_inactivo' USING ERRCODE = 'P0002';
  END IF;
  IF v_material.costo_vigente IS NULL OR v_material.fecha_vigencia_costo IS NULL THEN
    RAISE EXCEPTION 'costo_material_no_configurado' USING ERRCODE = '23514';
  END IF;

  IF v_material.moneda_costo = 'MXN' THEN
    v_tipo_cambio := 1;
  ELSE
    SELECT configuracion.tipo_cambio_usd INTO v_tipo_cambio
    FROM public.configuracion_sistema AS configuracion
    LIMIT 1;
    IF v_tipo_cambio IS NULL OR v_tipo_cambio <= 0 THEN
      RAISE EXCEPTION 'tipo_cambio_no_configurado' USING ERRCODE = '23514';
    END IF;
  END IF;
  v_costo_mxn := round(v_material.costo_vigente * v_tipo_cambio, 4);

  INSERT INTO public.registros_consumo_material (
    partida_id, material_id, catalogo_material_id, cantidad_usada, cantidad_scrap,
    unidad_base, costo_unitario_origen, moneda_costo, tipo_cambio,
    costo_unitario_momento, actor_id, origen, corrida_id, sesion_id, motivo
  ) VALUES (
    p_partida_id, NULL, v_material_partida, v_usada, v_scrap,
    v_material.unidad_base, v_material.costo_vigente, v_material.moneda_costo,
    v_tipo_cambio, v_costo_mxn, p_actor_id, 'NUEVO', p_corrida_id, p_sesion_id,
    v_motivo
  ) RETURNING registros_consumo_material.id INTO v_consumo_id;

  RETURN v_consumo_id;
END;
$function$;

COMMENT ON FUNCTION privado.registrar_consumo_item_lote(uuid, uuid, uuid, numeric, jsonb, uuid) IS
  'Cierre de lote: consumo valorizado del material propio de un ítem, con partida, sesión y corrida propias.';

REVOKE ALL ON FUNCTION privado.registrar_consumo_item_lote(uuid, uuid, uuid, numeric, jsonb, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Cierre del lote: una transacción, locks canónicos y detalle por ítem.
-- -----------------------------------------------------------------------------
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
  -- canónico del inicio antes de escribir.
  SELECT * INTO v_sesion FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id;
  IF NOT FOUND OR v_sesion.estado_sesion <> 'activa' THEN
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

  -- Relectura con locks: la sesión debe seguir activa y pertenecer a la corrida.
  SELECT * INTO v_sesion FROM public.sesiones_trabajo AS sesion
  WHERE sesion.id = p_sesion_id
  FOR UPDATE;
  IF NOT FOUND OR v_sesion.estado_sesion <> 'activa'
     OR v_sesion.corrida_id IS NULL THEN
    RAISE EXCEPTION 'sesion_no_activa' USING ERRCODE = '23514';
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

  -- Minutos contra la sesión activa (no contra el acumulado del lote).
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
  'Cierre de lote: consumo y avance por ítem, primera pieza revalidada, cierre principal con la RPC vigente y programaciones extra resueltas.';

REVOKE ALL ON FUNCTION public.cerrar_sesion_lote(uuid, jsonb, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_sesion_lote(uuid, jsonb, text, uuid)
  TO service_role;
