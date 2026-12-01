-- Lote pausado por jornada: la corrida queda pausada, el motivo C31 se admite
-- sobre la pausa pendiente y el cierre del lote reactiva la sesión dentro de la
-- misma transacción con el corte registrado.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT plan(10);

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000c2801', 'c28-operador@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador C28'
WHERE id = '00000000-0000-4000-8000-0000000c2801';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c2802', 'Cliente C28', 'Cliente C28 SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c2803', 'OP-993428',
  '00000000-0000-4000-8000-0000000c2802', 'en_proceso', current_date + 10);

INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-0000000c2804', 'C28PROC', 'Corte C28', 'CCS', NULL, true, false
);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_item, codigo_pieza, cantidad_solicitada, unidad_medida,
  operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c2805', '00000000-0000-4000-8000-0000000c2803',
   'IT01', 'IT01', 20, 'pieza', '00000000-0000-4000-8000-0000000c2801'),
  ('00000000-0000-4000-8000-0000000c2806', '00000000-0000-4000-8000-0000000c2803',
   'IT02', 'IT02', 10, 'pieza', '00000000-0000-4000-8000-0000000c2801');

UPDATE public.metas_proceso_partida
SET nombre = 'Corte C28', meta_piezas = 20
WHERE partida_id = '00000000-0000-4000-8000-0000000c2805' AND secuencia = 1;
UPDATE public.metas_proceso_partida
SET nombre = 'Corte C28', meta_piezas = 10
WHERE partida_id = '00000000-0000-4000-8000-0000000c2806' AND secuencia = 1;

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-0000000c2807', 'C28R1', 'Recurso C28', 'taller', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES ('00000000-0000-4000-8000-0000000c2807', 'matutino', 8);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, fecha_programada, turno,
  horas_estimadas, secuencia, estado_planeacion, meta_proceso_id
) VALUES
  ('00000000-0000-4000-8000-0000000c2808', '00000000-0000-4000-8000-0000000c2803',
   '00000000-0000-4000-8000-0000000c2805', '00000000-0000-4000-8000-0000000c2807',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'en_proceso',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000c2805' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000c2809', '00000000-0000-4000-8000-0000000c2803',
   '00000000-0000-4000-8000-0000000c2806', '00000000-0000-4000-8000-0000000c2807',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000c2806' AND secuencia = 1));

INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000c2810', '00000000-0000-4000-8000-0000000c2803',
  'CCS01', '00000000-0000-4000-8000-0000000c2804', 'EN_PROCESO', 30,
  '00000000-0000-4000-8000-0000000c2801');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000c2810', '00000000-0000-4000-8000-0000000c2805', 'IT01', 20),
  ('00000000-0000-4000-8000-0000000c2810', '00000000-0000-4000-8000-0000000c2806', 'IT02', 10);

INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000c2811', '00000000-0000-4000-8000-0000000c2803',
  '00000000-0000-4000-8000-0000000c2805', '00000000-0000-4000-8000-0000000c2808',
  '00000000-0000-4000-8000-0000000c2801', '00000000-0000-4000-8000-0000000c2810',
  now() - interval '9 hours'
);

-- 0. Una sesión con hora de fin declarada no se pausa ni pierde su corte.
UPDATE public.sesiones_trabajo
SET fecha_fin_declarada = now()
WHERE id = '00000000-0000-4000-8000-0000000c2811';
SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c2801')
), 0, 'El barrido respeta una hora de fin ya declarada');
UPDATE public.sesiones_trabajo
SET fecha_fin_declarada = NULL
WHERE id = '00000000-0000-4000-8000-0000000c2811';

-- 1. El barrido de jornada encuentra la sesión del lote.
SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c2801')
), 1, 'La pausa por jornada encuentra la sesión del lote');

-- 2. La corrida deja de estar en proceso.
SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000c2810'
), 'PAUSADA', 'La corrida del lote queda PAUSADA');

-- 3. La sesión queda pausada, pendiente y con su corte registrado.
SELECT ok((
  SELECT estado_sesion = 'pausada'
     AND pendiente_actualizacion_avance
     AND fecha_fin IS NOT NULL
  FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c2811'
), 'La sesión queda pausada, pendiente y con fecha_fin');

-- 4. El motivo C31 se admite sobre la pausa automática pendiente.
SELECT lives_ok($$SELECT public.registrar_motivo_exceso_sesion(
  '00000000-0000-4000-8000-0000000c2811',
  '00000000-0000-4000-8000-0000000c2801',
  'OLVIDE_CERRAR',
  'Pausa automática por jornada; corte registrado')$$,
  'El motivo se registra sobre la pausa pendiente');

-- 5. El cierre del lote reactiva la sesión y cierra con el corte de la jornada.
SELECT lives_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000c2811',
  '[{"partida_id":"00000000-0000-4000-8000-0000000c2805","piezas":1,"minutos":60},
    {"partida_id":"00000000-0000-4000-8000-0000000c2806","piezas":1,"minutos":60}]'::jsonb,
  'Cierre del lote pausado', '00000000-0000-4000-8000-0000000c2801')$$,
  'El lote pausado por jornada se cierra');

-- 6. La sesión queda finalizada y sin pendiente.
SELECT ok((
  SELECT estado_sesion = 'finalizada' AND NOT pendiente_actualizacion_avance
  FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c2811'
), 'La sesión queda finalizada y sin pendiente');

-- 7. El cierre usó el corte de la jornada como fecha declarada.
SELECT isnt((
  SELECT fecha_fin_declarada FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c2811'
), NULL::timestamptz, 'La fecha declarada queda con el corte de la jornada');

-- 8. El motivo quedó en la trazabilidad de la sesión.
SELECT is((
  SELECT motivo_exceso FROM public.sesiones_trabajo
  WHERE id = '00000000-0000-4000-8000-0000000c2811'
), 'OLVIDE_CERRAR', 'El motivo del exceso queda registrado');

-- 9. Una segunda pausa automática no vuelve a tocar la sesión cerrada.
SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c2801')
), 0, 'Volver a barrer no reabre ni repausa el lote cerrado');

SELECT * FROM finish();
ROLLBACK;
