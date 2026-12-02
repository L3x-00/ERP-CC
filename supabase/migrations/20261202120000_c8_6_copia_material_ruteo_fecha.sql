-- =============================================================================
-- C8.6 / O-03 B — La copia conserva material, ruteo y fecha de compromiso
--
-- Observación del PO 2026-12-02: «Nueva basada en esta» creaba la OP sin
-- material, calibre ni medidas (copiaba solo `material_id` legacy), sin el
-- vínculo al ruteo de la propuesta y sin fecha comercial. Por eso la orden no
-- aparecía en Planeación y el operador no podía armar el lote.
--
-- Aditivo: la RPC base acepta tres claves nuevas del JSONB (`codigo_item`,
-- `catalogo_material_id`, `propuesta_item_id`). Las llamadas anteriores que no
-- las envían siguen produciendo NULL, así que no hay regresión para las altas
-- manuales, heredadas ni comerciales.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.crear_orden_produccion(
  p_cliente_id uuid,
  p_cotizacion_id uuid,
  p_fecha_compromiso timestamptz,
  p_prioridad text,
  p_partidas jsonb
)
RETURNS TABLE (id uuid, folio text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orden_id uuid;
  v_folio text;
BEGIN
  IF p_fecha_compromiso IS NULL THEN
    RAISE EXCEPTION 'fecha_compromiso_requerida' USING ERRCODE = 'check_violation';
  END IF;

  IF p_prioridad IS NULL OR p_prioridad NOT IN ('baja', 'normal', 'alta', 'urgente') THEN
    RAISE EXCEPTION 'prioridad_invalida' USING ERRCODE = 'check_violation';
  END IF;

  IF p_partidas IS NULL
     OR jsonb_typeof(p_partidas) <> 'array'
     OR jsonb_array_length(p_partidas) = 0 THEN
    RAISE EXCEPTION 'partidas_requeridas' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_partidas) AS elemento(partida)
    WHERE jsonb_typeof(elemento.partida) <> 'object'
  ) THEN
    RAISE EXCEPTION 'partida_invalida' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_partidas) AS partida(
      codigo_pieza text,
      cantidad_solicitada numeric,
      unidad_medida text,
      tiempo_estimado_minutos numeric,
      area_trabajo_codigo text,
      procesos text[],
      es_externo boolean,
      proveedor_externo text
    )
    WHERE nullif(btrim(partida.codigo_pieza), '') IS NULL
       OR partida.cantidad_solicitada IS NULL
       OR partida.cantidad_solicitada <= 0
       OR nullif(btrim(partida.unidad_medida), '') IS NULL
       OR coalesce(partida.tiempo_estimado_minutos, 0) < 0
       -- Área del catálogo (misma regla que la línea de cotización).
       OR char_length(btrim(coalesce(partida.area_trabajo_codigo, ''))) > 48
       OR (
            nullif(btrim(coalesce(partida.area_trabajo_codigo, '')), '') IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM public.areas_trabajo_config AS area
              WHERE area.codigo = btrim(partida.area_trabajo_codigo)
            )
          )
       OR char_length(btrim(coalesce(partida.proveedor_externo, ''))) > 120
       OR coalesce(array_length(partida.procesos, 1), 0) > 20
       OR EXISTS (
            SELECT 1
            FROM unnest(coalesce(partida.procesos, '{}'::text[])) AS proceso(valor)
            WHERE btrim(proceso.valor) = ''
               OR char_length(btrim(proceso.valor)) > 60
          )
  ) THEN
    RAISE EXCEPTION 'partida_invalida' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.ordenes_produccion (
    folio,
    cliente_id,
    cotizacion_id,
    estado,
    prioridad,
    fecha_compromiso
  )
  VALUES (
    public.generar_folio_orden('OP'),
    p_cliente_id,
    p_cotizacion_id,
    'borrador',
    p_prioridad,
    p_fecha_compromiso
  )
  RETURNING ordenes_produccion.id, ordenes_produccion.folio INTO v_orden_id, v_folio;

  INSERT INTO public.partidas_orden_produccion (
    orden_id,
    codigo_pieza,
    codigo_item,
    descripcion,
    cantidad_solicitada,
    unidad_medida,
    material_id,
    catalogo_material_id,
    propuesta_item_id,
    tiempo_estimado_minutos,
    maquina_asignada,
    area_trabajo_codigo,
    procesos,
    es_externo,
    proveedor_externo
  )
  SELECT
    v_orden_id,
    partida.codigo_pieza,
    partida.codigo_item,
    partida.descripcion,
    partida.cantidad_solicitada,
    partida.unidad_medida,
    partida.material_id,
    partida.catalogo_material_id,
    partida.propuesta_item_id,
    coalesce(partida.tiempo_estimado_minutos, 0),
    partida.maquina_asignada,
    nullif(btrim(coalesce(partida.area_trabajo_codigo, '')), ''),
    coalesce(partida.procesos, '{}'::text[]),
    coalesce(partida.es_externo, false),
    CASE
      WHEN coalesce(partida.es_externo, false)
        THEN nullif(btrim(coalesce(partida.proveedor_externo, '')), '')
      ELSE NULL
    END
  FROM jsonb_to_recordset(p_partidas) AS partida(
    codigo_pieza text,
    codigo_item text,
    descripcion text,
    cantidad_solicitada numeric,
    unidad_medida text,
    material_id uuid,
    catalogo_material_id uuid,
    propuesta_item_id uuid,
    tiempo_estimado_minutos numeric,
    maquina_asignada text,
    area_trabajo_codigo text,
    procesos text[],
    es_externo boolean,
    proveedor_externo text
  );

  RETURN QUERY SELECT v_orden_id, v_folio;
