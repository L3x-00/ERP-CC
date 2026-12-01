-- Cierre de lote pausado por jornada: el operador puede justificar el exceso
-- con su hora real declarada y el cierre deja de estar bloqueado.
--
-- La RPC mide el exceso del DÍA (como el cierre), usa `fecha_fin_declarada` y
-- acepta la pausa automática pendiente de avance.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT plan(9);

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000c2901', 'c29-operador@prueba.local');
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador C29'
WHERE id = '00000000-0000-4000-8000-0000000c2901';

INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-0000000c2902', 'c29-admin@prueba.local');
UPDATE public.usuarios SET rol = 'admin', activo = true, nombre_completo = 'Admin C29'
WHERE id = '00000000-0000-4000-8000-0000000c2902';

INSERT INTO public.clientes (id, nombre_comercial, razon_social)
VALUES ('00000000-0000-4000-8000-0000000c2903', 'Cliente C29', 'Cliente C29 SA de CV');

INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-0000000c2904', 'OP-993429',
  '00000000-0000-4000-8000-0000000c2903', 'en_proceso', current_date + 10);

INSERT INTO public.catalogo_procesos (
  id, codigo, nombre, prefijo_corrida, area_trabajo_codigo, activo, requiere_primera_pieza
) VALUES (
  '00000000-0000-4000-8000-0000000c2905', 'C29PROC', 'Corte C29', 'CCQ', NULL, true, false
);

INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_item, codigo_pieza, cantidad_solicitada, unidad_medida,
  operador_asignado_id
) VALUES
  ('00000000-0000-4000-8000-0000000c2906', '00000000-0000-4000-8000-0000000c2904',
   'IT01', 'IT01', 20, 'pieza', '00000000-0000-4000-8000-0000000c2901');

UPDATE public.metas_proceso_partida
SET nombre = 'Corte C29', meta_piezas = 20
WHERE partida_id = '00000000-0000-4000-8000-0000000c2906' AND secuencia = 1;

INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-0000000c2907', 'C29R1', 'Recurso C29', 'taller', true);
INSERT INTO public.capacidades_recurso_turno (recurso_id, turno, horas_capacidad)
VALUES ('00000000-0000-4000-8000-0000000c2907', 'matutino', 8);

INSERT INTO public.programacion_areas (
  id, orden_id, partida_id, recurso_id, fecha_programada, turno,
  horas_estimadas, secuencia, estado_planeacion, meta_proceso_id
) VALUES (
  '00000000-0000-4000-8000-0000000c2908', '00000000-0000-4000-8000-0000000c2904',
  '00000000-0000-4000-8000-0000000c2906', '00000000-0000-4000-8000-0000000c2907',
  current_date, 'matutino', 8, 1, 'en_proceso',
  (SELECT id FROM public.metas_proceso_partida
   WHERE partida_id = '00000000-0000-4000-8000-0000000c2906' AND secuencia = 1)
);

INSERT INTO public.corridas (id, orden_id, codigo, proceso_id, estado, cantidad_planificada, creado_por)
VALUES ('00000000-0000-4000-8000-0000000c2909', '00000000-0000-4000-8000-0000000c2904',
  'CC901', '00000000-0000-4000-8000-0000000c2905', 'EN_PROCESO', 20,
  '00000000-0000-4000-8000-0000000c2901');
INSERT INTO public.corrida_items (corrida_id, partida_id, codigo_item, cantidad) VALUES
  ('00000000-0000-4000-8000-0000000c2909', '00000000-0000-4000-8000-0000000c2906', 'IT01', 20);

INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id, fecha_inicio
) VALUES (
  '00000000-0000-4000-8000-0000000c2910', '00000000-0000-4000-8000-0000000c2904',
  '00000000-0000-4000-8000-0000000c2906', '00000000-0000-4000-8000-0000000c2908',
  '00000000-0000-4000-8000-0000000c2901', '00000000-0000-4000-8000-0000000c2909',
  -- Día completo anterior: el corte de jornada y el exceso declarado no
  -- dependen de la hora en que corra la prueba ni del descuento de comida.
  (((now() AT TIME ZONE 'America/Tijuana')::date - 1) + time '00:00')
    AT TIME ZONE 'America/Tijuana'
);

-- La sesión se pausa sola al cumplir la jornada de 8 h.
SELECT is((
  SELECT count(*)::integer FROM public.pausar_sesiones_jornada_excedida(
    '00000000-0000-4000-8000-0000000c2901')
), 1, 'La jornada pausa la sesión del lote');

