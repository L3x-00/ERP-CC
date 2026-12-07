-- Piso absoluto de aprobación del exceso de estimado.
--
-- Regla: se pide supervisor cuando el tiempo declarado supera el doble del
-- estimado y, si el estimado es menor a una hora, además supera una hora de
-- exceso. El helper es la única fuente de verdad del trigger y de las RPC.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(11);

-- Estimados de una hora o más: manda la regla del doble.
SELECT ok(
  privado.requiere_aprobacion_exceso_estimado(2, 4.01),
  'Estimado de 2 h: 4.01 h exige aprobación');
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(2, 4),
  'Estimado de 2 h: justo el doble no exige aprobación');
SELECT ok(
  privado.requiere_aprobacion_exceso_estimado(1, 2.01),
  'Estimado de 1 h: 2.01 h exige aprobación');
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(1.5, 3),
  'Estimado de 1.5 h: justo el doble no exige aprobación');

-- Estimados cortos: el piso de una hora de exceso evita doblados normales.
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(0.25, 0.51),
  'Estimado de 0.25 h: doblar a 0.51 h no exige aprobación');
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(0.25, 1.25),
  'Estimado de 0.25 h: 1.25 h sigue sin exigir aprobación');
SELECT ok(
  privado.requiere_aprobacion_exceso_estimado(0.25, 1.26),
  'Estimado de 0.25 h: más de una hora de exceso exige aprobación');
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(0.99, 1.99),
  'Estimado de 0.99 h: el piso (1.99 h) manda sobre el doble');

-- Sin estimado válido la regla nunca aplica.
SELECT ok(
  NOT privado.requiere_aprobacion_exceso_estimado(0, 10)
  AND NOT privado.requiere_aprobacion_exceso_estimado(NULL, 10),
  'Sin estimado positivo no se exige aprobación');

-- El helper es interno: la aplicación no debe invocarlo directamente.
SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'privado.requiere_aprobacion_exceso_estimado(numeric,numeric)',
    'EXECUTE'
  ),
  'authenticated no puede ejecutar el helper');

-- Una solicitud creada con la regla vieja (solo el doble) ya no se aprueba:
-- con estimado de 0.25 h y 0.51 h declaradas falta el piso de una hora.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000a1e001', 'a1e-op@prueba.local'),
  ('00000000-0000-4000-8000-000000a1e002', 'a1e-sup@prueba.local');
UPDATE public.usuarios SET rol='operador', activo=true, nombre_completo='Operador A1E'
WHERE id='00000000-0000-4000-8000-000000a1e001';
UPDATE public.usuarios SET rol='gerente', activo=true, nombre_completo='Supervisor A1E'
WHERE id='00000000-0000-4000-8000-000000a1e002';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-000000a1e003','Cliente A1E SA','Cliente A1E','activo');
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
VALUES ('00000000-0000-4000-8000-000000a1e004','OP-994513','00000000-0000-4000-8000-000000a1e003','en_proceso',current_date+1);
INSERT INTO public.partidas_orden_produccion (id, orden_id, codigo_pieza, cantidad_solicitada, unidad_medida, procesos, operador_asignado_id)
VALUES ('00000000-0000-4000-8000-000000a1e005','00000000-0000-4000-8000-000000a1e004','A1E-01',1,'pieza',ARRAY['LASER_FIBRA'],'00000000-0000-4000-8000-000000a1e001');
INSERT INTO public.recursos_planeacion (id, codigo, nombre, area, activo)
VALUES ('00000000-0000-4000-8000-000000a1e006','A1E-R1','Recurso A1E','taller',true);
INSERT INTO public.programacion_areas (id, orden_id, partida_id, recurso_id, secuencia, estado_planeacion, fecha_programada, turno, horas_estimadas)
VALUES ('00000000-0000-4000-8000-000000a1e007','00000000-0000-4000-8000-000000a1e004','00000000-0000-4000-8000-000000a1e005','00000000-0000-4000-8000-000000a1e006',1,'en_proceso',current_date,'matutino',0.25);
INSERT INTO public.sesiones_trabajo (id, orden_id, partida_id, programacion_id, operador_id, fecha_inicio)
VALUES ('00000000-0000-4000-8000-000000a1e008','00000000-0000-4000-8000-000000a1e004','00000000-0000-4000-8000-000000a1e005','00000000-0000-4000-8000-000000a1e007','00000000-0000-4000-8000-000000a1e001', now() - interval '40 minutes');

INSERT INTO public.autorizaciones_hora_extra (
  id, orden_id, sesion_id, horas_autorizadas, motivo, autorizado_por, estado, tipo, horas_estimadas
) VALUES (
  '00000000-0000-4000-8000-000000a1e009',
  '00000000-0000-4000-8000-000000a1e004',
  '00000000-0000-4000-8000-000000a1e008',
  0.51,
  'Solicitud creada con la regla anterior',
  '00000000-0000-4000-8000-000000a1e001',
  'SOLICITADA_ESTIMADO',
  'EXCESO_ESTIMADO',
  0.25
);

SELECT throws_ok($$
  SELECT * FROM public.resolver_exceso_estimado(
    '00000000-0000-4000-8000-000000a1e009',
    true,
    '00000000-0000-4000-8000-000000a1e002'
  )
$$, '23514', 'aprobacion_supervisor_no_requerida',
  'Una solicitud que ya no alcanza el piso no se puede aprobar');

SELECT * FROM finish();
ROLLBACK;
