BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(10);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000dba16001', 'dba16-admin@prueba.local'),
  ('00000000-0000-4000-8000-0000dba16002', 'dba16-op-viejo@prueba.local'),
  ('00000000-0000-4000-8000-0000dba16003', 'dba16-op-nuevo@prueba.local'),
  ('00000000-0000-4000-8000-0000dba16004', 'dba16-vendedor@prueba.local');
UPDATE public.usuarios SET rol = 'admin', activo = true, nombre_completo = 'Admin A4'
WHERE id = '00000000-0000-4000-8000-0000dba16001';
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador Viejo'
WHERE id = '00000000-0000-4000-8000-0000dba16002';
UPDATE public.usuarios SET rol = 'operador', activo = true, nombre_completo = 'Operador Nuevo'
WHERE id = '00000000-0000-4000-8000-0000dba16003';
UPDATE public.usuarios SET rol = 'vendedor', activo = true, nombre_completo = 'Vendedor A4'
WHERE id = '00000000-0000-4000-8000-0000dba16004';

INSERT INTO public.clientes (id, razon_social, nombre_comercial, estado)
VALUES ('00000000-0000-4000-8000-0000dba16005', 'Cliente DBA16 SA', 'DBA16', 'activo');
INSERT INTO public.ordenes_produccion (id, folio, cliente_id, estado, fecha_compromiso)
-- Sin programación, `reasignar_partida_operador` usa esta fecha como respaldo.
-- Si cae en domingo la jornada es 0 h y el reclamo falla con
-- `proceso_excede_jornada`; se recorre al lunes para no depender del calendario.
VALUES ('00000000-0000-4000-8000-0000dba16006', 'OP-993316', '00000000-0000-4000-8000-0000dba16005', 'en_proceso',
  current_date + 10 + CASE WHEN extract(isodow FROM current_date + 10) = 7 THEN 1 ELSE 0 END);
INSERT INTO public.partidas_orden_produccion (
  id, orden_id, codigo_pieza, descripcion, cantidad_solicitada, unidad_medida,
  procesos, operador_asignado_id
) VALUES (
  '00000000-0000-4000-8000-0000dba16007', '00000000-0000-4000-8000-0000dba16006',
  'DBA16-P1', 'Pieza a reasignar', 5, 'pieza', ARRAY['LASER_FIBRA'],
  '00000000-0000-4000-8000-0000dba16002');
INSERT INTO public.reclamos_proceso_operador (
  id, orden_id, partida_id, operador_id, fecha, turno, horas_estimadas, estado
) VALUES (
  '00000000-0000-4000-8000-0000dba16008', '00000000-0000-4000-8000-0000dba16006',
  '00000000-0000-4000-8000-0000dba16007', '00000000-0000-4000-8000-0000dba16002',
  date_trunc('week', current_date)::date + 7, 'matutino', 4, 'activo');

-- Las lecturas y los reintentos no modifican la orden ni el importe.
select privado.tarea_supervision('00000000-0000-4000-8000-0000dba16006','entrega=1','Entrega','Revisar',true)
from generate_series(1,2);
select is((select count(*) from public.notificaciones_usuario
  where usuario_id='00000000-0000-4000-8000-0000dba16001' and enlace like '%dba16006&entrega=1&resolver=1'),1::bigint,'Una sola tarea al repetir');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-0000dba16001';
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16006&entrega=1&resolver=1'),1::bigint,'Solo se ve la tarea propia');
update public.notificaciones_usuario set leida=true where enlace like '%dba16006&entrega=1&resolver=1';
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16006&entrega=1&resolver=1' and leida),1::bigint,'Leer no resuelve');
set local request.jwt.claim.sub='00000000-0000-4000-8000-0000dba16002';
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16006&entrega=1&resolver=1'),0::bigint,'El operador no accede a tareas de administración');
reset role;
select privado.tarea_supervision('00000000-0000-4000-8000-0000dba16006','entrega=1','Entrega','Revisar',false);
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16006&entrega=1&resolver=1'),0::bigint,'Resolver quita las tareas de todos');
insert into public.notificaciones_usuario(usuario_id,emisor_id,tipo,titulo,mensaje,enlace)
select '00000000-0000-4000-8000-0000dba16001','00000000-0000-4000-8000-0000dba16002',
  'alerta_sistema','Programar','Elegir turno','/planeacion?reclamoId=00000000-0000-4000-8000-0000dba16008'
from generate_series(1,2);
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16008' and not leida),1::bigint,'Una solicitud por reserva');
update public.reclamos_proceso_operador set estado='liberado' where id='00000000-0000-4000-8000-0000dba16008';
insert into public.notificaciones_usuario(usuario_id,emisor_id,tipo,titulo,mensaje,enlace)
values ('00000000-0000-4000-8000-0000dba16001','00000000-0000-4000-8000-0000dba16002',
  'alerta_sistema','Programar','Elegir turno','/planeacion?reclamoId=00000000-0000-4000-8000-0000dba16008');
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16008' and not leida),0::bigint,'Liberar impide avisos tardíos');
insert into public.cuentas_por_cobrar (id,orden_id,cliente_id,monto_total,saldo_pendiente,moneda,tipo_cambio_origen,estado,fecha_vencimiento,cobrable_desde)
values ('00000000-0000-4000-8000-0000dba16020','00000000-0000-4000-8000-0000dba16006',
  '00000000-0000-4000-8000-0000dba16005',100,100,'MXN',1,'pendiente',current_date + 30,now());
insert into public.promesas_pago(id,cuenta_id,fecha_prometida,monto,creado_por)
values ('00000000-0000-4000-8000-0000dba16021','00000000-0000-4000-8000-0000dba16020',
  (now() at time zone 'America/Tijuana')::date+1,100,'00000000-0000-4000-8000-0000dba16001');
select * from public.procesar_recordatorios_promesas(null);
select * from public.procesar_recordatorios_promesas(null);
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16021' and not leida
  and usuario_id='00000000-0000-4000-8000-0000dba16001'),1::bigint,'Dos barridos generan un solo aviso');
update public.cuentas_por_cobrar set saldo_pendiente=0,estado='pagado' where id='00000000-0000-4000-8000-0000dba16020';
select * from public.procesar_recordatorios_promesas(null);
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16021' and not leida),0::bigint,'Pagar retira el recordatorio');
select is((select count(*) from public.notificaciones_usuario where enlace like '%dba16020&resolver=1'),0::bigint,'Sin tarea de cobro después del pago');
select * from finish();
rollback;
