begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(10);
select ok(not has_table_privilege('authenticated','public.preferencias_taller','UPDATE'),
  'Los cambios requieren la acción de administración');
select ok(not has_table_privilege('anon','public.preferencias_taller','SELECT'),
  'No hay lectura pública de las preferencias');
select ok(not has_function_privilege('authenticated','public.asignar_si_libre_op(uuid,uuid)','execute'),
  'No existe asignación directa desde navegador');
select ok(has_function_privilege('service_role','public.asignar_si_libre_op(uuid,uuid)','execute'),
  'El servidor puede confirmar una asignación libre');
select ok(not has_function_privilege('authenticated','public.procesar_recordatorios_promesas(uuid)','execute'),
  'Las promesas se procesan por servidor');
select is((select count(*) from public.preferencias_taller), 1::bigint, 'Una configuración por taller');
update public.preferencias_taller set anticipar=false where id;
select is(privado.anticipar_promesas(), false, 'Se puede apagar el aviso anticipado');
update public.preferencias_taller set anticipar=true, siguiente=false, plan=false where id;
select is(privado.anticipar_promesas(), true, 'El recordatorio no depende de las sugerencias del taller');
select ok(exists(select 1 from pg_trigger where tgrelid='public.ordenes_produccion'::regclass
  and tgname='pendientes_despacho' and tgenabled='O'), 'Seguimiento de entregas y cierre activo');
select ok(exists(select 1 from pg_trigger where tgrelid='public.cuentas_por_cobrar'::regclass
  and tgname='pendientes_cuenta' and tgenabled='O'), 'Seguimiento de saldos activo');
select * from finish();
rollback;
