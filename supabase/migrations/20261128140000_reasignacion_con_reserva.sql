-- C31/A4 extendido: la reasignación crea la reserva del operador elegido.
-- La reserva se vincula a la programación existente y lleva la correlación de
-- la reasignación; un historial de correlaciones hace idempotente cualquier
-- replay, incluso después de reasignar varias veces la misma partida.

CREATE TABLE IF NOT EXISTS public.reasignaciones_correlation (
  correlation_id uuid PRIMARY KEY,
  partida_id uuid NOT NULL REFERENCES public.partidas_orden_produccion (id) ON DELETE CASCADE,
  operador_id uuid NOT NULL REFERENCES public.usuarios (id),
  aplicada_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reasignaciones_correlation ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.reclamos_proceso_operador
  ADD COLUMN IF NOT EXISTS reasignacion_correlation_id uuid;

CREATE INDEX IF NOT EXISTS idx_reclamos_reasignacion_correlation
  ON public.reclamos_proceso_operador (reasignacion_correlation_id)
  WHERE reasignacion_correlation_id IS NOT NULL;

COMMENT ON COLUMN public.reclamos_proceso_operador.reasignacion_correlation_id IS
  'Reserva creada por una reasignación administrativa; permite derivar la columna Bandeja sin borrar reasignada_en.';

DROP FUNCTION IF EXISTS public.reasignar_partida_operador(uuid, uuid, uuid, uuid);

CREATE OR REPLACE FUNCTION public.reasignar_partida_operador(
  p_partida_id uuid,
  p_operador_nuevo uuid,
  p_actor_id uuid,
  p_correlation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_partida public.partidas_orden_produccion%ROWTYPE;
  v_correlation public.reasignaciones_correlation%ROWTYPE;
  v_reclamo record;
  v_reclamo_nuevo record;
  v_operador_anterior uuid;
  v_operador_nombre text;
  v_actor_nombre text;
  v_actor_rol text;
  v_meta_id uuid;
  v_programacion_id uuid;
  v_fecha date;
  v_turno text;
  v_reasignada_en timestamptz;
  v_ya_aplicado boolean := false;
  v_correlation_encontrada boolean := false;
  v_reclamos_count integer := 0;
BEGIN
  IF p_partida_id IS NULL OR p_operador_nuevo IS NULL OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'reasignacion_invalida' USING ERRCODE = 'check_violation';
  END IF;

  IF NOT privado.actor_con_permiso(p_actor_id, 'gestionar_produccion') THEN
    RAISE EXCEPTION 'sin_permiso_reasignar' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(usuario.nombre_completo, usuario.email), usuario.rol
  INTO v_actor_nombre, v_actor_rol
  FROM public.usuarios AS usuario
  WHERE usuario.id = p_actor_id;

  IF p_correlation_id IS NOT NULL THEN
    SELECT * INTO v_correlation
    FROM public.reasignaciones_correlation AS historial
    WHERE historial.correlation_id = p_correlation_id;

    v_correlation_encontrada := FOUND;
    IF v_correlation_encontrada AND v_correlation.partida_id <> p_partida_id THEN
      RAISE EXCEPTION 'conflicto_idempotencia'
        USING ERRCODE = '22023', DETAIL = 'La petición pertenece a otra partida.';
    END IF;
  END IF;

  FOR v_reclamo IN
    SELECT reclamo.id
    FROM public.reclamos_proceso_operador AS reclamo
    WHERE reclamo.partida_id = p_partida_id
      AND reclamo.estado = 'activo'
    ORDER BY reclamo.id
    FOR UPDATE
  LOOP
    NULL;
  END LOOP;

  SELECT * INTO v_partida
  FROM public.partidas_orden_produccion AS partida
  WHERE partida.id = p_partida_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'partida_inexistente' USING ERRCODE = 'P0002';
  END IF;

  -- Replay: la correlación puede ser antigua (A→B→C). Se acepta solo si el
  -- estado actual sigue siendo exactamente el que esa petición produjo.
  IF v_correlation_encontrada THEN
    IF v_partida.operador_asignado_id IS DISTINCT FROM p_operador_nuevo THEN
      RAISE EXCEPTION 'operador_asignado_distinto' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.reclamos_proceso_operador AS reclamo
      WHERE reclamo.partida_id = p_partida_id
        AND reclamo.operador_id = p_operador_nuevo
        AND reclamo.estado = 'activo'
        AND reclamo.reasignacion_correlation_id = p_correlation_id
    ) THEN
      RAISE EXCEPTION 'reserva_reasignacion_perdida' USING ERRCODE = '23514';
    END IF;
    v_ya_aplicado := true;
    SELECT *
    INTO v_reclamo_nuevo
    FROM public.reclamos_proceso_operador AS reclamo
    WHERE reclamo.partida_id = p_partida_id
      AND reclamo.operador_id = p_operador_nuevo
      AND reclamo.estado = 'activo'
      AND reclamo.reasignacion_correlation_id = p_correlation_id
    LIMIT 1;
  ELSIF p_correlation_id IS NOT NULL
        AND v_partida.reasignada_correlation_id = p_correlation_id THEN
    v_ya_aplicado := true;
    SELECT *
    INTO v_reclamo_nuevo
    FROM public.reclamos_proceso_operador AS reclamo
    WHERE reclamo.partida_id = p_partida_id
      AND reclamo.operador_id = p_operador_nuevo
      AND reclamo.estado = 'activo'
    ORDER BY reclamo.creado_en DESC
    LIMIT 1;
  END IF;

  IF NOT v_ya_aplicado THEN
    SELECT coalesce(usuario.nombre_completo, usuario.email)
    INTO v_operador_nombre
    FROM public.usuarios AS usuario
    WHERE usuario.id = p_operador_nuevo;
    IF v_operador_nombre IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.usuarios AS usuario
      WHERE usuario.id = p_operador_nuevo AND usuario.rol = 'operador' AND usuario.activo = true
    ) THEN
      RAISE EXCEPTION 'operador_no_activo' USING ERRCODE = '23514';
    END IF;

    IF NOT privado.operador_habilitado_area(p_operador_nuevo, v_partida.area_trabajo_codigo) THEN
      RAISE EXCEPTION 'operador_area_no_asignada' USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.partida_id = p_partida_id
        AND sesion.estado_sesion IN ('activa', 'pausada')
        AND NOT sesion.sesion_invalida
        AND NOT sesion.recurso_liberado
    ) THEN
      RAISE EXCEPTION 'partida_con_sesion_activa' USING ERRCODE = '23514';
    END IF;

    v_operador_anterior := v_partida.operador_asignado_id;

    SELECT meta.id, programacion.id, programacion.fecha_programada, programacion.turno
    INTO v_meta_id, v_programacion_id, v_fecha, v_turno
    FROM public.metas_proceso_partida AS meta
    LEFT JOIN public.programacion_areas AS programacion
      ON programacion.meta_proceso_id = meta.id
     AND programacion.es_continuacion = false
    WHERE meta.partida_id = p_partida_id
      AND coalesce((
        SELECT sum(avance.cantidad_producida)
        FROM public.registros_avance_partida AS avance
        WHERE avance.meta_proceso_id = meta.id
      ), 0) < meta.meta_piezas
    ORDER BY meta.secuencia
    LIMIT 1;

    IF v_fecha IS NULL THEN
      SELECT greatest((now() AT TIME ZONE 'America/Tijuana')::date,
                      coalesce(orden.fecha_compromiso, (now() AT TIME ZONE 'America/Tijuana')::date))
      INTO v_fecha
      FROM public.ordenes_produccion AS orden
      WHERE orden.id = v_partida.orden_id;
    END IF;
    v_turno := coalesce(v_turno, 'matutino');

    IF EXISTS (
      SELECT 1 FROM public.reclamos_proceso_operador AS reclamo
      WHERE reclamo.partida_id = p_partida_id
        AND reclamo.meta_proceso_id IS NOT DISTINCT FROM v_meta_id
        AND reclamo.estado = 'activo'
        AND reclamo.operador_id NOT IN (v_operador_anterior, p_operador_nuevo)
    ) THEN
      RAISE EXCEPTION 'operacion_ya_reclamada'
        USING ERRCODE = '23514', DETAIL = 'Otro operador ya tomó esa operación; libera su reserva antes de reasignar.';
    END IF;

    UPDATE public.reclamos_proceso_operador AS reclamo
    SET estado = 'liberado', actualizado_en = now()
    WHERE reclamo.partida_id = p_partida_id
      AND (reclamo.meta_proceso_id IS NOT DISTINCT FROM v_meta_id
           OR reclamo.meta_proceso_id IS NULL)
      AND reclamo.operador_id = v_operador_anterior
      AND reclamo.estado = 'activo';
    GET DIAGNOSTICS v_reclamos_count = ROW_COUNT;

    v_reasignada_en := now();
    UPDATE public.partidas_orden_produccion AS partida
    SET operador_asignado_id = p_operador_nuevo,
        reasignada_por = p_actor_id,
        reasignada_en = v_reasignada_en,
        reasignada_correlation_id = p_correlation_id,
        actualizado_en = now()
    WHERE partida.id = p_partida_id;
    v_partida.operador_asignado_id := p_operador_nuevo;
    v_partida.reasignada_por := p_actor_id;
    v_partida.reasignada_en := v_reasignada_en;

    SELECT *
    INTO v_reclamo_nuevo
    FROM public.reclamar_proceso_operador(
      v_partida.orden_id, p_partida_id, v_meta_id, p_operador_nuevo, v_fecha, v_turno
    )
    LIMIT 1;

    UPDATE public.reclamos_proceso_operador AS reclamo
    SET programacion_id = coalesce(v_programacion_id, reclamo.programacion_id),
        reasignacion_correlation_id = p_correlation_id,
        actualizado_en = now()
    WHERE reclamo.id = v_reclamo_nuevo.id;

    IF p_correlation_id IS NOT NULL THEN
      INSERT INTO public.reasignaciones_correlation (correlation_id, partida_id, operador_id)
      VALUES (p_correlation_id, p_partida_id, p_operador_nuevo);
    END IF;

    INSERT INTO public.logs (
      nombre_usuario, rol, accion, modulo, recurso_id, detalles
    )
    SELECT
      coalesce(usuario.nombre_completo, usuario.email),
      usuario.rol,
      'reasignar_partida_operador',
      'produccion',
      p_partida_id::text,
      jsonb_build_object(
        'operadorNuevoId', p_operador_nuevo,
        'operadorNombre', v_operador_nombre,
        'operadorAnteriorId', v_operador_anterior,
        'metaProcesoId', v_meta_id,
        'reclamoId', v_reclamo_nuevo.id,
        'programacionId', v_programacion_id,
        'reclamosLiberados', v_reclamos_count
      )
    FROM public.usuarios AS usuario
    WHERE usuario.id = p_actor_id;

    INSERT INTO public.orden_eventos_cambio (
      orden_id, tipo, detalle, motivo, actor_id, correlation_id
    ) VALUES (
      v_partida.orden_id,
      'reasignacion_operador_partida',
      jsonb_build_object(
        'partida_id', p_partida_id,
        'operador_nuevo', p_operador_nuevo,
        'operador_nombre', v_operador_nombre,
        'reclamos_cerrados', v_reclamos_count,
        'reclamo_creado', v_reclamo_nuevo.id,
        'meta_proceso_id', v_meta_id
      ),
      'Reasignación administrativa de responsable de partida con reserva',
      p_actor_id,
      p_correlation_id
    );
  END IF;

  RETURN jsonb_build_object(
    'partida_id', p_partida_id,
    'orden_id', v_partida.orden_id,
    'operador_asignado_id', v_partida.operador_asignado_id,
    'operador_nombre', v_operador_nombre,
    'ya_aplicado', v_ya_aplicado,
    'reclamos_liberados', v_reclamos_count,
    'reclamo_id', v_reclamo_nuevo.id,
    'reasignada_por', v_partida.reasignada_por,
    'reasignada_por_nombre', v_actor_nombre,
    'reasignada_en', v_partida.reasignada_en
  );
END;
$$;

COMMENT ON FUNCTION public.reasignar_partida_operador(uuid, uuid, uuid, uuid) IS
  'C31/A4 extendido: reasigna responsable y crea la reserva del operador en la primera operación pendiente; idempotente por historial de correlación. Solo service_role.';

REVOKE ALL ON FUNCTION public.reasignar_partida_operador(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reasignar_partida_operador(uuid, uuid, uuid, uuid)
  TO service_role;
