-- Crea un lote desde Planeación y programa su primera operación en la misma
-- transacción. Permiso de Planeación, sin ampliar roles de Producción.

CREATE TABLE IF NOT EXISTS public.lotes_planeacion_correlation (
  correlation_id uuid PRIMARY KEY,
  corrida_id uuid NOT NULL REFERENCES public.corridas (id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.usuarios (id),
  creado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.lotes_planeacion_correlation ENABLE ROW LEVEL SECURITY;

DROP FUNCTION IF EXISTS public.crear_lote_y_programar_planeacion(uuid, uuid, jsonb, uuid, uuid);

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