END;
$$;

COMMENT ON FUNCTION public.crear_orden_produccion(uuid, uuid, timestamptz, text, jsonb) IS
  'Crea cabecera y partidas de una orden en una única transacción, heredando área/procesos/externo de la línea. Solo service_role.';

REVOKE EXECUTE ON FUNCTION public.crear_orden_produccion(uuid, uuid, timestamptz, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crear_orden_produccion(uuid, uuid, timestamptz, text, jsonb)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 2. La copia arrastra la especificación técnica completa y fija la fecha
--    comercial que captura el usuario (Planeación lee esa fecha).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_orden_basada_en_anterior(
  p_orden_origen_id uuid,
  p_actor_id uuid,
  p_fecha_compromiso timestamptz
)
RETURNS TABLE (id uuid, folio text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_origen public.ordenes_produccion%ROWTYPE;
  v_partidas jsonb;
  v_orden_id uuid;
  v_folio text;
BEGIN
  IF p_orden_origen_id IS NULL OR p_actor_id IS NULL OR p_fecha_compromiso IS NULL THEN
    RAISE EXCEPTION 'orden_basada_invalida' USING ERRCODE = 'check_violation';
  END IF;

  -- Mantiene el orden de bloqueo de la repetición histórica: actor, luego OP.
  PERFORM 1
  FROM public.usuarios AS actor
  JOIN public.permisos_rol AS permiso ON permiso.rol = actor.rol
  WHERE actor.id = p_actor_id
    AND actor.activo
    AND permiso.permiso = 'aprobar_ordenes'
  FOR KEY SHARE OF actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sin_permiso_crear_orden_basada' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_origen
  FROM public.ordenes_produccion AS orden
  WHERE orden.id = p_orden_origen_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'orden_inexistente' USING ERRCODE = 'no_data_found';
  END IF;

  -- O-03 B: el MVP parte solo de órdenes actuales finalizadas. El alta legacy y
  -- la repetición comercial conservan su contrato independiente.
  IF v_origen.id_historico IS NOT NULL THEN
    RAISE EXCEPTION 'orden_origen_legacy_no_admitida' USING ERRCODE = 'check_violation';
  END IF;
  IF v_origen.estado_sii NOT IN ('PRODUCCION_COMPLETADA', 'CERRADA') THEN
    RAISE EXCEPTION 'orden_origen_no_finalizada' USING ERRCODE = 'check_violation';
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'codigo_pieza', partida.codigo_pieza,
      'codigo_item', partida.codigo_item,
      'descripcion', partida.descripcion,
      'cantidad_solicitada', partida.cantidad_solicitada,
      'unidad_medida', partida.unidad_medida,
      'material_id', partida.material_id,
      'catalogo_material_id', partida.catalogo_material_id,
      'propuesta_item_id', partida.propuesta_item_id,
      'tiempo_estimado_minutos', partida.tiempo_estimado_minutos,
      'maquina_asignada', partida.maquina_asignada,
      'area_trabajo_codigo', partida.area_trabajo_codigo,
      'procesos', partida.procesos,
      'es_externo', partida.es_externo,
      'proveedor_externo', partida.proveedor_externo
    )
    ORDER BY partida.creado_en, partida.id
  )
  INTO v_partidas
  FROM public.partidas_orden_produccion AS partida
  WHERE partida.orden_id = p_orden_origen_id;

  IF v_partidas IS NULL OR jsonb_array_length(v_partidas) = 0 THEN
    RAISE EXCEPTION 'orden_sin_partidas' USING ERRCODE = 'check_violation';
  END IF;

  -- La RPC base genera folio y partidas en una única transacción. Se entrega
  -- cotización nula; solo se fija la fecha de compromiso capturada para que
  -- Planeación la use. No se copian precios, importes ni cuentas por cobrar.
  SELECT creada.id, creada.folio
  INTO v_orden_id, v_folio
  FROM public.crear_orden_produccion(
    v_origen.cliente_id,
    NULL,
    p_fecha_compromiso,
    v_origen.prioridad,
    v_partidas
  ) AS creada;

  UPDATE public.ordenes_produccion AS orden
  SET orden_origen_id = p_orden_origen_id,
      fecha_compromiso_comercial =
        (p_fecha_compromiso AT TIME ZONE 'America/Tijuana')::date
  WHERE orden.id = v_orden_id;

  RETURN QUERY SELECT v_orden_id, v_folio;
