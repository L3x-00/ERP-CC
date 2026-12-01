-- Cierre de lote por operación: la corrida se completa cuando cada ítem cubrió
-- la meta del proceso del lote, no cuando la partida entera terminó. Cubre:
-- lote completo con operaciones posteriores pendientes, lote parcial, pausa que
-- no completa aunque la meta esté cubierta, partidas legacy sin metas, corrida
-- de un solo ítem, meta ambigua que no rompe el cierre, reparación del dato y
-- ACL del helper.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT plan(18);

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000d1901', 'lote-op-por-operacion@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador lote por operación'
WHERE id = '00000000-0000-4000-8000-0000000d1901';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000d1902', 'Cliente lote por operación', 'Cliente lote por operación SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000d1903', 'OP-994119',
  '00000000-0000-4000-8000-0000000d1902', 'en_proceso', current_date + 10);

-- El proceso de la corrida es «Corte LX»; cada partida tiene además la
-- operación posterior «Doblado LX» que este lote no trabaja.
INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-0000000d1904', 'LXP', 'Corte LX', 'LXP', NULL, true, false
);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_item, codigo_pieza, cantidad_solicitada, unidad_medida,
  operador_asignado_id, procesos
) VALUES
  ('00000000-0000-4000-8000-0000000d1905', '00000000-0000-4000-8000-0000000d1903',
   'IT01', 'IT01', 20, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1906', '00000000-0000-4000-8000-0000000d1903',
   'IT02', 'IT02', 10, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1907', '00000000-0000-4000-8000-0000000d1903',
   'IT03', 'IT03', 20, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1908', '00000000-0000-4000-8000-0000000d1903',
   'IT04', 'IT04', 10, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1909', '00000000-0000-4000-8000-0000000d1903',
   'IT05', 'IT05', 20, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1910', '00000000-0000-4000-8000-0000000d1903',
   'IT06', 'IT06', 15, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1911', '00000000-0000-4000-8000-0000000d1903',
   'IT07', 'IT07', 12, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY[]::text[]),
  ('00000000-0000-4000-8000-0000000d1912', '00000000-0000-4000-8000-0000000d1903',
   'IT08', 'IT08', 8, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY[]::text[]),
  ('00000000-0000-4000-8000-0000000d1913', '00000000-0000-4000-8000-0000000d1903',
   'IT09', 'IT09', 20, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Corte LX']::text[]),
  ('00000000-0000-4000-8000-0000000d1914', '00000000-0000-4000-8000-0000000d1903',
   'IT10', 'IT10', 10, 'pieza', '00000000-0000-4000-8000-0000000d1901',
   ARRAY['Corte LX', 'Doblado LX']::text[]);

-- La operación posterior no se trabaja en este lote.
UPDATE public.metas_proceso_partida
SET meta_piezas = 5
WHERE partida_id IN (
  '00000000-0000-4000-8000-0000000d1905', '00000000-0000-4000-8000-0000000d1906',
  '00000000-0000-4000-8000-0000000d1907', '00000000-0000-4000-8000-0000000d1908',
  '00000000-0000-4000-8000-0000000d1909', '00000000-0000-4000-8000-0000000d1910'
) AND secuencia = 2;

-- Partidas legacy: sin metas, comparación física de siempre.
DELETE FROM public.metas_proceso_partida
WHERE partida_id IN (
  '00000000-0000-4000-8000-0000000d1911', '00000000-0000-4000-8000-0000000d1912');

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-0000000d1915', 'LXR1', 'Recurso LX', 'taller', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES ('00000000-0000-4000-8000-0000000d1915', 'matutino', 8);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, fecha_programada, turno,
  horas_estimadas, secuencia, estado_planeacion, meta_proceso_id
) VALUES
  ('00000000-0000-4000-8000-0000000d1916', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1905', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1905' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1917', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1906', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1906' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1918', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1907', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1907' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1919', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1908', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1908' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1920', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1909', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1909' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1921', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1914', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada',
   (SELECT id FROM public.metas_proceso_partida
    WHERE partida_id = '00000000-0000-4000-8000-0000000d1914' AND secuencia = 1)),
  ('00000000-0000-4000-8000-0000000d1922', '00000000-0000-4000-8000-0000000d1903',
   '00000000-0000-4000-8000-0000000d1911', '00000000-0000-4000-8000-0000000d1915',
   date_trunc('week', current_date)::date, 'matutino', 8, 1, 'programada', NULL);

-- Lote 1 (completo): dos ítems, cada uno con la operación posterior pendiente.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1923', '00000000-0000-4000-8000-0000000d1903',
  'LXP01', '00000000-0000-4000-8000-0000000d1904', 'EN_PROCESO', 30,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1923', '00000000-0000-4000-8000-0000000d1905', 'IT01', 20),
  ('00000000-0000-4000-8000-0000000d1923', '00000000-0000-4000-8000-0000000d1906', 'IT02', 10);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, estado_sesion, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000d1924', '00000000-0000-4000-8000-0000000d1903',
  '00000000-0000-4000-8000-0000000d1905', '00000000-0000-4000-8000-0000000d1916',
  '00000000-0000-4000-8000-0000000d1901', '00000000-0000-4000-8000-0000000d1923',
  'activa', now() - interval '2 hours'
);

