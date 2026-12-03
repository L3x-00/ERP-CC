-- Cierre guiado por el estimado: el trigger es la autoridad final en toda
-- transición a `finalizada`. Se prueban los tres límites del plan y las dos
-- exenciones (pausa sin producir y autorización de supervisor).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(10);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000c4e001', 'c4e-op@prueba.local'),
  ('00000000-0000-4000-8000-000000c4e002', 'c4e-sup@prueba.local');
UPDATE public.usuarios SET rol='operador', activo=true, nombre_completo='Operador C4E'
WHERE id='00000000-0000-4000-8000-000000c4e001';
UPDATE public.usuarios SET rol='gerente', activo=true, nombre_completo='Supervisor C4E'
WHERE id='00000000-0000-4000-8000-000000c4e002';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-000000c4e003','Cliente C4E SA','Cliente C4E','activo');
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-000000c4e004','OP-994512','00000000-0000-4000-8000-000000c4e003','en_proceso',current_date+1);
INSERT INTO public.partidas_orden_produccion (id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida, procesos, operador_asignado_id)
VALUES ('00000000-0000-4000-8000-000000c4e005','00000000-0000-4000-8000-000000c4e004','C4E-01',10,'pieza',ARRAY['LASER_FIBRA'],'00000000-0000-4000-8000-000000c4e001');
INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-000000c4e006','C4E-R1','Recurso C4E','taller',true);
INSERT INTO public.programacion_areas (id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion, fecha_programada, turno, horas_estimadas)
VALUES ('00000000-0000-4000-8000-000000c4e007','00000000-0000-4000-8000-000000c4e004','00000000-0000-4000-8000-000000c4e005','00000000-0000-4000-8000-000000c4e006',1,'en_proceso',current_date,'matutino',1.5);

INSERT INTO public.sesiones_trabajo (id, orden_id, partida_id, programacion_id, operador_id, fecha_inicio)
VALUES ('00000000-0000-4000-8000-000000c4e008','00000000-0000-4000-8000-000000c4e004','00000000-0000-4000-8000-000000c4e005','00000000-0000-4000-8000-000000c4e007','00000000-0000-4000-8000-000000c4e001',
  (((now() AT TIME ZONE 'America/Tijuana')::date + time '09:00') AT TIME ZONE 'America/Tijuana'));

-- Pausa por jornada: `fecha_fin` refleja el bloque, pero `fecha_fin_declarada`
-- sigue nula. La solicitud debe usar las horas declaradas del avance (4 h) y no
-- el reloj transcurrido desde el inicio.
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id,
  fecha_inicio, fecha_fin, estado_sesion
) VALUES (
  '00000000-0000-4000-8000-000000c4e00a',
  '00000000-0000-4000-8000-000000c4e004',
  '00000000-0000-4000-8000-000000c4e005',
  '00000000-0000-4000-8000-000000c4e007',
  '00000000-0000-4000-8000-000000c4e001',
  (((now() AT TIME ZONE 'America/Tijuana')::date + time '09:00') AT TIME ZONE 'America/Tijuana'),
  (((now() AT TIME ZONE 'America/Tijuana')::date + time '09:30') AT TIME ZONE 'America/Tijuana'),
  'pausada'
);

SELECT is(
  (SELECT estado
   FROM public.solicitar_aprobacion_exceso_estimado(
     '00000000-0000-4000-8000-000000c4e00a',
     '00000000-0000-4000-8000-000000c4e001',
     4
   )),
  'SOLICITADA_ESTIMADO',
  'La solicitud de avance queda pendiente de aprobación');

SELECT is(
  (SELECT horas_autorizadas
   FROM public.solicitar_aprobacion_exceso_estimado(
     '00000000-0000-4000-8000-000000c4e00a',
     '00000000-0000-4000-8000-000000c4e001',
     4
   )),
  4::numeric,
  'La solicitud conserva las horas declaradas y no las transcurridas');

SELECT ok(
  has_function_privilege('service_role','public.solicitar_aprobacion_exceso_estimado(uuid,uuid,numeric)','EXECUTE'),
  'service_role puede solicitar la aprobación');
