-- =============================================================================
-- Desglose explícito de la jornada y soporte para operadores en otra zona.
--
-- El cálculo de la jornada acumulada (C27) no cambia: sigue siendo el total de
-- horas netas del DÍA en Tijuana. Lo que faltaba era comunicar de dónde salen
-- esas horas. La pausa automática ahora devuelve la jornada del recurso y las
-- horas ya cerradas en otros lotes del mismo día, y el tablero puede leer el
-- mismo desglose para la cabecera del cierre.
--
-- `resumen_jornada_lotes` es de solo lectura y opcional: si el tablero no la
-- puede consultar, el cierre sigue funcionando sin el texto del desglose.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. La pausa devuelve también jornada_horas y horas_previas_dia.
--    El tipo de retorno cambia, por eso se recrea la función completa.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.pausar_sesiones_jornada_excedida(uuid);

CREATE OR REPLACE FUNCTION public.pausar_sesiones_jornada_excedida(
  p_operador_id uuid DEFAULT NULL
)
RETURNS TABLE (
  sesion_id uuid,
  orden_id uuid,
  programacion_id uuid,
  horas_netas numeric,
  jornada_horas numeric,
  horas_previas_dia numeric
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

    -- El día ya estaba agotado al iniciar: es tiempo extra y su autorización
    -- se resuelve en el cierre. No se pausa en el instante de inicio para no
    -- impedir el trabajo autorizado, pero una sola sesión no puede acumular
    -- más de una jornada completa.
    IF v_restante <= 0 THEN
      CONTINUE WHEN v_jornada <= 0;
      v_restante := v_jornada;
    END IF;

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
    -- activa, el lote se muestra pausado (no «en proceso»).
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
    jornada_horas := v_jornada;
    horas_previas_dia := v_horas_dia_previas;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid) IS
  'C15/C20/C23/C27: pausa las sesiones que agotan la jornada acumulada del día o, en una sesión de tiempo extra, al cumplir una jornada completa; devuelve el desglose (jornada y horas previas del día) para explicar la pausa. Solo service_role.';

REVOKE ALL ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pausar_sesiones_jornada_excedida(uuid)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Lectura opcional del desglose para la cabecera del cierre.
--    Devuelve, por corrida, la jornada del recurso y las horas netas que el
--    operador ya cerró en OTROS lotes del mismo día. La sesión actual se
--    excluye: su tiempo lo calcula el diálogo en vivo.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resumen_jornada_lotes(
  p_corrida_ids uuid[]
)
RETURNS TABLE (
  corrida_id uuid,
  jornada_horas numeric,
  horas_previas_dia numeric,
  horas_lote_dia numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- El service_role (sin JWT) ya está autorizado. Para usuarios con sesión se
  -- exige permiso de producción o ser el dueño de una de las sesiones.
  IF auth.uid() IS NOT NULL
     AND NOT (
       privado.es_admin()
       OR privado.usuario_tiene_permiso('produccion_operar')
       OR privado.usuario_tiene_permiso('gestionar_produccion')
       OR EXISTS (
         SELECT 1
         FROM public.sesiones_trabajo AS sesion
         WHERE sesion.corrida_id = ANY(p_corrida_ids)
           AND sesion.operador_id = auth.uid()
       )
     ) THEN
    RAISE EXCEPTION 'no_autorizado' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  WITH sesiones AS (
    SELECT DISTINCT ON (sesion.corrida_id)
      sesion.corrida_id,
      sesion.operador_id,
      sesion.estado_sesion,
      sesion.horas_netas,
      (sesion.fecha_inicio AT TIME ZONE 'America/Tijuana')::date AS dia,
      programacion.recurso_id,
      programacion.fecha_programada,
      programacion.turno
    FROM public.sesiones_trabajo AS sesion
    JOIN public.programacion_areas AS programacion
      ON programacion.id = sesion.programacion_id
    WHERE sesion.corrida_id = ANY(p_corrida_ids)
    ORDER BY sesion.corrida_id,
      (sesion.estado_sesion = 'activa') DESC,
      sesion.fecha_inicio DESC
  ),
  lote AS (
    SELECT
      sesiones.corrida_id,
      coalesce(sum(otra.horas_netas), 0) AS horas_lote_dia
    FROM sesiones
    JOIN public.sesiones_trabajo AS otra
      ON otra.corrida_id = sesiones.corrida_id
     AND otra.operador_id = sesiones.operador_id
     AND (otra.fecha_inicio AT TIME ZONE 'America/Tijuana')::date = sesiones.dia
     AND otra.estado_sesion IN ('pausada', 'finalizada')
    GROUP BY sesiones.corrida_id
  )
  SELECT
    sesiones.corrida_id,
    privado.obtener_jornada_recurso_turno(
      sesiones.recurso_id, sesiones.fecha_programada, sesiones.turno
    ) AS jornada_horas,
    greatest(
      0,
      coalesce(privado.horas_netas_operador_dia(sesiones.operador_id, sesiones.dia), 0)
        - coalesce(lote.horas_lote_dia, 0)
    ) AS horas_previas_dia,
    coalesce(lote.horas_lote_dia, 0) AS horas_lote_dia
  FROM sesiones
  LEFT JOIN lote ON lote.corrida_id = sesiones.corrida_id;
END;
$$;

COMMENT ON FUNCTION public.resumen_jornada_lotes(uuid[]) IS
  'Desglose de solo lectura para el cierre: jornada del recurso, horas del lote y horas netas que el operador ya cerró en otros lotes del mismo día.';

REVOKE ALL ON FUNCTION public.resumen_jornada_lotes(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumen_jornada_lotes(uuid[])
  TO authenticated, service_role;