END;
$$;

COMMENT ON FUNCTION public.crear_orden_basada_en_anterior(uuid, uuid, timestamptz) IS
  'C8.6/O-03 B: crea una OP nueva desde una OP actual terminada; copia la especificación técnica (material, calibre, medidas y ruteo) y la fecha capturada, sin precios ni CxC. Solo service_role.';

REVOKE ALL ON FUNCTION public.crear_orden_basada_en_anterior(uuid, uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crear_orden_basada_en_anterior(uuid, uuid, timestamptz)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Reparación acotada de copias creadas antes de esta migración.
--    Solo rellena campos técnicos nulos desde la partida de origen cuando la
--    coincidencia por código de pieza es única; nunca sobrescribe lo capturado.
-- -----------------------------------------------------------------------------
WITH origen AS (
  SELECT
    copia.id AS copia_id,
    partida_origen.codigo_pieza,
    partida_origen.propuesta_item_id,
    partida_origen.codigo_item,
    count(*) OVER (
      PARTITION BY copia.id, partida_origen.codigo_pieza
    ) AS coincidencias
  FROM public.ordenes_produccion AS copia
  JOIN public.partidas_orden_produccion AS partida_origen
    ON partida_origen.orden_id = copia.orden_origen_id
  WHERE copia.orden_origen_id IS NOT NULL
)
UPDATE public.partidas_orden_produccion AS destino
SET propuesta_item_id = coalesce(destino.propuesta_item_id, origen.propuesta_item_id),
    codigo_item = coalesce(destino.codigo_item, origen.codigo_item)
FROM origen
WHERE destino.orden_id = origen.copia_id
  AND destino.codigo_pieza = origen.codigo_pieza
  AND origen.coincidencias = 1
  AND (destino.propuesta_item_id IS NULL OR destino.codigo_item IS NULL);

WITH origen AS (
  SELECT
    copia.id AS copia_id,
    partida_origen.codigo_pieza,
    partida_origen.catalogo_material_id,
    count(*) OVER (
      PARTITION BY copia.id, partida_origen.codigo_pieza
    ) AS coincidencias
  FROM public.ordenes_produccion AS copia
  JOIN public.partidas_orden_produccion AS partida_origen
    ON partida_origen.orden_id = copia.orden_origen_id
  WHERE copia.orden_origen_id IS NOT NULL
    AND partida_origen.catalogo_material_id IS NOT NULL
)
UPDATE public.partidas_orden_produccion AS destino
SET catalogo_material_id = origen.catalogo_material_id
FROM origen
WHERE destino.orden_id = origen.copia_id
  AND destino.codigo_pieza = origen.codigo_pieza
  AND origen.coincidencias = 1
  AND destino.catalogo_material_id IS NULL;

-- La fecha comercial que Planeación usa para ubicar la orden en el calendario.
-- Solo para copias que aún no la tienen; la fecha operativa se fijó al crear.
UPDATE public.ordenes_produccion AS orden
SET fecha_compromiso_comercial = (
  coalesce(orden.fecha_operativa, orden.fecha_compromiso)
    AT TIME ZONE 'America/Tijuana'
)::date
WHERE orden.orden_origen_id IS NOT NULL
  AND orden.fecha_compromiso_comercial IS NULL
  AND coalesce(orden.fecha_operativa, orden.fecha_compromiso) IS NOT NULL;
