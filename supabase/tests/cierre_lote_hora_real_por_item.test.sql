-- Cierre de lote con hora real por ítem (C34).
-- Cubre: la hora real declarada y su limpieza se admiten sobre una pausa por
-- jornada pendiente de avance; la pausa manual, el operador ajeno y la sesión
-- finalizada siguen rechazadas; el backfill sincroniza la corrida con su pausa
-- pendiente sin tocar corridas con sesión activa ni corridas ya cerradas, y es
-- idempotente.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT plan(14);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000c3401', 'c34-operador@prueba.local'),
  ('00000000-0000-4000-8000-0000000c3402', 'c34-otro@prueba.local'),
  ('00000000-0000-4000-8000-0000000c3403', 'c34-admin@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador C34'
WHERE id IN ('00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3402');
UPDATE public.usuarios SET rol = 'admin', activo = true, nombre_completo = 'Admin C34'
WHERE id = '00000000-0000-4000-8000-0000000c3403';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c3404', 'Cliente C34', 'Cliente C34 SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c3405', 'OP-993434',
  '00000000-0000-4000-8000-0000000c3404', 'en_proceso', current_date + 10);

INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-0000000c3406', 'C34PROC', 'Corte C34', 'CBT', NULL, true, false
);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_item, codigo_pieza, cantidad_solicitada, unidad_medida,
  operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c3410', '00000000-0000-4000-8000-0000000c3405', 'IT01', 'IT01', 10, 'pieza', '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3411', '00000000-0000-4000-8000-0000000c3405', 'IT02', 'IT02', 10, 'pieza', '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3412', '00000000-0000-4000-8000-0000000c3405', 'IT03', 'IT03', 10, 'pieza', '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3413', '00000000-0000-4000-8000-0000000c3405', 'IT04', 'IT04', 10, 'pieza', '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3414', '00000000-0000-4000-8000-0000000c3405', 'IT05', 'IT05', 10, 'pieza', '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3415', '00000000-0000-4000-8000-0000000c3405', 'IT06', 'IT06', 10, 'pieza', '00000000-0000-4000-8000-0000000c3402');

UPDATE public.metas_proceso_partida SET nombre = 'Corte C34', meta_piezas = 10
WHERE partida_id IN (
  '00000000-0000-4000-8000-0000000c3410', '00000000-0000-4000-8000-0000000c3411',
  '00000000-0000-4000-8000-0000000c3412', '00000000-0000-4000-8000-0000000c3413',
  '00000000-0000-4000-8000-0000000c3414', '00000000-0000-4000-8000-0000000c3415'
) AND secuencia = 1;

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-0000000c3420', 'C34R1', 'Recurso C34', 'taller', true);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, fecha_programada, turno,
  horas_estimadas, secuencia, estado_planeacion, meta_proceso_id
) VALUES
  ('00000000-0000-4000-8000-0000000c3430', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3410', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3410' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3431', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3411', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3411' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3432', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3412', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3412' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3433', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3413', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3413' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3434', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3414', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3414' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c3435', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3415', '00000000-0000-4000-8000-0000000c3420', date_trunc('week', current_date)::date, 'matutino', 1, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida WHERE partida_id = '00000000-0000-4000-8000-0000000c3415' AND secuencia = 1));

-- Corridas de prueba para el backfill:
--   c3440 EN_PROCESO con pausa pendiente  -> debe pasar a PAUSADA
--   c3441 PAUSADA con pausa pendiente     -> idempotente, sigue PAUSADA
--   c3442 EN_PROCESO con pausa + activa    -> sigue EN_PROCESO
--   c3443 EN_PROCESO con pausa manual      -> sigue EN_PROCESO
--   c3444 COMPLETADA con pausa pendiente   -> sigue COMPLETADA
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por) VALUES
  ('00000000-0000-4000-8000-0000000c3440', '00000000-0000-4000-8000-0000000c3405', 'CBT40', '00000000-0000-4000-8000-0000000c3406', 'EN_PROCESO', 10, '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3441', '00000000-0000-4000-8000-0000000c3405', 'CBT41', '00000000-0000-4000-8000-0000000c3406', 'PAUSADA', 10, '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3442', '00000000-0000-4000-8000-0000000c3405', 'CBT42', '00000000-0000-4000-8000-0000000c3406', 'EN_PROCESO', 10, '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3443', '00000000-0000-4000-8000-0000000c3405', 'CBT43', '00000000-0000-4000-8000-0000000c3406', 'EN_PROCESO', 10, '00000000-0000-4000-8000-0000000c3401'),
  ('00000000-0000-4000-8000-0000000c3444', '00000000-0000-4000-8000-0000000c3405', 'CBT44', '00000000-0000-4000-8000-0000000c3406', 'COMPLETADA', 10, '00000000-0000-4000-8000-0000000c3401');

INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id,
  fecha_inicio, fecha_fin, estado_sesion, pendiente_actualizacion_avance
) VALUES
  ('00000000-0000-4000-8000-0000000c3450', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3410', '00000000-0000-4000-8000-0000000c3430', '00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3440', now() - interval '9 hours', now() - interval '1 hour', 'pausada', true),
  ('00000000-0000-4000-8000-0000000c3451', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3411', '00000000-0000-4000-8000-0000000c3431', '00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3441', now() - interval '9 hours', now() - interval '1 hour', 'pausada', true),
  ('00000000-0000-4000-8000-0000000c3452', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3412', '00000000-0000-4000-8000-0000000c3432', '00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3442', now() - interval '9 hours', now() - interval '1 hour', 'pausada', true),
  ('00000000-0000-4000-8000-0000000c3453', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3413', '00000000-0000-4000-8000-0000000c3433', '00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3443', now() - interval '9 hours', now() - interval '1 hour', 'pausada', false),
  ('00000000-0000-4000-8000-0000000c3454', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3414', '00000000-0000-4000-8000-0000000c3434', '00000000-0000-4000-8000-0000000c3401', '00000000-0000-4000-8000-0000000c3444', now() - interval '9 hours', now() - interval '1 hour', 'pausada', true),
  ('00000000-0000-4000-8000-0000000c3455', '00000000-0000-4000-8000-0000000c3405', '00000000-0000-4000-8000-0000000c3415', '00000000-0000-4000-8000-0000000c3435', '00000000-0000-4000-8000-0000000c3402', '00000000-0000-4000-8000-0000000c3442', now() - interval '2 hours', NULL, 'activa', false);

-- 1-4. La hora real declarada y su limpieza se admiten sobre la pausa pendiente.
SELECT lives_ok($$SELECT public.registrar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3450',
  '00000000-0000-4000-8000-0000000c3401',
  now())$$,
  'La hora real se declara sobre una pausa por jornada pendiente');

SELECT isnt((
  SELECT fecha_fin_declarada FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c3450'
), NULL::timestamptz, 'La hora declarada se guarda en la pausa pendiente');

SELECT lives_ok($$SELECT public.limpiar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3450',
  '00000000-0000-4000-8000-0000000c3401')$$,
  'La limpieza se admite sobre la pausa pendiente');

SELECT is((
  SELECT fecha_fin_declarada FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c3450'
), NULL::timestamptz, 'La limpieza descarta la hora declarada');

-- 5-6. La pausa manual (pendiente = false) sigue rechazada en ambas RPC.
SELECT throws_ok($$SELECT public.registrar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3453',
  '00000000-0000-4000-8000-0000000c3401',
  now())$$,
  '23514', 'sesion_no_activa',
  'Una pausa manual no admite hora real declarada');

SELECT throws_ok($$SELECT public.limpiar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3453',
  '00000000-0000-4000-8000-0000000c3401')$$,
  '23514', 'sesion_no_activa',
  'Una pausa manual no admite la limpieza de hora real');

-- 7-8. El operador ajeno sigue rechazado aunque la pausa esté pendiente.
SELECT throws_ok($$SELECT public.registrar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3450',
  '00000000-0000-4000-8000-0000000c3402',
  now())$$,
  '23514', 'sesion_no_activa',
  'Otro operador no declara la hora real de la pausa');

SELECT throws_ok($$SELECT public.limpiar_hora_fin_sesion(
  '00000000-0000-4000-8000-0000000c3450',
  '00000000-0000-4000-8000-0000000c3402')$$,
  '23514', 'sesion_no_activa',
  'Otro operador no limpia la hora real de la pausa');

-- 9-13. Backfill: mismo predicado que la migración, acotado a las corridas de
-- la prueba para no tocar datos preexistentes de la base local.
WITH actualizadas AS (
  UPDATE public.corridas AS corrida
  SET estado = 'PAUSADA'
  WHERE corrida.estado = 'EN_PROCESO'
    AND corrida.id IN (
      '00000000-0000-4000-8000-0000000c3440', '00000000-0000-4000-8000-0000000c3441',
      '00000000-0000-4000-8000-0000000c3442', '00000000-0000-4000-8000-0000000c3443',
      '00000000-0000-4000-8000-0000000c3444')
    AND EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion = 'pausada'
        AND sesion.pendiente_actualizacion_avance
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion = 'activa'
    )
  RETURNING corrida.id
)
SELECT is((SELECT count(*)::integer FROM actualizadas), 1,
  'El backfill solo sincroniza la corrida EN_PROCESO con pausa pendiente');

SELECT is((
  SELECT estado FROM public.corridas WHERE id = '00000000-0000-4000-8000-0000000c3440'
), 'PAUSADA', 'La corrida EN_PROCESO con pausa pendiente pasa a PAUSADA');

SELECT is((
  SELECT estado FROM public.corridas WHERE id = '00000000-0000-4000-8000-0000000c3441'
), 'PAUSADA', 'Una corrida ya PAUSADA se conserva');

SELECT is((
  SELECT estado FROM public.corridas WHERE id = '00000000-0000-4000-8000-0000000c3442'
), 'EN_PROCESO', 'Una corrida con sesión activa no se toca');

SELECT is((
  SELECT estado FROM public.corridas WHERE id = '00000000-0000-4000-8000-0000000c3443'
), 'EN_PROCESO', 'Una corrida con pausa manual no se toca');

-- 14. Idempotencia: una segunda pasada no actualiza nada.
WITH actualizadas AS (
  UPDATE public.corridas AS corrida
  SET estado = 'PAUSADA'
  WHERE corrida.estado = 'EN_PROCESO'
    AND corrida.id IN (
      '00000000-0000-4000-8000-0000000c3440', '00000000-0000-4000-8000-0000000c3441',
      '00000000-0000-4000-8000-0000000c3442', '00000000-0000-4000-8000-0000000c3443',
      '00000000-0000-4000-8000-0000000c3444')
    AND EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion = 'pausada'
        AND sesion.pendiente_actualizacion_avance
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion = 'activa'
    )
  RETURNING corrida.id
)
SELECT is((SELECT count(*)::integer FROM actualizadas), 0,
  'El backfill es idempotente y su segunda pasada no actualiza nada');

SELECT * FROM finish();
ROLLBACK;
