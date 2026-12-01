-- Cierre de lote en un solo formulario, con trazabilidad por ítem.
-- Cubre: D1 (un lote = un recurso/fecha/turno), minutos obligatorios, consumo
-- por ítem, primera pieza, avance extra y resolución de su programación.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT plan(16);

-- La jornada es 0 h el domingo y 4 h el sábado: se ancla al último día hábil
-- para que el cierre no dependa del día en que corre CI.
CREATE TEMP TABLE ancla_prueba AS
SELECT
  (now() AT TIME ZONE 'America/Tijuana')::date
    - CASE extract(isodow FROM (now() AT TIME ZONE 'America/Tijuana'))::int
        WHEN 6 THEN 1
        WHEN 7 THEN 2
        ELSE 0
      END AS dia;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000e0101', 'cielote-operador@prueba.local'),
  ('00000000-0000-4000-8000-0000000e0102', 'cielote-admin@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador Cierre Lote'
WHERE id = '00000000-0000-4000-8000-0000000e0101';
UPDATE public.usuarios SET rol = 'admin', activo = true, nombre_completo = 'Admin Cierre Lote'
WHERE id = '00000000-0000-4000-8000-0000000e0102';

INSERT INTO public.materiales (
  id, codigo, nombre, categoria, unidad_compra, unidad_control, factor_conversion,
  costo_unitario_compra, costo_unitario_control, stock_actual_control, stock_minimo_control
) VALUES (
  '00000000-0000-4000-8000-0000000e0103', 'CIELLEG', 'Material Cierre Lote',
  'materia_prima', 'pieza', 'pieza', 1, 10, 10, 100, 1
);
INSERT INTO public.catalogo_materiales (id, codigo, nombre, unidad_base, material_legacy_id)
VALUES
  ('00000000-0000-4000-8000-0000000e0104', 'CIELMAT', 'Material Cierre Lote', 'pieza',
   '00000000-0000-4000-8000-0000000e0103'),
  ('00000000-0000-4000-8000-0000000e0118', 'CIELOTRO', 'Material ajeno', 'pieza', NULL);
SELECT public.confirmar_costo_material(
  '00000000-0000-4000-8000-0000000e0104', 10, 'MXN', current_date, 'MANUAL', NULL,
  '00000000-0000-4000-8000-0000000e0102',
  (SELECT actualizado_en FROM public.catalogo_materiales
   WHERE id = '00000000-0000-4000-8000-0000000e0104'), NULL);

INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-0000000e0105', 'CIELPROC', 'Corte Cierre Lote', 'CIEL', NULL, true, false
);

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-0000000e0106', 'Cliente Cierre Lote SA de CV',
  'Cliente Cierre Lote', 'activo');
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000e0107', 'OP-998701',
  '00000000-0000-4000-8000-0000000e0106', 'en_proceso', current_date + 7);
INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_item, codigo_pieza, cantidad_solicitada, unidad_medida,
  catalogo_material_id, operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000e0108', '00000000-0000-4000-8000-0000000e0107',
   'IT01', 'IT01', 10, 'pieza', '00000000-0000-4000-8000-0000000e0104',
   '00000000-0000-4000-8000-0000000e0101'),
  ('00000000-0000-4000-8000-0000000e0109', '00000000-0000-4000-8000-0000000e0107',
   'IT02', 'IT02', 2, 'pieza', '00000000-0000-4000-8000-0000000e0104',
   '00000000-0000-4000-8000-0000000e0101'),
  ('00000000-0000-4000-8000-0000000e0120', '00000000-0000-4000-8000-0000000e0107',
   'IT90', 'IT90', 5, 'pieza', '00000000-0000-4000-8000-0000000e0104',
   '00000000-0000-4000-8000-0000000e0101'),
  ('00000000-0000-4000-8000-0000000e0121', '00000000-0000-4000-8000-0000000e0107',
   'IT91', 'IT91', 5, 'pieza', '00000000-0000-4000-8000-0000000e0104',
   '00000000-0000-4000-8000-0000000e0101');

