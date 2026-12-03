-- C27 - Pausa de una sesión de tiempo extra.
-- El día ya estaba agotado cuando el operador inició la sesión, así que el
-- barrido no la corta al instante de inicio (es trabajo extra autorizado en el
-- cierre). Aun así, una sola sesión no puede acumular más de una jornada: al
-- llegar a 8 h netas se pausa y deja de sumar horas.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(8);

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000c27e1', 'c27-extra@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c27e1';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c27e2', 'Cliente C27 extra', 'Cliente C27 extra SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c27e3', 'OP-993328',
  '00000000-0000-4000-8000-0000000c27e2', 'en_proceso', now() + interval '10 days');

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida, procesos, operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c27e4', '00000000-0000-4000-8000-0000000c27e3',
   'C27E-P1', 20, 'pieza', ARRAY['Corte'], '00000000-0000-4000-8000-0000000c27e1');

INSERT INTO public.recursos_planeacion (id, codigo, area, nombre, activo)
VALUES ('00000000-0000-4000-8000-0000000c27e5', 'C27E-R1', 'taller', 'Recurso C27 extra', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES ('00000000-0000-4000-8000-0000000c27e5', 'matutino', 8);

-- Lunes de la semana pasada: siempre es un día laboral de 8 h y ya pasó.
INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion,
  fecha_programada, turno, horas_estimadas
) VALUES
  ('00000000-0000-4000-8000-0000000c27e6', '00000000-0000-4000-8000-0000000c27e3',
   '00000000-0000-4000-8000-0000000c27e4', '00000000-0000-4000-8000-0000000c27e5',
   1, 'en_preparacion', date_trunc('week', current_date)::date - 7, 'matutino', 2);

SELECT lives_ok($$SELECT * FROM public.iniciar_sesion_trabajo_operador(
  '00000000-0000-4000-8000-0000000c27e3'::uuid, '00000000-0000-4000-8000-0000000c27e4'::uuid,
  '00000000-0000-4000-8000-0000000c27e6'::uuid, '00000000-0000-4000-8000-0000000c27e1'::uuid,
  jsonb_build_object('material', true, 'espesor', true, 'cantidad', true,
    'archivo', true, 'proceso_equipo', true, 'observaciones', 'Listo'),
  NULL::uuid)$$,
  'El operador inicia la sesión');

UPDATE public.sesiones_trabajo
SET fecha_inicio = (date_trunc('week', current_date)::date - 7 + time '22:00')
  AT TIME ZONE 'America/Tijuana'
WHERE estado_sesion = 'activa'
  AND operador_id = '00000000-0000-4000-8000-0000000c27e1';

-- La misma jornada ya tiene 8.5 h cerradas antes de que iniciara la sesión
-- activa. Por la regla C27 el día está agotado; la sesión es tiempo extra.
INSERT INTO public.sesiones_trabajo (
  orden_id, partida_id, programacion_id, operador_id, fecha_inicio, fecha_fin,
  horas_brutas, horas_netas, estado_sesion, motivo_pausa
)
SELECT orden_id, partida_id, programacion_id, operador_id,
       (date_trunc('week', current_date)::date - 7 + time '06:00')
         AT TIME ZONE 'America/Tijuana',
       (date_trunc('week', current_date)::date - 7 + time '14:30')
         AT TIME ZONE 'America/Tijuana',
       8.5, 8.5, 'pausada', 'otro'
FROM public.sesiones_trabajo
WHERE estado_sesion = 'activa'
  AND operador_id = '00000000-0000-4000-8000-0000000c27e1';

SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c27e1')
), 1, 'La sesión de tiempo extra se pausa al cumplir una jornada completa');

SELECT is((
  SELECT estado_sesion FROM public.sesiones_trabajo
  WHERE operador_id = '00000000-0000-4000-8000-0000000c27e1'
    AND motivo_pausa_codigo = 'FIN_JORNADA'
), 'pausada', 'La sesión queda pausada');

SELECT is((
  SELECT horas_netas FROM public.sesiones_trabajo
  WHERE operador_id = '00000000-0000-4000-8000-0000000c27e1'
    AND motivo_pausa_codigo = 'FIN_JORNADA'
), 8::numeric, 'El corte se registra exactamente a las 8 h netas de la sesión');

SELECT ok((
  SELECT abs(extract(epoch FROM (
    fecha_fin - (fecha_inicio + interval '8 hours')
  ))) < 60
  FROM public.sesiones_trabajo
  WHERE operador_id = '00000000-0000-4000-8000-0000000c27e1'
    AND motivo_pausa_codigo = 'FIN_JORNADA'
), 'El fin se ancla al momento en que la sesión cumple las 8 h, no a ahora');

SELECT ok((
  SELECT sum(horas_netas) > 8
  FROM public.sesiones_trabajo
  WHERE operador_id = '00000000-0000-4000-8000-0000000c27e1'
    AND estado_sesion IN ('pausada', 'finalizada')
), 'El día sigue siendo tiempo extra: la autorización se resuelve en el cierre');

SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c27e1')
), 0, 'Volver a barrer no pausa dos veces');

SELECT is(has_function_privilege('authenticated',
  'public.pausar_sesiones_jornada_excedida(uuid)', 'execute'), false,
  'authenticated sigue sin poder pausar sesiones por jornada');

SELECT * FROM finish();
ROLLBACK;
