-- Lote creado desde Planeación: permisos y validación mínima de 2 ítems.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(3);

SELECT ok(has_function_privilege('service_role',
  'public.crear_lote_y_programar_planeacion(uuid,uuid,jsonb,uuid,uuid)', 'EXECUTE'),
  'service_role puede crear y programar el lote');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.crear_lote_y_programar_planeacion(uuid,uuid,jsonb,uuid,uuid)', 'EXECUTE'),
  'authenticated no puede invocar la RPC');

SELECT throws_ok($$SELECT public.crear_lote_y_programar_planeacion(
  '00000000-0000-4000-8000-000000000001'::uuid,
  '00000000-0000-4000-8000-000000000002'::uuid,
  '[{"partida_id":"00000000-0000-4000-8000-000000000003"}]'::jsonb,
  '00000000-0000-4000-8000-000000000004'::uuid,
  '00000000-0000-4000-8000-000000000005'::uuid)$$,
  '22023', 'lote_planeacion_invalido', 'Un solo ítem no es lote');

SELECT * FROM finish();
ROLLBACK;