-- El trigger de la partida crea su meta de secuencia 1; se ajustan nombre y
-- piezas para la corrida de prueba.
UPDATE public.metas_proceso_partida
SET nombre = 'Corte Cierre Lote', meta_piezas = 10
WHERE partida_id = '00000000-0000-4000-8000-0000000e0108' AND secuencia = 1;
UPDATE public.metas_proceso_partida
SET nombre = 'Corte Cierre Lote', meta_piezas = 2
WHERE partida_id = '00000000-0000-4000-8000-0000000e0109' AND secuencia = 1;

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo) VALUES
  ('00000000-0000-4000-8000-0000000e0112', 'CIELR1', 'Recurso Cierre Lote 1', 'taller', true),
  ('00000000-0000-4000-8000-0000000e0113', 'CIELR2', 'Recurso Cierre Lote 2', 'taller', true);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, fecha_programada, turno,
  horas_estimadas, secuencia, estado_planeacion, meta_proceso_id
) VALUES
  ('00000000-0000-4000-8000-0000000e0114', '00000000-0000-4000-8000-0000000e0107',
   '00000000-0000-4000-8000-0000000e0108', '00000000-0000-4000-8000-0000000e0112',
   (SELECT dia FROM ancla_prueba), 'matutino', 1, 1, 'en_proceso',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000e0108' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000e0115', '00000000-0000-4000-8000-0000000e0107',
   '00000000-0000-4000-8000-0000000e0109', '00000000-0000-4000-8000-0000000e0112',
   (SELECT dia FROM ancla_prueba), 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000e0109' AND secuencia = 1));

INSERT INTO public.corridas (
  id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por
) VALUES (
  '00000000-0000-4000-8000-0000000e0116', '00000000-0000-4000-8000-0000000e0107',
  'CIEL01', '00000000-0000-4000-8000-0000000e0105', 'EN_PROCESO', 12,
  '00000000-0000-4000-8000-0000000e0101'
);
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000e0116', '00000000-0000-4000-8000-0000000e0108', 'IT01', 10),
  ('00000000-0000-4000-8000-0000000e0116', '00000000-0000-4000-8000-0000000e0109', 'IT02', 2);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000e0117', '00000000-0000-4000-8000-0000000e0107',
  '00000000-0000-4000-8000-0000000e0108', '00000000-0000-4000-8000-0000000e0114',
  '00000000-0000-4000-8000-0000000e0101', '00000000-0000-4000-8000-0000000e0116',
  now() - interval '2 hours'
);

-- 1. El cierre de lote exige al menos dos ítems.
SELECT throws_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":1,"minutos":5}]'::jsonb,
  NULL, '00000000-0000-4000-8000-0000000e0101')$$,
  '22023', 'cierre_lote_invalido',
  'Un lote necesita al menos dos ítems');

-- 2. D3: cada ítem declara sus minutos de la sesión.
SELECT throws_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":1,"minutos":5},
    {"partida_id":"00000000-0000-4000-8000-0000000e0109","piezas":1}]'::jsonb,
  NULL, '00000000-0000-4000-8000-0000000e0101')$$,
  '23514', 'minutos_item_requeridos',
  'Los minutos por ítem son obligatorios en un lote');

-- 3. Un ítem extra no puede estar programado en otro equipo.
UPDATE public.programacion_areas
SET recurso_id = '00000000-0000-4000-8000-0000000e0113'
WHERE id = '00000000-0000-4000-8000-0000000e0115';
SELECT throws_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":1,"minutos":5},
    {"partida_id":"00000000-0000-4000-8000-0000000e0109","piezas":1,"minutos":5}]'::jsonb,
  NULL, '00000000-0000-4000-8000-0000000e0101')$$,
  '23514', 'item_en_otro_recurso',
  'Un ítem del lote en otro recurso bloquea el cierre');
UPDATE public.programacion_areas
SET recurso_id = '00000000-0000-4000-8000-0000000e0112'
WHERE id = '00000000-0000-4000-8000-0000000e0115';

-- 4. El material propio exige consumo antes de cerrar.
SELECT throws_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":1,"minutos":5},
    {"partida_id":"00000000-0000-4000-8000-0000000e0109","piezas":1,"minutos":5}]'::jsonb,
  NULL, '00000000-0000-4000-8000-0000000e0101')$$,
  '23514', 'consumo_material_requerido',
  'El consumo del material propio es obligatorio');

-- 5. El consumo capturado debe corresponder al material del ítem.
SELECT throws_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":1,"minutos":5,
     "consumo":{"material_id":"00000000-0000-4000-8000-0000000e0118",
                "cantidad_usada":1,"cantidad_scrap":0,"motivo":"Corte del lote"}},
    {"partida_id":"00000000-0000-4000-8000-0000000e0109","piezas":1,"minutos":5,
     "consumo":{"cantidad_usada":1,"cantidad_scrap":0,"motivo":"Corte del lote"}}]'::jsonb,
  NULL, '00000000-0000-4000-8000-0000000e0101')$$,
  '23514', 'material_no_corresponde_item',
  'No se puede consumir un material ajeno al ítem');

