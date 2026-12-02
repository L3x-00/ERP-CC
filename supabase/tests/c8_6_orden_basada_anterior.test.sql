-- C8.6 / O-03 B — nueva OP no legacy basada en una terminada, sin precio ni CxC.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(22);

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  ('00000000-0000-4000-8000-0000000c8611', 'c86-admin@prueba.local', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000c8612', 'c86-operador@prueba.local', '{}'::jsonb);
UPDATE public.usuarios SET rol = 'admin', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c8611';
UPDATE public.usuarios SET rol = 'operador', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c8612';

INSERT INTO public.clientes (id, nombre_comercial, razon_social, estado)
VALUES ('00000000-0000-4000-8000-0000000c8620', 'Cliente C8.6', 'Cliente C8.6 SA', 'activo');

-- Cadena mínima de propuesta: el material vive en el catálogo y el ítem aporta
-- el ruteo. La partida de origen apunta a ambos, como en producción.
INSERT INTO public.pipeline (id, folio_op, folio_cnc, folio_rfq, nombre_contacto, empresa, vendedor_id)
VALUES ('00000000-0000-4000-8000-0000000c8621', 'OP-C86', 'CNC-C86', 'RFQ-C86',
  'Contacto C8.6', 'Cliente C8.6', '00000000-0000-4000-8000-0000000c8611');

INSERT INTO public.catalogo_materiales (
  id, codigo, nombre, unidad_base, ancho_mm, largo_mm
) VALUES (
  '00000000-0000-4000-8000-0000000c8622', 'LAM-CR-14', 'Lámina calibre 14', 'pieza', 1220, 2440
);
INSERT INTO public.catalogo_espesores (id, material_id, etiqueta, espesor_mm)
VALUES ('00000000-0000-4000-8000-0000000c8623',
  '00000000-0000-4000-8000-0000000c8622', 'Calibre 14', 2.000);

INSERT INTO public.propuestas (id, rfq_id, cliente_id, folio_cnc, responsable_id, creado_por)
VALUES ('00000000-0000-4000-8000-0000000c8624', '00000000-0000-4000-8000-0000000c8621',
  '00000000-0000-4000-8000-0000000c8620', 'CNC-1126_86',
  '00000000-0000-4000-8000-0000000c8611', '00000000-0000-4000-8000-0000000c8611');
INSERT INTO public.propuesta_revisiones (
  id, propuesta_id, letra, folio_revision, creado_por
) VALUES ('00000000-0000-4000-8000-0000000c8625', '00000000-0000-4000-8000-0000000c8624',
  'A', 'CNC-1126_86-A', '00000000-0000-4000-8000-0000000c8611');
INSERT INTO public.propuesta_items (
  id, revision_id, codigo, descripcion, cantidad, material_id, espesor_id
) VALUES ('00000000-0000-4000-8000-0000000c8626', '00000000-0000-4000-8000-0000000c8625',
  'IT86', 'Pieza técnica C8.6', 5, '00000000-0000-4000-8000-0000000c8622',
  '00000000-0000-4000-8000-0000000c8623');

INSERT INTO public.ordenes_produccion (
  id, folio, cliente_id, estado, estado_sii, prioridad, fecha_compromiso,
  fecha_compromiso_comercial, referencia_externa, condicion_pago, horas_estimadas,
  monto_sin_iva, monto_iva
) VALUES (
  '00000000-0000-4000-8000-0000000c8630', 'OP-008630',
  '00000000-0000-4000-8000-0000000c8620', 'completada', 'PRODUCCION_COMPLETADA', 'alta',
  now() + interval '3 days', now() + interval '2 days', 'REF-C86', 'credito', 12,
  1250, 200
);
INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, codigo_item, descripcion, cantidad_solicitada,
  cantidad_producida, cantidad_scrap, unidad_medida, material_id,
  catalogo_material_id, propuesta_item_id,
  tiempo_estimado_minutos, tiempo_real_minutos, maquina_asignada, procesos,
  es_externo, proveedor_externo
) VALUES (
  '00000000-0000-4000-8000-0000000c8631', '00000000-0000-4000-8000-0000000c8630',
  'C86-PIEZA', 'IT86', 'Pieza técnica C8.6', 5, 5, 1, 'pza', NULL,
  '00000000-0000-4000-8000-0000000c8622', '00000000-0000-4000-8000-0000000c8626',
  90, 86, 'CNC-C86', ARRAY['Corte', 'Doblez'], true, 'Proveedor C8.6'
);

