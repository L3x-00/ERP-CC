-- Tanda 3: la corrida automática del inicio hereda el proceso de la meta
-- programada. La partida tiene corte (sec. 1) y doblez (sec. 2); el operador
-- inicia la segunda operación y la corrida debe quedar rotulada DOB, no con el
-- primer proceso del catálogo.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(4);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000c3a00001', 't3-corrida@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador T3 Corrida'
WHERE id = '00000000-0000-4000-8000-0000c3a00001';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-0000c3a00003', 'Cliente T3 SA', 'T3', 'activo');

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo) VALUES
  ('00000000-0000-4000-8000-0000c3a00004', 'T3-LASER', 'Láser T3', 'taller', true),
  ('00000000-0000-4000-8000-0000c3a00005', 'T3-DOBLADO', 'Doblado T3', 'taller', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad) VALUES
  ('00000000-0000-4000-8000-0000c3a00004', 'matutino', 8),
  ('00000000-0000-4000-8000-0000c3a00005', 'matutino', 8);

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, prioridad, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000c3a00006', 'OP-993311',
  '00000000-0000-4000-8000-0000c3a00003', 'programada', 'normal',
  date_trunc('week', current_date)::date + 30);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, descripcion, cantidad_solicitada, unidad_medida,
  procesos, tiempo_estimado_minutos
) VALUES (
  '00000000-0000-4000-8000-0000c3a00007', '00000000-0000-4000-8000-0000c3a00006',
  'T3-IT01', 'Pieza T3', 10, 'pza', ARRAY['LASER_FIBRA', 'DOB'], 30
);

CREATE TEMP TABLE t3 (clave text PRIMARY KEY, valor text);
INSERT INTO t3 (clave, valor)
SELECT 'meta_' || secuencia, id::text FROM public.metas_proceso_partida
WHERE partida_id = '00000000-0000-4000-8000-0000c3a00007';

SELECT is(
  (SELECT count(*)::integer FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000c3a00007'),
  2, 'La partida tiene corte y doblez');

SELECT is(
  (SELECT nombre FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000c3a00007' AND secuencia = 2),
  'DOB', 'La segunda operación es doblez');

-- Doblado consume piezas del corte: se simula lo ya producido.
INSERT INTO public.registros_avance_partida (partida_id, operador_id, cantidad_producida, meta_proceso_id)
VALUES ('00000000-0000-4000-8000-0000c3a00007',
  '00000000-0000-4000-8000-0000c3a00001', 10,
  (SELECT valor::uuid FROM t3 WHERE clave = 'meta_1'));

INSERT INTO t3 (clave, valor)
SELECT 'reclamo', id::text
FROM public.reclamar_proceso_operador(
  '00000000-0000-4000-8000-0000c3a00006',
  '00000000-0000-4000-8000-0000c3a00007',
  (SELECT valor::uuid FROM t3 WHERE clave = 'meta_2'),
  '00000000-0000-4000-8000-0000c3a00001',
  date_trunc('week', current_date)::date + 1, 'matutino');

INSERT INTO t3 (clave, valor)
SELECT 'programacion', public.preparar_reclamo_operador(
  (SELECT valor::uuid FROM t3 WHERE clave = 'reclamo'),
  '00000000-0000-4000-8000-0000c3a00001')::text;

INSERT INTO t3 (clave, valor)
SELECT 'sesion', id::text
FROM public.iniciar_sesion_trabajo_operador(
  '00000000-0000-4000-8000-0000c3a00006',
  '00000000-0000-4000-8000-0000c3a00007',
  (SELECT valor::uuid FROM t3 WHERE clave = 'programacion'),
  '00000000-0000-4000-8000-0000c3a00001',
  '{"material":true,"espesor":true,"cantidad":true,"archivo":true,"proceso_equipo":true,"observaciones":"Prueba T3"}'::jsonb);

SELECT is(
  (SELECT proceso.codigo
   FROM public.sesiones_trabajo AS sesion
   JOIN public.corridas AS corrida ON corrida.id = sesion.corrida_id
   JOIN public.catalogo_procesos AS proceso ON proceso.id = corrida.proceso_id
   WHERE sesion.id = (SELECT valor::uuid FROM t3 WHERE clave = 'sesion')),
  'DOB', 'La corrida automática hereda el proceso de la meta programada');

SELECT is(
  (SELECT item.cantidad
   FROM public.sesiones_trabajo AS sesion
   JOIN public.corrida_items AS item ON item.corrida_id = sesion.corrida_id
   WHERE sesion.id = (SELECT valor::uuid FROM t3 WHERE clave = 'sesion')),
  10::numeric, 'La corrida planifica las piezas pendientes de la partida');

SELECT * FROM finish();
ROLLBACK;
