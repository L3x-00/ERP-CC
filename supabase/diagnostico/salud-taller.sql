-- Solo lectura. Tomar una instantánea antes de la jornada y otra al final.
-- El contador empieza de nuevo si se reinician las estadísticas del servidor.
begin read only;
set local statement_timeout='15s';
select datname,stats_reset from pg_stat_database where datname=current_database();
select relname as tabla, n_live_tup as filas_estimadas,n_dead_tup as versiones_antiguas,
  seq_scan,idx_scan,last_autovacuum,last_autoanalyze,pg_size_pretty(pg_total_relation_size(relid)) as espacio
from pg_stat_user_tables
where schemaname='public' and relname in ('notificaciones_usuario','sesiones_trabajo','ordenes_produccion',
  'partidas_orden_produccion','reclamos_proceso_operador','programacion_areas','cuentas_por_cobrar','promesas_pago')
order by n_dead_tup desc;

-- Un contador bajo por sí solo no justifica retirar un índice.
select s.relname,s.indexrelname,s.idx_scan,pg_size_pretty(pg_relation_size(s.indexrelid)) as espacio,
  i.indisvalid as valido,i.indisready as disponible
from pg_stat_user_indexes s join pg_index i on i.indexrelid=s.indexrelid
where s.schemaname='public' and (not i.indisvalid or not i.indisready or s.indexrelname in (
  'ux_avisos_tarea_abierta','ix_avisos_tareas_por_persona','ix_avisos_alerta_pendiente',
  'ix_sesiones_ultima_valida','ix_sesiones_operador_dia_taller'))
order by s.indexrelname;

-- Totales sin datos de personas. Investigar antes de corregir manualmente.
select count(*) filter(where estado='pagado' and saldo_pendiente<>0) as cobros_inconsistentes,
  count(*) filter(where estado in ('pendiente','parcial') and saldo_pendiente<=0) as cuentas_por_revisar
from public.cuentas_por_cobrar;
select count(*) as promesas_por_conciliar
from public.promesas_pago p join public.cuentas_por_cobrar c on c.id=p.cuenta_id
where p.estado in ('VIGENTE','VENCIDA') and c.estado in ('pagado','cancelado');
select count(*) as solicitudes_obsoletas from public.notificaciones_usuario n
where n.tipo='alerta_sistema' and not n.leida and n.enlace ~ '^/planeacion[?]reclamoId=[0-9a-f-]{36}$'
and not exists (select from public.reclamos_proceso_operador r
  where r.id::text=split_part(n.enlace,'=',2) and r.estado='activo' and r.programacion_id is null);
commit;