INSERT INTO public.ordenes_produccion (
  id, folio, cliente_id, estado, estado_sii, prioridad, fecha_compromiso, id_historico,
  monto_sin_iva, monto_iva, fecha_trabajo, condicion_pago
) VALUES
  ('00000000-0000-4000-8000-0000000c8640', 'OP-008640',
   '00000000-0000-4000-8000-0000000c8620', 'completada', 'PRODUCCION_COMPLETADA', 'normal',
   now() + interval '3 days', 'LEG-C86', 100, 16, current_date, 'credito'),
  ('00000000-0000-4000-8000-0000000c8650', 'OP-008650',
   '00000000-0000-4000-8000-0000000c8620', 'programada', 'PLANIFICADA', 'normal',
   now() + interval '3 days', NULL, NULL, NULL, NULL, NULL);

SELECT ok(NOT has_function_privilege('authenticated',
  'public.crear_orden_basada_en_anterior(uuid,uuid,timestamptz)', 'EXECUTE'),
  'Un JWT no ejecuta la nueva orden basada');
SELECT ok(NOT has_function_privilege('anon',
  'public.crear_orden_basada_en_anterior(uuid,uuid,timestamptz)', 'EXECUTE'),
  'Un visitante tampoco ejecuta la nueva orden basada');
SELECT ok(has_function_privilege('service_role',
  'public.crear_orden_basada_en_anterior(uuid,uuid,timestamptz)', 'EXECUTE'),
  'El servidor sí ejecuta la nueva orden basada');

SET LOCAL ROLE service_role;
SELECT throws_ok(format(
  'SELECT * FROM public.crear_orden_basada_en_anterior(%L,%L,%L)',
  '00000000-0000-4000-8000-0000000c8630',
  '00000000-0000-4000-8000-0000000c8612', now() + interval '12 days'),
  '42501', 'sin_permiso_crear_orden_basada', 'Un operador no crea una orden basada');
SELECT lives_ok(format(
  'SELECT * FROM public.crear_orden_basada_en_anterior(%L,%L,%L)',
  '00000000-0000-4000-8000-0000000c8630',
  '00000000-0000-4000-8000-0000000c8611', now() + interval '12 days'),
  'Un admin crea la nueva OP desde una orden terminada no legacy');