-- El operador declara una hora real 9 h después del inicio: 1 h de exceso.
UPDATE public.sesiones_trabajo
SET fecha_fin_declarada = fecha_inicio + interval '9 hours'
WHERE id = '00000000-0000-4000-8000-0000000c2910';

-- 1. La justificación se admite desde la pausa pendiente.
SELECT lives_ok($$SELECT public.registrar_justificacion_cierre_sesion(
  '00000000-0000-4000-8000-0000000c2910',
  '00000000-0000-4000-8000-0000000c2901',
  '00000000-0000-4000-8000-0000000c2901',
  'Hora real declarada por ítem: IT01')$$,
  'El operador justifica el exceso desde la pausa por jornada');

-- 2. Queda una autorización JUSTIFICADA atada a la sesión.
SELECT is((
  SELECT estado FROM public.autorizaciones_hora_extra
  WHERE sesion_id = '00000000-0000-4000-8000-0000000c2910'
), 'JUSTIFICADA', 'La autorización queda JUSTIFICADA');

-- 3. La autorización cubre el exceso real del día.
SELECT ok((
  SELECT horas_autorizadas >= 0.99 AND horas_autorizadas <= 1.01
  FROM public.autorizaciones_hora_extra
  WHERE sesion_id = '00000000-0000-4000-8000-0000000c2910'
), 'La autorización cubre la hora de exceso declarada');

-- 4. La autorización se atribuye al operador que justificó.
SELECT is((
  SELECT autorizado_por FROM public.autorizaciones_hora_extra
  WHERE sesion_id = '00000000-0000-4000-8000-0000000c2910'
), '00000000-0000-4000-8000-0000000c2901'::uuid, 'La justificación es del operador');

-- 5. El administrador puede autorizar el mismo exceso y queda VIGENTE.
SELECT lives_ok($$SELECT public.registrar_justificacion_cierre_sesion(
  '00000000-0000-4000-8000-0000000c2910',
  '00000000-0000-4000-8000-0000000c2901',
  '00000000-0000-4000-8000-0000000c2902',
  'Cierre administrativo del lote pausado')$$,
  'El administrador autoriza el exceso de la misma sesión');

-- 6. La autorización pasa a VIGENTE y queda atribuida al administrador.
SELECT ok((
  SELECT estado = 'VIGENTE'
     AND autorizado_por = '00000000-0000-4000-8000-0000000c2902'
  FROM public.autorizaciones_hora_extra
  WHERE sesion_id = '00000000-0000-4000-8000-0000000c2910'
), 'La autorización administrativa es VIGENTE y del administrador');

-- 7. Sin exceso no se crea otra autorización: se devuelve NULL.
UPDATE public.sesiones_trabajo
SET fecha_fin_declarada = fecha_inicio + interval '2 hours'
WHERE id = '00000000-0000-4000-8000-0000000c2910';
SELECT is((
  SELECT autorizacion_id FROM public.registrar_justificacion_cierre_sesion(
    '00000000-0000-4000-8000-0000000c2910',
    '00000000-0000-4000-8000-0000000c2901',
    '00000000-0000-4000-8000-0000000c2901',
    'Sin exceso real en el día')
), NULL::uuid, 'Sin exceso no se crea autorización');

-- 8. Una pausa manual (sin pendiente de avance) no se puede justificar así.
INSERT INTO public.sesiones_trabajo (
  id, orden_id, partida_id, programacion_id, operador_id, corrida_id,
  fecha_inicio, estado_sesion, motivo_pausa, fecha_fin
) VALUES (
  '00000000-0000-4000-8000-0000000c2911', '00000000-0000-4000-8000-0000000c2904',
  '00000000-0000-4000-8000-0000000c2906', '00000000-0000-4000-8000-0000000c2908',
  '00000000-0000-4000-8000-0000000c2901', NULL,
  now() - interval '1 hour', 'pausada', 'material_pendiente', now()
);
SELECT throws_ok($$SELECT public.registrar_justificacion_cierre_sesion(
  '00000000-0000-4000-8000-0000000c2911',
  '00000000-0000-4000-8000-0000000c2901',
  '00000000-0000-4000-8000-0000000c2901',
  'Intento sobre una pausa manual')$$,
  'sesion_no_activa',
  'La pausa manual no se justifica con la RPC de cierre');

SELECT * FROM finish();
ROLLBACK;
