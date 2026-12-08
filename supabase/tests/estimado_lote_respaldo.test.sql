-- Estimado del lote: suma el estimado de cada ítem de la corrida y, cuando un
-- ítem no tiene programación, reparte su tiempo estimado entre sus metas con
-- el mismo piso de 0.25 h del cierre individual. Caso LAS21: IT01 con AR de
-- 0.25 h + IT02 sin AR (10.2 min, 2 metas) = 0.50 h, no 0.25 h.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(1);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000e1a001', 'e1a-op@prueba.local');
UPDATE public.usuarios SET rol='operador', activo=true, nombre_completo='Operador E1A'
WHERE id='00000000-0000-4000-8000-000000e1a001';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-000000e1a002', 'Cliente E1A SA', 'Cliente E1A', 'activo');
INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-000000e1a003', 'E1ALASER', 'Corte Laser E1A', 'E1A', 'LASER', true, false
);
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-000000e1a004', 'OP-997701',
  '00000000-0000-4000-8000-000000e1a002', 'en_proceso', current_date + 1);
INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida,
  area_trabajo_codigo, procesos, tiempo_estimado_minutos, operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-000000e1a005', '00000000-0000-4000-8000-000000e1a004',
   'IT01', 60, 'pieza', 'LASER', ARRAY['CORTE LASER'], 12.00,
   '00000000-0000-4000-8000-000000e1a001'),
  ('00000000-0000-4000-8000-000000e1a006', '00000000-0000-4000-8000-000000e1a004',
   'IT02', 50, 'pieza', 'LASER', ARRAY['CORTE LASER', 'DOB'], 10.20,
   '00000000-0000-4000-8000-000000e1a001');

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-000000e1a007', 'E1A-R1', 'Recurso E1A', 'taller', true);
INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion,
  fecha_programada, turno, horas_estimadas
) VALUES (
  '00000000-0000-4000-8000-000000e1a008', '00000000-0000-4000-8000-000000e1a004',
  '00000000-0000-4000-8000-000000e1a005', '00000000-0000-4000-8000-000000e1a007',
  1, 'en_proceso', current_date, 'matutino', 0.25
);

-- IT02 no tiene AR: su estimado sale de 10.2 min / 2 metas, con piso de 0.25.
INSERT INTO public.metas_proceso_partida (partida_id, secuencia, nombre, meta_piezas) VALUES
  ('00000000-0000-4000-8000-000000e1a006', 1, 'CORTE LASER', 50),
  ('00000000-0000-4000-8000-000000e1a006', 2, 'DOB', 50);

INSERT INTO public.corridas (
  id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por
) VALUES (
  '00000000-0000-4000-8000-000000e1a009', '00000000-0000-4000-8000-000000e1a004',
  'E1A01', '00000000-0000-4000-8000-000000e1a003', 'EN_PROCESO', 110,
  '00000000-0000-4000-8000-000000e1a001'
);
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-000000e1a009', '00000000-0000-4000-8000-000000e1a005', 'IT01', 60),
  ('00000000-0000-4000-8000-000000e1a009', '00000000-0000-4000-8000-000000e1a006', 'IT02', 50);
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, operador_id, corrida_id, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-000000e1a00a', '00000000-0000-4000-8000-000000e1a004',
  '00000000-0000-4000-8000-000000e1a005', '00000000-0000-4000-8000-000000e1a001',
  '00000000-0000-4000-8000-000000e1a009', now()
);

SELECT is(
  privado.horas_estimadas_sesion('00000000-0000-4000-8000-000000e1a00a'),
  0.50::numeric,
  'El lote suma 0.25 h del ítem programado y 0.25 h del ítem sin AR'
);

SELECT * FROM finish();
ROLLBACK;