SELECT is((
  SELECT orden.orden_origen_id FROM public.ordenes_produccion AS orden
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), '00000000-0000-4000-8000-0000000c8630'::uuid, 'La nueva OP referencia a su origen');
SELECT ok((
  SELECT destino.folio <> origen.folio
  FROM public.ordenes_produccion AS destino
  JOIN public.ordenes_produccion AS origen ON origen.id = destino.orden_origen_id
  WHERE origen.id = '00000000-0000-4000-8000-0000000c8630'
), 'La nueva OP tiene folio nuevo');
SELECT is((
  SELECT orden.estado FROM public.ordenes_produccion AS orden
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'borrador', 'La nueva OP inicia en borrador');
SELECT ok((
  SELECT cotizacion_id IS NULL
    AND referencia_externa IS NULL
    AND condicion_pago IS NULL
    AND horas_estimadas IS NULL
    AND monto_sin_iva IS NULL
    AND monto_iva IS NULL
  FROM public.ordenes_produccion
  WHERE orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'La nueva OP no copia datos comerciales');
SELECT is((
  SELECT count(*)::integer FROM public.cuentas_por_cobrar AS cuenta
  JOIN public.ordenes_produccion AS orden ON orden.id = cuenta.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 0, 'La nueva OP no crea cuenta por cobrar');
SELECT ok((
  SELECT partida.codigo_pieza = 'C86-PIEZA'
    AND partida.descripcion = 'Pieza técnica C8.6'
    AND partida.cantidad_solicitada = 5
    AND partida.unidad_medida = 'pza'
    AND partida.tiempo_estimado_minutos = 90
    AND partida.maquina_asignada = 'CNC-C86'
    AND partida.procesos = ARRAY['Corte', 'Doblez']
    AND partida.es_externo = true
    AND partida.proveedor_externo = 'Proveedor C8.6'
  FROM public.partidas_orden_produccion AS partida
  JOIN public.ordenes_produccion AS orden ON orden.id = partida.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'La nueva OP copia solo la partida técnica');
SELECT ok((
  SELECT partida.cantidad_producida = 0
    AND partida.cantidad_scrap = 0
    AND partida.tiempo_real_minutos = 0
  FROM public.partidas_orden_produccion AS partida
  JOIN public.ordenes_produccion AS orden ON orden.id = partida.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'La nueva partida no copia ejecución');
SELECT is((
  SELECT count(*)::integer FROM public.programacion_areas AS programacion
  JOIN public.ordenes_produccion AS orden ON orden.id = programacion.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 0, 'La nueva OP no copia programación');
SELECT is((
  SELECT count(*)::integer FROM public.sesiones_trabajo AS sesion
  JOIN public.ordenes_produccion AS orden ON orden.id = sesion.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 0, 'La nueva OP no copia sesiones');
SELECT throws_ok(format(
  'SELECT * FROM public.crear_orden_basada_en_anterior(%L,%L,%L)',
  '00000000-0000-4000-8000-0000000c8640',
  '00000000-0000-4000-8000-0000000c8611', now() + interval '12 days'),
  '23514', 'orden_origen_legacy_no_admitida', 'Una orden legacy queda fuera del MVP');
SELECT throws_ok(format(
  'SELECT * FROM public.crear_orden_basada_en_anterior(%L,%L,%L)',
  '00000000-0000-4000-8000-0000000c8650',
  '00000000-0000-4000-8000-0000000c8611', now() + interval '12 days'),
  '23514', 'orden_origen_no_finalizada', 'Una orden activa no puede ser el origen');

SELECT is((
  SELECT partida.catalogo_material_id
  FROM public.partidas_orden_produccion AS partida
  JOIN public.ordenes_produccion AS orden ON orden.id = partida.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), '00000000-0000-4000-8000-0000000c8622'::uuid,
  'La copia conserva el material del catálogo');

SELECT ok((
  SELECT partida.propuesta_item_id = '00000000-0000-4000-8000-0000000c8626'::uuid
     AND partida.codigo_item = 'IT86'
  FROM public.partidas_orden_produccion AS partida
  JOIN public.ordenes_produccion AS orden ON orden.id = partida.orden_id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'La copia conserva el vínculo al ruteo de la propuesta y el código de ítem');

SELECT is((
  SELECT orden.fecha_compromiso_comercial
  FROM public.ordenes_produccion AS orden
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), ((now() + interval '12 days') AT TIME ZONE 'America/Tijuana')::date,
  'La copia fija el compromiso comercial con la fecha capturada');

SELECT ok((
  SELECT material.ancho_mm = 1220
     AND material.largo_mm = 2440
     AND espesor.espesor_mm = 2.000
  FROM public.partidas_orden_produccion AS partida
  JOIN public.ordenes_produccion AS orden ON orden.id = partida.orden_id
  JOIN public.catalogo_materiales AS material ON material.id = partida.catalogo_material_id
  JOIN public.catalogo_espesores AS espesor ON espesor.material_id = material.id
  WHERE orden.orden_origen_id = '00000000-0000-4000-8000-0000000c8630'
), 'La copia permite leer medidas y calibre del material');

-- Regresión: las llamadas anteriores (sin las claves nuevas del JSONB) siguen
-- creando la orden y dejan esos campos en NULL.
SELECT lives_ok(
  $sql$SELECT * FROM public.crear_orden_produccion(
    '00000000-0000-4000-8000-0000000c8620', NULL, now() + interval '5 days', 'normal',
    '[{"codigo_pieza":"C86-SIN-CAT","cantidad_solicitada":1,"unidad_medida":"pza"}]'::jsonb
  )$sql$,
  'Una llamada anterior sin claves nuevas sigue creando la orden');
SELECT ok((
  SELECT partida.catalogo_material_id IS NULL
     AND partida.propuesta_item_id IS NULL
     AND partida.codigo_item IS NULL
  FROM public.partidas_orden_produccion AS partida
  WHERE partida.codigo_pieza = 'C86-SIN-CAT'
), 'Las claves ausentes quedan nulas sin romper el alta anterior');

SELECT * FROM finish();
ROLLBACK;
