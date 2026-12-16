-- La sesión PIN solo accede a través del servidor. No se publican datos de cartera.
create or replace function privado.avisar_piso(
  titular uuid, orden uuid, partida uuid, meta uuid, asunto text, detalle text
) returns void language sql security definer set search_path = '' as $$
  insert into public.notificaciones_usuario (usuario_id, tipo, titulo, mensaje, enlace)
  select u.id, 'estado_orden', asunto,
         left(left(coalesce(nullif(o.folio_sii, ''), o.folio,'Orden'),100) || ' · ' ||
           left(coalesce(p.codigo_pieza, 'Pieza'),100) || ' · ' || coalesce(detalle,'Revisa tu trabajo.'),500),
         '/ordenes?ordenId=' || o.id || '&piso=' || p.id || coalesce('&meta=' || meta, '')
  from public.usuarios u cross join public.ordenes_produccion o
  join public.partidas_orden_produccion p on p.orden_id = o.id
  where u.id = titular and u.activo and u.rol = 'operador' and o.id = orden and p.id = partida;
$$;
revoke all on function privado.avisar_piso(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;

create or replace function privado.avisar_reserva_piso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado <> 'activo' or new.programacion_id is not null then
    update public.notificaciones_usuario set leida=true,
      titulo=case when new.estado='liberado' then 'Reserva liberada' else 'Programación atendida' end,
      mensaje='La solicitud ya no está pendiente. Consulta el calendario para ver los cambios.'
    where tipo='alerta_sistema' and not leida and enlace='/planeacion?reclamoId=' || new.id;
  end if;
  if new.estado <> 'activo' then return new; end if;
  if tg_op = 'UPDATE' and old.estado = new.estado and
    (old.operador_id, old.fecha, old.turno, old.programacion_id, old.reasignacion_correlation_id)
      is not distinct from (new.operador_id, new.fecha, new.turno, new.programacion_id, new.reasignacion_correlation_id)
    then return new;
  end if;
  if new.reasignacion_correlation_id is not null or new.programacion_id is not null then
    perform privado.avisar_piso(new.operador_id,new.orden_id,new.partida_id,new.meta_proceso_id,
      case when new.reasignacion_correlation_id is not null then 'Te asignaron un trabajo' else 'Tu reserva está programada' end,
      to_char(new.fecha, 'DD/MM/YYYY') || ' · ' || new.turno);
  end if;
  return new;
end;
$$;
revoke all on function privado.avisar_reserva_piso() from public, anon, authenticated;
create trigger avisar_reserva_piso after insert or update on public.reclamos_proceso_operador
for each row execute function privado.avisar_reserva_piso();
