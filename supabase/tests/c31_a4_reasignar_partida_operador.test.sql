-- C31/A4: reasignación administrativa de la responsable de una partida.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(24);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000c31a4001', 'c31a4-admin@prueba.local'),
  ('00000000-0000-4000-8000-0000c31a4002', 'c31a4-op-viejo@prueba.local'),
  ('00000000-0000-4000-8000-0000c31a4003', 'c31a4-op-nuevo@prueba.local'),
  ('00000000-0000-4000-8000-0000c31a4004', 'c31a4-vendedor@prueba.local');
UPDATE public.usuarios SET rol = 'admin', activo = true, nombre_completo = 'Admin A4'
WHERE id = '00000000-0000-4000-8000-0000c31a4001';
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador Viejo'
WHERE id = '00000000-0000-4000-8000-0000c31a4002';
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador Nuevo'
WHERE id = '00000000-0000-4000-8000-0000c31a4003';
UPDATE public.usuarios SET rol = 'vendedor', activo = true, nombre_completo = 'Vendedor A4'
WHERE id = '00000000-0000-4000-8000-0000c31a4004';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-0000c31a4005', 'Cliente C31A4 SA', 'C31A4', 'activo');
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
-- Sin programación, `reasignar_partida_operador` usa esta fecha como respaldo.
-- Si cae en domingo la jornada es 0 h y el reclamo falla con
-- `proceso_excede_jornada`; se recorre al lunes para no depender del calendario.
VALUES ('00000000-0000-4000-8000-0000c31a4006', 'OP-993311', '00000000-0000-4000-8000-0000c31a4005', 'en_proceso',
  current_date + 10 + CASE WHEN extract(isodow FROM current_date + 10) = 7 THEN 1 ELSE 0 END);
INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, descripcion, cantidad_solicitada, unidad_medida,
  procesos, operador_asignado_id
) VALUES (
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4006',
  'C31A4-P1', 'Pieza a reasignar', 5, 'pieza', ARRAY['LASER_FIBRA'],
  '00000000-0000-4000-8000-0000c31a4002');
INSERT INTO public.reclamos_proceso_operador (
  id, orden_id, partida_id, operador_id, fecha, turno, horas_estimadas, estado
) VALUES (
  '00000000-0000-4000-8000-0000c31a4008', '00000000-0000-4000-8000-0000c31a4006',
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4002',
  date_trunc('week', current_date)::date + 7, 'matutino', 4, 'activo');

SELECT ok(has_function_privilege('service_role',
  'public.reasignar_partida_operador(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  'service_role puede reasignar');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.reasignar_partida_operador(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  'authenticated no puede invocar la RPC');

CREATE TEMP TABLE resultado_a4 AS
SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4003',
  '00000000-0000-4000-8000-0000c31a4001',
  '00000000-0000-4000-8000-0000c31a4c01'::uuid) AS json;

SELECT is((SELECT json->>'ya_aplicado' FROM resultado_a4), 'false',
  'La primera reasignación no se trata como replay');
SELECT is((SELECT json->>'operador_asignado_id' FROM resultado_a4),
  '00000000-0000-4000-8000-0000c31a4003', 'La partida queda asignada al operador nuevo');
SELECT is((SELECT operador_asignado_id FROM public.partidas_orden_produccion
  WHERE id = '00000000-0000-4000-8000-0000c31a4007'),
  '00000000-0000-4000-8000-0000c31a4003', 'La asignación persiste en la tabla');
SELECT is((SELECT estado FROM public.reclamos_proceso_operador
  WHERE id = '00000000-0000-4000-8000-0000c31a4008'), 'liberado',
  'El reclamo anterior se cierra');
SELECT is((SELECT json->>'operador_nombre' FROM resultado_a4), 'Operador Nuevo',
  'El resultado nombra al nuevo responsable');
SELECT ok(EXISTS(
  SELECT 1 FROM public.orden_eventos_cambio
  WHERE orden_id = '00000000-0000-4000-8000-0000c31a4006'
    AND tipo = 'reasignacion_operador_partida'),
  'La reasignación deja auditoría');

CREATE TEMP TABLE resultado_replay AS
SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4003',
  '00000000-0000-4000-8000-0000c31a4001',
  '00000000-0000-4000-8000-0000c31a4c01'::uuid) AS json;
SELECT is((SELECT json->>'ya_aplicado' FROM resultado_replay), 'true',
  'El replay con el mismo correlation es idempotente');
SELECT is((SELECT count(*)::int FROM public.orden_eventos_cambio
  WHERE orden_id = '00000000-0000-4000-8000-0000c31a4006'
    AND tipo = 'reasignacion_operador_partida'), 1,
  'El replay no duplica la auditoría');
SELECT is((SELECT count(*)::int FROM public.reclamos_proceso_operador
  WHERE partida_id = '00000000-0000-4000-8000-0000c31a4007'
    AND operador_id = '00000000-0000-4000-8000-0000c31a4003'
    AND estado = 'activo'), 1,
  'El operador nuevo queda con una sola reserva activa');
SELECT is((SELECT count(*)::int FROM public.reasignaciones_correlation
  WHERE correlation_id = '00000000-0000-4000-8000-0000c31a4c01'), 1,
  'La correlación queda en el historial');