SELECT lives_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000d1924',
  '[{"partida_id":"00000000-0000-4000-8000-0000000d1905","piezas":20,"minutos":20},
    {"partida_id":"00000000-0000-4000-8000-0000000d1906","piezas":10,"minutos":20}]'::jsonb,
  'Cierre del lote completo', '00000000-0000-4000-8000-0000000d1901')$$,
  'El lote con la operación cubierta se cierra');

SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000d1923'
), 'COMPLETADA', 'La corrida del lote queda COMPLETADA aunque la partida siga abierta');

SELECT is((
  SELECT privado.partida_produccion_completa('00000000-0000-4000-8000-0000000d1905')
), false, 'La partida conserva pendiente su operación posterior');

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1923')
), true, 'El helper confirma la operación del lote');

-- Lote 2 (parcial): la operación no está cubierta y la corrida sigue pausada.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1925', '00000000-0000-4000-8000-0000000d1903',
  'LXP02', '00000000-0000-4000-8000-0000000d1904', 'EN_PROCESO', 30,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1925', '00000000-0000-4000-8000-0000000d1907', 'IT03', 20),
  ('00000000-0000-4000-8000-0000000d1925', '00000000-0000-4000-8000-0000000d1908', 'IT04', 10);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, estado_sesion, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000d1926', '00000000-0000-4000-8000-0000000d1903',
  '00000000-0000-4000-8000-0000000d1907', '00000000-0000-4000-8000-0000000d1918',
  '00000000-0000-4000-8000-0000000d1901', '00000000-0000-4000-8000-0000000d1925',
  'activa', now() - interval '2 hours'
);

SELECT lives_ok($$SELECT public.cerrar_sesion_lote(
  '00000000-0000-4000-8000-0000000d1926',
  '[{"partida_id":"00000000-0000-4000-8000-0000000d1907","piezas":5,"minutos":20},
    {"partida_id":"00000000-0000-4000-8000-0000000d1908","piezas":4,"minutos":20}]'::jsonb,
  'Cierre parcial del lote', '00000000-0000-4000-8000-0000000d1901')$$,
  'El lote parcial se cierra sin completar la corrida');

SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000d1925'
), 'PAUSADA', 'Un lote con piezas pendientes sigue PAUSADA');

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1925')
), false, 'El helper no completa un lote parcial');

-- Lote 3 (pausa): la meta ya está cubierta, pero pausar nunca completa.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1927', '00000000-0000-4000-8000-0000000d1903',
  'LXP03', '00000000-0000-4000-8000-0000000d1904', 'EN_PROCESO', 35,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1927', '00000000-0000-4000-8000-0000000d1909', 'IT05', 20),
  ('00000000-0000-4000-8000-0000000d1927', '00000000-0000-4000-8000-0000000d1910', 'IT06', 15);
INSERT INTO public.registros_avance_partida (
  partida_id, operador_id, cantidad_producida, cantidad_scrap, meta_proceso_id
) VALUES (
  '00000000-0000-4000-8000-0000000d1910', '00000000-0000-4000-8000-0000000d1901', 15, 0,
  (SELECT id FROM public.metas_proceso_partida
   WHERE partida_id = '00000000-0000-4000-8000-0000000d1910' AND secuencia = 1));
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, estado_sesion, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000d1928', '00000000-0000-4000-8000-0000000d1903',
  '00000000-0000-4000-8000-0000000d1909', '00000000-0000-4000-8000-0000000d1920',
  '00000000-0000-4000-8000-0000000d1901', '00000000-0000-4000-8000-0000000d1927',
  'activa', now() - interval '2 hours'
);

SELECT lives_ok($$SELECT * FROM public.cerrar_sesion_trabajo_operador(
  '00000000-0000-4000-8000-0000000d1928', '00000000-0000-4000-8000-0000000d1901',
  20, 'pausada', 'DUDA')$$,
  'El operador pausa el lote con la meta cubierta');

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1927')
), true, 'Las dos metas de la operación quedaron cubiertas');

SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000d1927'
), 'PAUSADA', 'Una pausa no completa la corrida aunque la meta esté cubierta');

-- Lote 4 (legacy sin metas): conserva la comparación física de la partida.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1929', '00000000-0000-4000-8000-0000000d1903',
  'LXP04', '00000000-0000-4000-8000-0000000d1904', 'PAUSADA', 20,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1929', '00000000-0000-4000-8000-0000000d1911', 'IT07', 12),
  ('00000000-0000-4000-8000-0000000d1929', '00000000-0000-4000-8000-0000000d1912', 'IT08', 8);