-- 6. D1: un lote de Planeación no puede mezclar equipos.
SELECT throws_ok($$SELECT public.crear_lote_y_programar_planeacion(
  '00000000-0000-4000-8000-0000000e0107',
  '00000000-0000-4000-8000-0000000e0105',
  jsonb_build_array(
    jsonb_build_object(
      'partida_id', '00000000-0000-4000-8000-0000000e0120',
      'meta_proceso_id', (SELECT id FROM public.metas_proceso_partida
        WHERE partida_id = '00000000-0000-4000-8000-0000000e0120' AND secuencia = 1),
      'cantidad', 1, 'fecha', '2026-01-05', 'turno', 'matutino',
      'recurso_id', '00000000-0000-4000-8000-0000000e0112', 'horas', 1),
    jsonb_build_object(
      'partida_id', '00000000-0000-4000-8000-0000000e0121',
      'meta_proceso_id', (SELECT id FROM public.metas_proceso_partida
        WHERE partida_id = '00000000-0000-4000-8000-0000000e0121' AND secuencia = 1),
      'cantidad', 1, 'fecha', '2026-01-05', 'turno', 'matutino',
      'recurso_id', '00000000-0000-4000-8000-0000000e0113', 'horas', 1)),
  '00000000-0000-4000-8000-0000000e0102',
  '00000000-0000-4000-8000-0000000e0199')$$,
  '23514', 'lote_recursos_distintos',
  'Un lote no puede repartirse entre dos equipos');

-- 7. Cierre correcto: consumo por ítem, avance extra y tiempos.
SELECT lives_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000e0117',
  '[{"partida_id":"00000000-0000-4000-8000-0000000e0108","piezas":3,"minutos":5,
     "consumo":{"cantidad_usada":3,"cantidad_scrap":0,"motivo":"Corte del lote"}},
    {"partida_id":"00000000-0000-4000-8000-0000000e0109","piezas":2,"minutos":5,
     "consumo":{"cantidad_usada":2,"cantidad_scrap":1,"motivo":"Corte del lote"}}]'::jsonb,
  'Cierre del lote', '00000000-0000-4000-8000-0000000e0101')$$,
  'El cierre del lote procede');

-- 7. La sesión principal queda finalizada.
SELECT is((
  SELECT estado_sesion FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000e0117'
), 'finalizada', 'La sesión principal queda finalizada');

-- 8. El ítem principal registra sus piezas.
SELECT is((
  SELECT cantidad_producida FROM public.partidas_orden_produccion
  WHERE id = '00000000-0000-4000-8000-0000000e0108'
), 3::numeric, 'El ítem principal registra sus piezas');

-- 9. El ítem extra registra su avance en la misma transacción.
SELECT is((
  SELECT cantidad_producida FROM public.partidas_orden_produccion
  WHERE id = '00000000-0000-4000-8000-0000000e0109'
), 2::numeric, 'El ítem extra registra su avance');

-- 10. Se guardan los tiempos de ambos ítems.
SELECT is((
  SELECT count(*)::integer FROM public.sesion_item_tiempos
  WHERE sesion_id = '00000000-0000-4000-8000-0000000e0117'
), 2, 'Se guardan los tiempos de ambos ítems');

-- 11. La suma de minutos queda registrada por ítem.
SELECT is((
  SELECT sum(minutos) FROM public.sesion_item_tiempos
  WHERE sesion_id = '00000000-0000-4000-8000-0000000e0117'
), 10::numeric, 'Los minutos se reparten entre los ítems');

-- 12. Cada ítem deja su propio consumo, ligado a la corrida y a la sesión.
SELECT is((
  SELECT count(*)::integer FROM public.registros_consumo_material
  WHERE corrida_id = '00000000-0000-4000-8000-0000000e0116'
    AND sesion_id = '00000000-0000-4000-8000-0000000e0117'
), 2, 'Se registra el consumo de cada ítem');

-- 13. La programación del ítem extra se resuelve por su meta.
SELECT is((
  SELECT estado_planeacion FROM public.programacion_areas
  WHERE id = '00000000-0000-4000-8000-0000000e0115'
), 'completada', 'La programación extra se completa al cubrir su meta');

-- 14. Permisos del cierre de lote.
SELECT is(has_function_privilege('anon',
  'public.cerrar_sesion_lote(uuid, jsonb, text, uuid)', 'execute'), false,
  'anon no cierra lotes');
SELECT is(has_function_privilege('service_role',
  'public.cerrar_sesion_lote(uuid, jsonb, text, uuid)', 'execute'), true,
  'service_role cierra lotes');

SELECT * FROM finish();
ROLLBACK;
