-- Desglose de jornada para el cierre (2026-12-04).
-- La pausa automática ya devuelve jornada_horas y horas_previas_dia; la lectura
-- `resumen_jornada_lotes` expone el mismo desglose para la cabecera del cierre
-- sin cambiar el cálculo acumulado del día (C27).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(9);

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000c2801', 'c28-operador@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c2801';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c2802', 'Cliente C28', 'Cliente C28 SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c2803', 'OP-993328',
  '00000000-0000-4000-8000-0000000c2802', 'en_proceso', now() + interval '10 days');

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida, procesos, operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c2804', '00000000-0000-4000-8000-0000000c2803',
   'C28-P1', 20, 'pieza', ARRAY['Corte'], '00000000-0000-4000-8000-0000000c2801');

INSERT INTO public.catalogo_procesos (id, codigo, nombre, prefijo_corrida)
VALUES ('00000000-0000-4000-8000-0000000c2805', 'CORTE', 'Corte', 'CTS');

INSERT INTO public.recursos_planeacion (id, codigo, area, nombre, activo)
VALUES ('00000000-0000-4000-8000-0000000c2806', 'C28-R1', 'taller', 'Recurso C28', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES ('00000000-0000-4000-8000-0000000c2806', 'matutino', 8);

-- Lunes de la semana en curso: la jornada laboral es de 8 h aunque el test
-- corra en fin de semana.
INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion,
  fecha_programada, turno, horas_estimadas
) VALUES
  ('00000000-0000-4000-8000-0000000c2807', '00000000-0000-4000-8000-0000000c2803',
   '00000000-0000-4000-8000-0000000c2804', '00000000-0000-4000-8000-0000000c2806',
   1, 'en_proceso', date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date,
   'matutino', 8);

INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES
  ('00000000-0000-4000-8000-0000000c2808', '00000000-0000-4000-8000-0000000c2803',
   'CS2801', '00000000-0000-4000-8000-0000000c2805', 'EN_PROCESO', 20,
   '00000000-0000-4000-8000-0000000c2801'),
  ('00000000-0000-4000-8000-0000000c2809', '00000000-0000-4000-8000-0000000c2803',
   'CS2802', '00000000-0000-4000-8000-0000000c2805', 'PAUSADA', 20,
   '00000000-0000-4000-8000-0000000c2801');

-- Dos sesiones cerradas del mismo día: 1 h de este lote (corrida ...808) y
-- 1.5 h de otro lote (corrida ...809). La sesión activa de este lote sigue
-- abierta y no se cuenta en las horas previas.
INSERT INTO public.sesiones_trabajo (
  orden_id, partida_id, programacion_id, operador_id, corrida_id,
  fecha_inicio, fecha_fin, horas_brutas, horas_netas, estado_sesion
) VALUES
  ('00000000-0000-4000-8000-0000000c2803', '00000000-0000-4000-8000-0000000c2804',
   '00000000-0000-4000-8000-0000000c2807', '00000000-0000-4000-8000-0000000c2801',
   '00000000-0000-4000-8000-0000000c2809',
   (date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date + time '08:00')
     AT TIME ZONE 'America/Tijuana',
   (date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date + time '09:30')
     AT TIME ZONE 'America/Tijuana',
   1.5, 1.5, 'pausada'),
  ('00000000-0000-4000-8000-0000000c2803', '00000000-0000-4000-8000-0000000c2804',
   '00000000-0000-4000-8000-0000000c2807', '00000000-0000-4000-8000-0000000c2801',
   '00000000-0000-4000-8000-0000000c2808',
   (date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date + time '10:00')
     AT TIME ZONE 'America/Tijuana',
   (date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date + time '11:00')
     AT TIME ZONE 'America/Tijuana',
   1, 1, 'pausada'),
  ('00000000-0000-4000-8000-0000000c2803', '00000000-0000-4000-8000-0000000c2804',
   '00000000-0000-4000-8000-0000000c2807', '00000000-0000-4000-8000-0000000c2801',
   '00000000-0000-4000-8000-0000000c2808',
   (date_trunc('week', now() AT TIME ZONE 'America/Tijuana')::date + time '12:00')
     AT TIME ZONE 'America/Tijuana',
   NULL, 0, 0, 'activa');

SELECT has_function('public', 'resumen_jornada_lotes', ARRAY['uuid[]'],
  'La lectura del desglose existe');
SELECT is((SELECT prosecdef FROM pg_proc AS p
  JOIN pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'resumen_jornada_lotes'), true,
  'El desglose es SECURITY DEFINER');
SELECT is((SELECT provolatile::text FROM pg_proc AS p
  JOIN pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'resumen_jornada_lotes'), 's',
  'El desglose es de solo lectura (STABLE)');
SELECT is(has_function_privilege('authenticated',
  'public.resumen_jornada_lotes(uuid[])', 'execute'), true,
  'authenticated puede consultar el desglose');
SELECT is(has_function_privilege('anon',
  'public.resumen_jornada_lotes(uuid[])', 'execute'), false,
  'anon no puede consultar el desglose');

SELECT is((
  SELECT count(*)::integer FROM public.resumen_jornada_lotes(
    ARRAY['00000000-0000-4000-8000-0000000c2808']::uuid[])
), 1, 'Devuelve un renglón por corrida');

SELECT is((
  SELECT jornada_horas FROM public.resumen_jornada_lotes(
    ARRAY['00000000-0000-4000-8000-0000000c2808']::uuid[])
), 8::numeric, 'La jornada del recurso es de 8 h');

SELECT is((
  SELECT horas_previas_dia FROM public.resumen_jornada_lotes(
    ARRAY['00000000-0000-4000-8000-0000000c2808']::uuid[])
), 1.5::numeric, 'Las horas previas excluyen lo ya cerrado de este lote');

SELECT is((
  SELECT horas_lote_dia FROM public.resumen_jornada_lotes(
    ARRAY['00000000-0000-4000-8000-0000000c2808']::uuid[])
), 1::numeric, 'Las horas del lote suman sus segmentos cerrados del día');

SELECT * FROM finish();
ROLLBACK;
