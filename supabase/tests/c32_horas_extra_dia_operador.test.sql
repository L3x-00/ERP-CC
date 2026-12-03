-- C15/C12 - La justificación y la solicitud de horas extra miden el día.
--
-- Caso OP-001251: el operador ya cerró 8,5 h en una sesión anterior del mismo
-- día y abre una segunda sesión. El cierre exige autorización porque el día
-- supera la jornada; antes de esta corrección, justificar o pedir aprobación
-- respondía `horas_extra_no_requeridas` porque solo miraba la sesión en curso.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(8);

INSERT INTO auth.users (id, email)
VALUES
  ('00000000-0000-4000-8000-0000000c3201', 'c32-operador@prueba.local'),
  ('00000000-0000-4000-8000-0000000c3202', 'c32-gerente@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c3201';
UPDATE public.usuarios SET rol = 'gerente', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c3202';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c3203', 'Cliente C32', 'Cliente C32 SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c3204', 'OP-993302',
  '00000000-0000-4000-8000-0000000c3203', 'en_proceso', now() + interval '10 days');

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida, procesos, operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c3205', '00000000-0000-4000-8000-0000000c3204',
   'C32-P1', 20, 'pieza', ARRAY['Corte'], '00000000-0000-4000-8000-0000000c3201'),
  ('00000000-0000-4000-8000-0000000c3206', '00000000-0000-4000-8000-0000000c3204',
   'C32-P2', 20, 'pieza', ARRAY['Corte'], '00000000-0000-4000-8000-0000000c3201');

INSERT INTO public.recursos_planeacion (id, codigo, area, nombre, activo)
VALUES
  ('00000000-0000-4000-8000-0000000c3207', 'C32-R1', 'taller', 'Recurso C32 A', true),
  ('00000000-0000-4000-8000-0000000c3208', 'C32-R2', 'taller', 'Recurso C32 B', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES
  ('00000000-0000-4000-8000-0000000c3207', 'matutino', 8),
  ('00000000-0000-4000-8000-0000000c3208', 'matutino', 8);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion,
  fecha_programada, turno, horas_estimadas, meta_proceso_id
) VALUES
  ('00000000-0000-4000-8000-0000000c3211', '00000000-0000-4000-8000-0000000c3204',
   '00000000-0000-4000-8000-0000000c3205', '00000000-0000-4000-8000-0000000c3207',
   1, 'en_preparacion', date_trunc('week', current_date)::date, 'matutino', 2,
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000c3205' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3212', '00000000-0000-4000-8000-0000000c3204',
   '00000000-0000-4000-8000-0000000c3206', '00000000-0000-4000-8000-0000000c3208',
   1, 'en_preparacion', date_trunc('week', current_date)::date, 'matutino', 2,
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000c3206' AND secuencia = 1));

-- El operador inicia la segunda operación; la dejamos con 30 min transcurridos.
SELECT lives_ok($$SELECT * FROM public.iniciar_sesion_trabajo_operador(
  '00000000-0000-4000-8000-0000000c3204'::uuid, '00000000-0000-4000-8000-0000000c3206'::uuid,
  '00000000-0000-4000-8000-0000000c3212'::uuid, '00000000-0000-4000-8000-0000000c3201'::uuid,
  jsonb_build_object('material', true, 'espesor', true, 'cantidad', true,
    'archivo', true, 'proceso_equipo', true, 'observaciones', 'Listo'),
  NULL::uuid)$$,
  'El operador inicia la segunda sesión del día');

UPDATE public.sesiones_trabajo SET fecha_inicio = now() - interval '30 minutes'
WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
  AND estado_sesion = 'activa';

-- Sesión anterior del mismo día, ya cerrada y con la jornada consumida.
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, estado_sesion,
  fecha_inicio, fecha_fin, horas_brutas, horas_netas, piezas_producidas
)
SELECT
  '00000000-0000-4000-8000-0000000c3220',
  '00000000-0000-4000-8000-0000000c3204',
  '00000000-0000-4000-8000-0000000c3205',
  '00000000-0000-4000-8000-0000000c3211',
  '00000000-0000-4000-8000-0000000c3201',
  'finalizada',
  fecha_inicio,
  fecha_inicio + interval '9 hours',
  8.5,
  8.5,
  0
FROM public.sesiones_trabajo
WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
  AND estado_sesion = 'activa';

SELECT throws_ok($$SELECT * FROM public.cerrar_sesion_trabajo_operador(
  (SELECT id FROM public.sesiones_trabajo
    WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
      AND estado_sesion = 'activa'),
  '00000000-0000-4000-8000-0000000c3201'::uuid, 0, 'finalizada')$$,
  '23514', 'horas_extra_sin_autorizacion',
  'El cierre suma la sesión anterior y exige autorización');

SELECT is((
  SELECT estado FROM public.solicitar_horas_extra_operador(
    (SELECT id FROM public.sesiones_trabajo
      WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
        AND estado_sesion = 'activa'),
    '00000000-0000-4000-8000-0000000c3201'::uuid)
), 'SOLICITADA',
  'Pedir aprobación ya considera las horas cerradas del día');

SELECT ok((
  SELECT horas_autorizadas >= 0.5 FROM public.autorizaciones_hora_extra
  WHERE sesion_id = (SELECT id FROM public.sesiones_trabajo
    WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
      AND estado_sesion = 'activa')
), 'La solicitud registra el exceso del día, no solo el de la sesión');

SELECT is((
  SELECT estado FROM public.justificar_horas_extra_operador(
    (SELECT id FROM public.sesiones_trabajo
      WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
        AND estado_sesion = 'activa'),
    '00000000-0000-4000-8000-0000000c3201'::uuid,
    'La jornada se completó en la sesión anterior y esta continúa el mismo día.')
), 'JUSTIFICADA',
  'Justificar ya no responde que la sesión no requiere horas extra');

SELECT ok((
  SELECT horas_autorizadas >= 0.5 FROM public.autorizaciones_hora_extra
  WHERE sesion_id = (SELECT id FROM public.sesiones_trabajo
    WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
      AND estado_sesion = 'activa')
    AND estado = 'JUSTIFICADA'
), 'La justificación cubre el exceso acumulado del día');

SELECT lives_ok($$SELECT * FROM public.cerrar_sesion_trabajo_operador(
  (SELECT id FROM public.sesiones_trabajo
    WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
      AND estado_sesion = 'activa'),
  '00000000-0000-4000-8000-0000000c3201'::uuid, 0, 'finalizada')$$,
  'Con la justificación del día el operador sí puede cerrar');

SELECT is((
  SELECT estado FROM public.autorizaciones_hora_extra
  WHERE sesion_id = (SELECT id FROM public.sesiones_trabajo
    WHERE programacion_id = '00000000-0000-4000-8000-0000000c3212'
      AND estado_sesion = 'finalizada'
    ORDER BY fecha_inicio DESC
    LIMIT 1)
), 'USADA', 'La justificación se consume en el cierre');

SELECT * FROM finish();
ROLLBACK;