SELECT is((SELECT count(*)::int FROM public.logs
  WHERE recurso_id = '00000000-0000-4000-8000-0000c31a4007'
    AND accion = 'reasignar_partida_operador'), 1,
  'La bitácora se escribe una sola vez');
SELECT ok((SELECT json->>'reclamo_id' FROM resultado_a4) IS NOT NULL,
  'El resultado devuelve el id de la reserva creada');

SELECT throws_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4003',
  '00000000-0000-4000-8000-0000c31a4004', '00000000-0000-4000-8000-0000c31a4c02'::uuid)$$,
  '42501', 'sin_permiso_reasignar', 'Un vendedor no puede reasignar');
SELECT throws_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4004',
  '00000000-0000-4000-8000-0000c31a4001', '00000000-0000-4000-8000-0000c31a4c03'::uuid)$$,
  '23514', 'operador_no_activo', 'El nuevo responsable debe ser operador activo');

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-0000c31a400b', 'C31A4-R1', 'Recurso A4', 'taller', true);
INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion,
  fecha_programada, turno, horas_estimadas, meta_proceso_id
) VALUES (
  '00000000-0000-4000-8000-0000c31a400a', '00000000-0000-4000-8000-0000c31a4006',
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a400b', 1, 'en_proceso',
  date_trunc('week', current_date)::date + 7, 'matutino', 4, NULL);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, fecha_inicio,
  estado_sesion, horas_netas, piezas_producidas
) VALUES (
  '00000000-0000-4000-8000-0000c31a4009', '00000000-0000-4000-8000-0000c31a4006',
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a400a',
  '00000000-0000-4000-8000-0000c31a4003',
  now(), 'activa', 0, 0);
SELECT throws_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4003',
  '00000000-0000-4000-8000-0000c31a4001', '00000000-0000-4000-8000-0000c31a4c04'::uuid)$$,
  '23514', 'partida_con_sesion_activa', 'No se reasigna una partida con sesión en curso');

SELECT throws_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4fff', '00000000-0000-4000-8000-0000c31a4003',
  '00000000-0000-4000-8000-0000c31a4001', '00000000-0000-4000-8000-0000c31a4c05'::uuid)$$,
  'P0002', 'partida_inexistente', 'La partida debe existir');

-- La sesión más reciente sigue siendo la barrera hasta que se cierre.
UPDATE public.sesiones_trabajo SET estado_sesion = 'pausada',
  fecha_inicio = now() - interval '2 hours', fecha_fin = now() - interval '1 hour',
  creado_en = now() - interval '2 hours', horas_netas = 1, piezas_producidas = 2
WHERE id = '00000000-0000-4000-8000-0000c31a4009';
SELECT throws_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4002',
  '00000000-0000-4000-8000-0000c31a4001', '00000000-0000-4000-8000-0000c31a4c06')$$,
  '23514', 'partida_con_sesion_activa', 'Una pausa vigente impide el relevo');
SELECT throws_ok($$SELECT * FROM public.asignar_operador_a_partida_op(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4002')$$,
  '23514', 'partida_con_sesion_activa', 'Planeación no separa una pausa de su responsable');
INSERT INTO public.sesiones_trabajo (
  orden_id, partida_id, programacion_id, operador_id, fecha_inicio, fecha_fin,
  estado_sesion, horas_netas, piezas_producidas
) SELECT orden_id, partida_id, programacion_id, operador_id, now() - interval '1 hour',
  now(), 'finalizada', 1, 1 FROM public.sesiones_trabajo
WHERE id = '00000000-0000-4000-8000-0000c31a4009';
SELECT throws_ok($$SELECT * FROM public.asignar_operador_a_partida_op(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4002')$$,
  '23514', 'operacion_ya_reclamada', 'Planeación respeta la reserva vigente tras cerrar');
UPDATE public.partidas_orden_produccion SET operador_asignado_id = NULL
WHERE id = '00000000-0000-4000-8000-0000c31a4007';
SELECT lives_ok($$SELECT public.reasignar_partida_operador(
  '00000000-0000-4000-8000-0000c31a4007', '00000000-0000-4000-8000-0000c31a4002',
  '00000000-0000-4000-8000-0000c31a4001', '00000000-0000-4000-8000-0000c31a4c07')$$,
  'Una pausa histórica no impide el relevo tras finalizar la siguiente sesión');
SELECT is((SELECT sum(horas_netas)::int::text || '/' || sum(piezas_producidas)::int
  FROM public.sesiones_trabajo WHERE partida_id = '00000000-0000-4000-8000-0000c31a4007'
    AND NOT sesion_invalida), '2' || '/3', 'Se mantienen horas y piezas de ambas sesiones');

SELECT is((SELECT count(*)::int FROM public.reclamos_proceso_operador
  WHERE partida_id = '00000000-0000-4000-8000-0000c31a4007' AND estado = 'activo'
    AND operador_id = '00000000-0000-4000-8000-0000c31a4003'), 0,
  'La reserva del operador anterior queda liberada aunque la partida fuera del pool');
SELECT * FROM finish();
ROLLBACK;
