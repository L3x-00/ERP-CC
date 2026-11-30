-- PLAN-1: la disponibilidad del proceso previo se consulta en lote para no
-- rebasar el límite de subpeticiones de Cloudflare Workers.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(7);

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-0000001a3a01', 'Cliente PLANLOTE SA de CV', 'PLANLOTE', 'activo');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, prioridad, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000001a3a02', 'OP-993200',
  '00000000-0000-4000-8000-0000001a3a01', 'programada', 'normal',
  date_trunc('week', current_date)::date + 30);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, descripcion, cantidad_solicitada, unidad_medida,
  procesos, tiempo_estimado_minutos, area_trabajo_codigo
) VALUES (
  '00000000-0000-4000-8000-0000001a3a03', '00000000-0000-4000-8000-0000001a3a02',
  'P1-LOTE01', 'Pieza PLANLOTE', 10, 'pza', ARRAY['Corte laser', 'DOBLADO_CNC'], 15, 'taller'
);

CREATE TEMP TABLE p1 (clave text PRIMARY KEY, valor text);
INSERT INTO p1 (clave, valor)
SELECT 'meta_' || secuencia, id::text FROM public.metas_proceso_partida
WHERE partida_id = '00000000-0000-4000-8000-0000001a3a03';

CREATE TEMP TABLE lote AS
SELECT * FROM public.obtener_piezas_disponibles_procesos(ARRAY[
  (SELECT valor::uuid FROM p1 WHERE clave = 'meta_1'),
  (SELECT valor::uuid FROM p1 WHERE clave = 'meta_2')
]);

SELECT is((SELECT count(*)::int FROM lote), 2, 'Devuelve una fila por operación solicitada');

SELECT is(
  (SELECT disponibles FROM lote WHERE meta_proceso_id = (SELECT valor::uuid FROM p1 WHERE clave = 'meta_1')),
  NULL::numeric,
  'La primera operación no depende de piezas del previo'
);

SELECT is(
  (SELECT disponibles FROM lote WHERE meta_proceso_id = (SELECT valor::uuid FROM p1 WHERE clave = 'meta_2')),
  0::numeric,
  'La operación posterior reporta cero piezas disponibles sin avance del previo'
);

SELECT is(
  (SELECT count(*)::int FROM public.obtener_piezas_disponibles_procesos(
    ARRAY['00000000-0000-4000-8000-000000000000'::uuid]
  )),
  0,
  'No inventa filas para identificadores inexistentes'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.obtener_piezas_disponibles_procesos(uuid[])',
    'EXECUTE'
  ),
  'anon no puede ejecutar la disponibilidad por lote'
);

SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.obtener_piezas_disponibles_procesos(uuid[])',
    'EXECUTE'
  ),
  'authenticated no puede ejecutar la disponibilidad por lote'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.obtener_piezas_disponibles_procesos(uuid[])',
    'EXECUTE'
  ),
  'service_role sí puede ejecutar la disponibilidad por lote'
);

SELECT * FROM finish();
ROLLBACK;
