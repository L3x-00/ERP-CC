-- C21 / PLAN-1 / PLAN-3. Conservar firmas, ACL, bloqueos y validación de actor.
-- No cambia registros. Cada sustitución exige una coincidencia única en la
-- definición vigente. Si el esquema difiere, la transacción aborta completa.
DO $relevo$
DECLARE
  definicion text;
  anterior text;
  nuevo text;
BEGIN
  definicion := replace(pg_catalog.pg_get_functiondef('public.reasignar_partida_operador(uuid,uuid,uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$AND sesion.estado_sesion IN ('activa', 'pausada')
        AND NOT sesion.sesion_invalida
        AND NOT sesion.recurso_liberado$antes$;
  nuevo := $despues$AND NOT sesion.sesion_invalida AND NOT sesion.recurso_liberado
        AND (sesion.estado_sesion = 'activa' OR (
          sesion.estado_sesion = 'pausada' AND NOT EXISTS (
            SELECT 1 FROM public.sesiones_trabajo AS posterior
            WHERE posterior.programacion_id = sesion.programacion_id
              AND NOT posterior.sesion_invalida
              AND (posterior.creado_en, posterior.id) > (sesion.creado_en, sesion.id)
          )
        ))$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de reasignar_partida_operador';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.reasignar_partida_operador(uuid,uuid,uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$    v_turno := coalesce(v_turno, 'matutino');$antes$;
  nuevo := $despues$    v_turno := coalesce(v_turno, 'matutino');

    -- Al tomar del pool puede existir reserva sin responsable fijo. Bajo el
    -- bloqueo de partida, recuperar al titular antes de transferir la reserva.
    IF v_operador_anterior IS NULL THEN
      SELECT reclamo.operador_id INTO v_operador_anterior
      FROM public.reclamos_proceso_operador AS reclamo
      WHERE reclamo.partida_id = p_partida_id AND reclamo.estado = 'activo'
        AND (reclamo.meta_proceso_id IS NOT DISTINCT FROM v_meta_id
             OR reclamo.meta_proceso_id IS NULL)
      ORDER BY reclamo.meta_proceso_id NULLS LAST, reclamo.id
      LIMIT 1 FOR UPDATE;
    END IF;$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de la reserva de origen';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.cerrar_sesion_trabajo_operador(uuid,uuid,numeric,text,text,text,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$AND sesion.estado_sesion IN ('activa', 'pausada')$antes$;
  nuevo := $despues$AND NOT sesion.sesion_invalida AND NOT sesion.recurso_liberado
        AND (sesion.estado_sesion = 'activa' OR (
          sesion.estado_sesion = 'pausada' AND NOT EXISTS (
            SELECT 1 FROM public.sesiones_trabajo AS posterior
            WHERE posterior.programacion_id = sesion.programacion_id
              AND NOT posterior.sesion_invalida
              AND (posterior.creado_en, posterior.id) > (sesion.creado_en, sesion.id)
          )
        ))$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de cerrar_sesion_trabajo_operador';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.asignar_operador_a_partida_op(uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$AND sesion.estado_sesion = 'activa'
  FOR KEY SHARE;$antes$;
  nuevo := $despues$AND NOT sesion.sesion_invalida AND NOT sesion.recurso_liberado
        AND (sesion.estado_sesion = 'activa' OR (
          sesion.estado_sesion = 'pausada' AND NOT EXISTS (
            SELECT 1 FROM public.sesiones_trabajo AS posterior
            WHERE posterior.programacion_id = sesion.programacion_id
              AND NOT posterior.sesion_invalida
              AND (posterior.creado_en, posterior.id) > (sesion.creado_en, sesion.id)
          )
        ))
  FOR KEY SHARE OF sesion;$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de asignar_operador_a_partida_op';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.asignar_operador_a_partida_op(uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$-- PLAN-1: null significa$antes$;
  nuevo := $despues$-- Si hay una reserva, el traspaso corresponde a reasignar_partida_operador.
  IF EXISTS (SELECT 1 FROM public.reclamos_proceso_operador AS r
             WHERE r.partida_id = p_partida_id AND r.estado = 'activo'
               AND r.operador_id IS DISTINCT FROM p_operador_id) THEN
    RAISE EXCEPTION 'operacion_ya_reclamada' USING ERRCODE = '23514';
  END IF;

  -- PLAN-1: null significa$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de asignar_operador_a_partida_op';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.actualizar_avance_sesion_pausada(uuid,uuid,numeric,numeric,text,uuid,numeric,numeric,text)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$AND s.id <> v_sesion.id
      AND s.estado_sesion = 'pausada'
      AND NOT s.sesion_invalida;$antes$;
  nuevo := $despues$AND (s.creado_en, s.id) > (v_sesion.creado_en, v_sesion.id)
      AND s.estado_sesion = 'pausada'
      AND s.piezas_producidas = 0
      AND NOT s.sesion_invalida;$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de actualizar_avance_sesion_pausada';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.actualizar_avance_sesion_pausada(uuid,uuid,numeric,numeric,text,uuid,numeric,numeric,text)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$  -- Opción 1: registrar consumo aquí para poder finalizar.$antes$;
  nuevo := $despues$  IF v_completa AND v_sesion.motivo_pausa_codigo = 'PAUSA_ADMIN' THEN
    RAISE EXCEPTION 'pausa_administrativa_pendiente' USING ERRCODE = '23514';
  END IF;
  IF v_completa AND EXISTS (
    SELECT 1 FROM public.sesiones_trabajo AS activa
    WHERE activa.programacion_id = v_sesion.programacion_id
      AND activa.estado_sesion = 'activa' AND NOT activa.sesion_invalida
  ) THEN
    RAISE EXCEPTION 'avance_con_sesion_activa' USING ERRCODE = '23514';
  END IF;

  -- Opción 1: registrar consumo aquí para poder finalizar.$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de actualizar_avance_sesion_pausada';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.actualizar_avance_sesion_pausada(uuid,uuid,numeric,numeric,text,uuid,numeric,numeric,text)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$  ELSE
    UPDATE public.programacion_areas p SET estado_planeacion = 'bloqueada'$antes$;
  nuevo := $despues$  ELSIF NOT EXISTS (
    SELECT 1 FROM public.sesiones_trabajo AS activa
    WHERE activa.programacion_id = v_sesion.programacion_id
      AND activa.estado_sesion = 'activa' AND NOT activa.sesion_invalida
  ) THEN
    UPDATE public.programacion_areas p SET estado_planeacion = 'bloqueada'$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de actualizar_avance_sesion_pausada';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.activar_modo_preparacion(uuid,timestamptz)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$-- C21: misma regla al querer abrir una sesión nueva desde el pool.$antes$;
  nuevo := $despues$IF (SELECT ultima.estado_sesion = 'pausada' AND NOT ultima.recurso_liberado
              AND ultima.motivo_pausa_codigo = 'PAUSA_ADMIN'
      FROM public.sesiones_trabajo AS ultima
      WHERE ultima.programacion_id = p_programacion_id AND NOT ultima.sesion_invalida
      ORDER BY ultima.creado_en DESC, ultima.id DESC LIMIT 1) THEN
    RAISE EXCEPTION 'pausa_administrativa_pendiente' USING ERRCODE = '23514';
  END IF;

  -- C21: misma regla al querer abrir una sesión nueva desde el pool.$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de activar_modo_preparacion';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.iniciar_sesion_trabajo_operador(uuid,uuid,uuid,uuid,jsonb,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$IF v_programacion.estado_planeacion <> 'en_preparacion' THEN$antes$;
  nuevo := $despues$IF (SELECT ultima.estado_sesion = 'pausada' AND NOT ultima.recurso_liberado
              AND ultima.motivo_pausa_codigo = 'PAUSA_ADMIN'
      FROM public.sesiones_trabajo AS ultima
      WHERE ultima.programacion_id = p_programacion_id AND NOT ultima.sesion_invalida
      ORDER BY ultima.creado_en DESC, ultima.id DESC LIMIT 1) THEN
    RAISE EXCEPTION 'pausa_administrativa_pendiente' USING ERRCODE = '23514';
  END IF;

  IF v_programacion.estado_planeacion <> 'en_preparacion' THEN$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de iniciar_sesion_trabajo_operador';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);

  definicion := replace(pg_catalog.pg_get_functiondef('public.cerrar_pausa_sin_producir(uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  anterior := $antes$-- La pausa debe ser la última de la operación.$antes$;
  nuevo := $despues$IF v_sesion.motivo_pausa_codigo = 'PAUSA_ADMIN' THEN
    RAISE EXCEPTION 'pausa_administrativa_pendiente' USING ERRCODE = '23514';
  END IF;

  -- La pausa debe ser la última de la operación.$despues$;
  IF cardinality(string_to_array(definicion, anterior)) <> 2 THEN
    RAISE EXCEPTION 'Definición inesperada de cerrar_pausa_sin_producir';
  END IF;
  EXECUTE replace(definicion, anterior, nuevo);
END;
$relevo$;
