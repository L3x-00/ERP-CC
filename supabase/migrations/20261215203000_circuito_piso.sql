-- La decisión y sus avisos cambian juntos. Abrir o leer no autoriza nada.
create or replace function privado.tarea_supervision(orden uuid, clave text, asunto text, detalle text, vigente boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  destino text := '/ordenes?ordenId=' || orden || '&' || clave;
begin
  if not vigente then
    update public.notificaciones_usuario set leida = true, enlace = destino,
      titulo = 'Atendido · ' || asunto, mensaje = 'La solicitud ya fue atendida. Consulta la orden para ver su estado.'
    where tipo = 'estado_orden' and enlace like '%&resolver=1' and enlace = destino || '&resolver=1';
    return;
  end if;
  insert into public.notificaciones_usuario(usuario_id,tipo,titulo,mensaje,enlace)
  select u.id,'estado_orden',asunto,left(coalesce(nullif(o.folio_sii,''),o.folio,'Orden') || ' · ' || detalle,500),
         destino || '&resolver=1'
  from public.usuarios u cross join public.ordenes_produccion o
  where o.id = orden and u.activo and u.rol = 'admin'
  on conflict do nothing;
end;
$$;
revoke all on function privado.tarea_supervision(uuid,text,text,text,boolean) from public, anon, authenticated;

create or replace function privado.circuito_tiempo_piso() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ses public.sesiones_trabajo%rowtype;
  meta uuid;
  pendiente boolean;
begin
  if tg_op='UPDATE' and old.estado = new.estado then return new; end if;
  pendiente := new.estado in ('SOLICITADA','SOLICITADA_ESTIMADO');
  perform privado.tarea_supervision(new.orden_id, 'horas=' || new.id, 'Revisar tiempo',
    case when new.estado='SOLICITADA_ESTIMADO' then 'Revisa el tiempo sobre el estimado.' else 'Revisa la solicitud de horas extra.' end, pendiente);
  if new.estado not in ('VIGENTE','VIGENTE_ESTIMADO','RECHAZADA','REVOCADA') then return new; end if;
  select * into ses from public.sesiones_trabajo where id=new.sesion_id and orden_id=new.orden_id;
  if not found then return new; end if;
  select meta_proceso_id into meta from public.programacion_areas where id=ses.programacion_id;
  perform privado.avisar_piso(ses.operador_id,ses.orden_id,ses.partida_id,meta,
    case when new.estado in ('VIGENTE','VIGENTE_ESTIMADO') then 'Tiempo aprobado' else 'Revisa el tiempo solicitado' end,
    case when new.estado in ('VIGENTE','VIGENTE_ESTIMADO') then 'Revisa el avance antes de cerrar.'
      else 'No tienes autorización para ese tiempo. Corrige la captura o consulta al responsable.' end);
  return new;
end;
$$;
revoke all on function privado.circuito_tiempo_piso() from public, anon, authenticated;
create trigger circuito_tiempo_piso after insert or update of estado on public.autorizaciones_hora_extra
for each row execute function privado.circuito_tiempo_piso();

create or replace function privado.circuito_pausa_piso() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta uuid;
  administrativa boolean;
begin
  if new.estado_sesion <> 'pausada' and old.estado_sesion <> 'pausada' then return new; end if;
  select meta_proceso_id into meta from public.programacion_areas where id=new.programacion_id;
  administrativa := new.estado_sesion='pausada' and coalesce(new.motivo_pausa_codigo='PAUSA_ADMIN',false)
    and not new.sesion_invalida and not new.recurso_liberado;
  if administrativa or old.motivo_pausa_codigo='PAUSA_ADMIN' then
    perform privado.tarea_supervision(new.orden_id,'pausa=' || new.id,'Revisar pausa',
      'Autoriza la continuación cuando se haya resuelto el motivo de la pausa.',administrativa);
  end if;
  if new.sesion_invalida or new.recurso_liberado or new.estado_sesion <> 'pausada' then return new; end if;
  if administrativa and old.motivo_pausa_codigo is distinct from 'PAUSA_ADMIN' then
    perform privado.avisar_piso(new.operador_id,new.orden_id,new.partida_id,meta,
      'Trabajo en pausa','Espera la autorización de Planeación antes de continuar.');
  elsif old.motivo_pausa_codigo='PAUSA_ADMIN' and new.motivo_pausa_codigo is null then
    perform privado.avisar_piso(new.operador_id,new.orden_id,new.partida_id,meta,
      'Pausa autorizada','Revisa el saldo y confirma cuándo reanudas.');
  elsif new.pendiente_actualizacion_avance and not old.pendiente_actualizacion_avance then
    perform privado.avisar_piso(new.operador_id,new.orden_id,new.partida_id,meta,
      'Fin de jornada','Confirma tus piezas y el tiempo trabajado.');
  end if;
  return new;
end;
$$;
revoke all on function privado.circuito_pausa_piso() from public, anon, authenticated;
create trigger circuito_pausa_piso after update of estado_sesion,motivo_pausa_codigo,pendiente_actualizacion_avance,sesion_invalida,recurso_liberado
on public.sesiones_trabajo for each row execute function privado.circuito_pausa_piso();

create or replace function privado.circuito_plan_piso() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reserva public.reclamos_proceso_operador%rowtype;
begin
  if new.estado_planeacion not in ('programada','en_preparacion') then return new; end if;
  if tg_op='UPDATE' and (old.fecha_programada,old.turno,old.recurso_id,old.estado_planeacion)
    is not distinct from (new.fecha_programada,new.turno,new.recurso_id,new.estado_planeacion) then return new; end if;
  for reserva in select * from public.reclamos_proceso_operador r
    where r.estado='activo' and r.partida_id=new.partida_id and r.meta_proceso_id is not distinct from new.meta_proceso_id
  loop
    update public.notificaciones_usuario set leida=true, titulo='Programación atendida'
    where enlace='/planeacion?reclamoId=' || reserva.id and tipo='alerta_sistema' and not leida;
    -- La misma transacción va a enlazar el reclamo. Ese cambio envía la confirmación.
    if new.estado_planeacion='en_preparacion' and reserva.programacion_id is distinct from new.id then continue; end if;
    if tg_op='UPDATE' and old.estado_planeacion='programada' and new.estado_planeacion='en_preparacion' then continue; end if;
    perform privado.avisar_piso(reserva.operador_id,new.orden_id,new.partida_id,new.meta_proceso_id,
      'Horario confirmado',to_char(new.fecha_programada,'DD/MM/YYYY') || ' · ' || new.turno);
  end loop;
  return new;
end;
$$;
revoke all on function privado.circuito_plan_piso() from public, anon, authenticated;
create trigger circuito_plan_piso after insert or update of estado_planeacion,fecha_programada,turno,recurso_id on public.programacion_areas
for each row execute function privado.circuito_plan_piso();
-- El relevo no cambia la autoría del tiempo trabajado.
create or replace function privado.aviso_relevo_saliente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.operador_asignado_id is not null and old.operador_asignado_id is distinct from new.operador_asignado_id then
    perform privado.avisar_piso(old.operador_asignado_id,new.orden_id,new.id,null,
      'Cambió el responsable','Tu trabajo registrado se conserva. Revisa los trabajos que te quedan.');
  end if;
  return new;
end;
$$;
revoke all on function privado.aviso_relevo_saliente() from public, anon, authenticated;
create trigger aviso_relevo_saliente after update of operador_asignado_id on public.partidas_orden_produccion
for each row execute function privado.aviso_relevo_saliente();