SELECT ok(
  NOT has_function_privilege('authenticated','public.resolver_exceso_estimado(uuid,boolean,uuid)','EXECUTE'),
  'authenticated no puede resolver la aprobación');

-- 3 h netas (09:00 a 13:00) contra 1.5 h estimadas: supera el margen de 1 h.
SELECT throws_ok($$
  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'finalizada',
      fecha_fin = (((now() AT TIME ZONE 'America/Tijuana')::date + time '13:00') AT TIME ZONE 'America/Tijuana')
  WHERE id = '00000000-0000-4000-8000-000000c4e008'
$$, '23514', 'hora_fin_requerida',
  'Sin hora declarada el cierre por encima del estimado+1 h se rechaza');

SELECT throws_ok($$
  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'finalizada',
      fecha_fin = (((now() AT TIME ZONE 'America/Tijuana')::date + time '13:00') AT TIME ZONE 'America/Tijuana'),
      fecha_fin_declarada = (((now() AT TIME ZONE 'America/Tijuana')::date + time '13:00') AT TIME ZONE 'America/Tijuana')
  WHERE id = '00000000-0000-4000-8000-000000c4e008'
$$, '23514', 'motivo_exceso_requerido',
  'Con hora declarada pero sin motivo se rechaza');

-- 4 h netas (09:00 a 14:00) contra 1.5 h: supera el doble.
SELECT throws_ok($$
  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'finalizada',
      fecha_fin = (((now() AT TIME ZONE 'America/Tijuana')::date + time '14:00') AT TIME ZONE 'America/Tijuana'),
      fecha_fin_declarada = (((now() AT TIME ZONE 'America/Tijuana')::date + time '14:00') AT TIME ZONE 'America/Tijuana'),
      motivo_exceso = 'OLVIDE_CERRAR'
  WHERE id = '00000000-0000-4000-8000-000000c4e008'
$$, '23514', 'aprobacion_supervisor_requerida',
  'Superar el doble del estimado exige aprobación');

INSERT INTO public.autorizaciones_hora_extra (
  orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado, tipo, horas_estimadas
) VALUES (
  '00000000-0000-4000-8000-000000c4e004',
  '00000000-0000-4000-8000-000000c4e008',
  4,
  'Exceso de estimado autorizado en prueba',
  '00000000-0000-4000-8000-000000c4e002',
  'VIGENTE_ESTIMADO',
  'EXCESO_ESTIMADO',
  1.5
);

SELECT lives_ok($$
  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'finalizada',
      fecha_fin = (((now() AT TIME ZONE 'America/Tijuana')::date + time '14:00') AT TIME ZONE 'America/Tijuana'),
      fecha_fin_declarada = (((now() AT TIME ZONE 'America/Tijuana')::date + time '14:00') AT TIME ZONE 'America/Tijuana'),
      motivo_exceso = 'OLVIDE_CERRAR'
  WHERE id = '00000000-0000-4000-8000-000000c4e008'
$$, 'Con autorización vigente el cierre procede');

-- Pausa sin producir: conserva el fin y las horas, no agrega tiempo nuevo.
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id,
  fecha_inicio, fecha_fin, estado_sesion
) VALUES (
  '00000000-0000-4000-8000-000000c4e009',
  '00000000-0000-4000-8000-000000c4e004',
  '00000000-0000-4000-8000-000000c4e005',
  '00000000-0000-4000-8000-000000c4e007',
  '00000000-0000-4000-8000-000000c4e001',
  (((now() AT TIME ZONE 'America/Tijuana')::date + time '09:00') AT TIME ZONE 'America/Tijuana'),
  (((now() AT TIME ZONE 'America/Tijuana')::date + time '14:00') AT TIME ZONE 'America/Tijuana'),
  'pausada'
);

SELECT lives_ok($$
  UPDATE public.sesiones_trabajo
  SET estado_sesion = 'finalizada'
  WHERE id = '00000000-0000-4000-8000-000000c4e009'
$$, 'Cerrar una pausa sin producir no exige motivo ni aprobación');

SELECT is(
  (SELECT estado_sesion FROM public.sesiones_trabajo WHERE id = '00000000-0000-4000-8000-000000c4e009'),
  'finalizada',
  'La pausa sin producir queda finalizada');

SELECT * FROM finish();
ROLLBACK;
