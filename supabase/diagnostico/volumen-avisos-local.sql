-- Solo en una copia local. Toda la muestra se revierte, incluso sus índices de prueba.
begin;
set local statement_timeout='45s';
do $$
begin
  if not exists (select 1 from public.usuarios where activo and rol='admin') then
    raise exception 'Se requiere un administrador de prueba';
  end if;
end $$;
create temporary table muestra on commit drop as
  select id from public.usuarios where activo and rol='admin' order by id limit 1;
insert into public.notificaciones_usuario(usuario_id,tipo,titulo,mensaje,enlace,creado_en,leida)
select u.id,'estado_orden','Ejemplo','Muestra local',
  '/ordenes?ordenId=' || gen_random_uuid() || case when n%1000=0 then '&entrega=1&resolver=1' else '' end,
  now()-n*interval '1 second', n%1000<>0
from muestra u cross join generate_series(1,30000) n;

explain (analyze,buffers,timing off)
select id,titulo,mensaje from public.notificaciones_usuario
where usuario_id=(select id from muestra) and enlace like '%&resolver=1'
order by creado_en desc,id desc limit 100;
explain (analyze,buffers,timing off)
select id from public.notificaciones_usuario
where tipo='estado_orden' and enlace like '%&resolver=1' and enlace='/ordenes?ordenId=00000000-0000-4000-8000-000000000000&entrega=1&resolver=1';
rollback;