UPDATE public.partidas_orden_produccion
SET cantidad_producida = cantidad_solicitada
WHERE id IN ('00000000-0000-4000-8000-0000000d1911', '00000000-0000-4000-8000-0000000d1912');

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1929')
), true, 'Una partida legacy sin metas completa por cantidad física');

UPDATE public.partidas_orden_produccion
SET cantidad_producida = 0, cantidad_conforme = 0
WHERE id = '00000000-0000-4000-8000-0000000d1912';

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1929')
), false, 'Una partida legacy incompleta no cierra el lote');

-- Corrida de un solo ítem: no es lote y conserva el criterio histórico.
UPDATE public.corridas SET estado = 'COMPLETADA'
WHERE id = '00000000-0000-4000-8000-0000000d1929';
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1930', '00000000-0000-4000-8000-0000000d1903',
  'LXP05', '00000000-0000-4000-8000-0000000d1904', 'COMPLETADA', 12,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1930', '00000000-0000-4000-8000-0000000d1911', 'IT07', 12);

SELECT is((
  SELECT privado.corrida_proceso_completo('00000000-0000-4000-8000-0000000d1930')
), true, 'Una corrida de un solo ítem usa el criterio de partida completa');

-- Lote 5: una meta ambigua en otro ítem no rompe el cierre del operador.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1931', '00000000-0000-4000-8000-0000000d1903',
  'LXP06', '00000000-0000-4000-8000-0000000d1904', 'EN_PROCESO', 30,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1931', '00000000-0000-4000-8000-0000000d1913', 'IT09', 20),
  ('00000000-0000-4000-8000-0000000d1931', '00000000-0000-4000-8000-0000000d1914', 'IT10', 10);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, estado_sesion, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000d1932', '00000000-0000-4000-8000-0000000d1903',
  '00000000-0000-4000-8000-0000000d1914', '00000000-0000-4000-8000-0000000d1921',
  '00000000-0000-4000-8000-0000000d1901', '00000000-0000-4000-8000-0000000d1931',
  'activa', now() - interval '2 hours'
);

SELECT lives_ok($$SELECT * FROM public.cerrar_sesion_trabajo_operador(
  '00000000-0000-4000-8000-0000000d1932', '00000000-0000-4000-8000-0000000d1901',
  10, 'finalizada')$$,
  'Una meta ambigua en otro ítem no aborta el cierre');

SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000d1931'
), 'PAUSADA', 'Con meta ambigua la corrida no se completa');

-- Reparación del dato: una corrida detenida con el lote cubierto se completa.
INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000d1933', '00000000-0000-4000-8000-0000000d1903',
  'LXP07', '00000000-0000-4000-8000-0000000d1904', 'PAUSADA', 20,
  '00000000-0000-4000-8000-0000000d1901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000d1933', '00000000-0000-4000-8000-0000000d1911', 'IT07', 12),
  ('00000000-0000-4000-8000-0000000d1933', '00000000-0000-4000-8000-0000000d1912', 'IT08', 8);
UPDATE public.partidas_orden_produccion
SET cantidad_producida = cantidad_solicitada
WHERE id = '00000000-0000-4000-8000-0000000d1912';
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id,
  estado_sesion, fecha_inicio, fecha_fin, piezas_producidas
) VALUES (
  '00000000-0000-4000-8000-0000000d1934', '00000000-0000-4000-8000-0000000d1903',
  '00000000-0000-4000-8000-0000000d1911', '00000000-0000-4000-8000-0000000d1922',
  '00000000-0000-4000-8000-0000000d1901', '00000000-0000-4000-8000-0000000d1933',
  'finalizada', now() - interval '4 hours', now() - interval '2 hours', 12
);

WITH candidatas AS (
  SELECT corrida.id
  FROM public.corridas AS corrida
  WHERE corrida.estado IN ('EN_PROCESO', 'PAUSADA')
    AND EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion = 'finalizada'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.sesiones_trabajo AS sesion
      WHERE sesion.corrida_id = corrida.id
        AND sesion.estado_sesion IN ('activa', 'pausada')
    )
    AND privado.corrida_proceso_completo(corrida.id)
)
UPDATE public.corridas AS corrida
SET estado = 'COMPLETADA'
FROM candidatas
WHERE corrida.id = candidatas.id;

SELECT is((
  SELECT estado FROM public.corridas
  WHERE id = '00000000-0000-4000-8000-0000000d1933'
), 'COMPLETADA', 'La reparación completa la corrida detenida con la operación cubierta');

SELECT is(
  has_function_privilege('service_role', 'privado.corrida_proceso_completo(uuid)', 'EXECUTE'),
  false, 'El helper no queda expuesto a service_role');
SELECT is(
  has_function_privilege('authenticated', 'privado.corrida_proceso_completo(uuid)', 'EXECUTE'),
  false, 'El helper no queda expuesto a authenticated');

SELECT * FROM finish();
ROLLBACK;
