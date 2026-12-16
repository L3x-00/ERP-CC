-- T3. Una sola tarea abierta por persona y asunto. Al resolver se conserva el historial.
-- El orden de las claves permite cerrar para todos los destinatarios por enlace.
set local lock_timeout = '5s';
create unique index ux_avisos_tarea_abierta
  on public.notificaciones_usuario (enlace,usuario_id)
  where tipo='estado_orden' and enlace like '%&resolver=1';
create index ix_avisos_tareas_por_persona
  on public.notificaciones_usuario (usuario_id,creado_en desc,id desc)
  where enlace like '%&resolver=1';
create index ix_avisos_alerta_pendiente
  on public.notificaciones_usuario (enlace,usuario_id)
  where tipo='alerta_sistema' and not leida;

-- Vigencia de una pausa y del último relevo sin tener que ordenar sesiones históricas.
create index ix_sesiones_ultima_valida
  on public.sesiones_trabajo (programacion_id,creado_en desc,id desc)
  where not sesion_invalida;
-- El control de jornada usa la fecha local de la fábrica, incluso de madrugada UTC.
create index ix_sesiones_operador_dia_taller
  on public.sesiones_trabajo (operador_id, ((fecha_inicio at time zone 'America/Tijuana')::date))
  include (horas_netas) where estado_sesion in ('pausada','finalizada');

-- Las solicitudes se envían tras registrar el reclamo. Serializar también el reintento
-- con su programación o liberación para que un aviso tardío no lo vuelva a abrir.
create function privado.solicitud_planeacion_vigente() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  reserva public.reclamos_proceso_operador%rowtype;
begin
  select * into reserva from public.reclamos_proceso_operador
    where id=split_part(new.enlace,'=',2)::uuid for update;
  if not found or reserva.estado<>'activo' or reserva.programacion_id is not null
    or reserva.operador_id is distinct from new.emisor_id then return null; end if;
  if exists (select from public.notificaciones_usuario n where n.tipo='alerta_sistema'
    and n.usuario_id=new.usuario_id and n.enlace=new.enlace and not n.leida) then return null; end if;
  return new;
end;
$$;
revoke all on function privado.solicitud_planeacion_vigente() from public,anon,authenticated;
create trigger solicitud_planeacion_vigente before insert on public.notificaciones_usuario
for each row when (new.tipo='alerta_sistema' and new.enlace ~ '^/planeacion[?]reclamoId=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
execute function privado.solicitud_planeacion_vigente();

-- La promesa puede pasar a vencida, cumplida o cancelada sin que nadie abra la bandeja.
-- La clave de la cuenta permanece en el enlace. Se preserva el prefijo de la política.
create function privado.cerrar_aviso_promesa() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  destino text;
begin
  select '/ordenes?ordenId=' || c.orden_id || '&cuentaId=' || c.id || '&promesa=' || new.id
    into destino from public.cuentas_por_cobrar c where c.id=new.cuenta_id;
  update public.notificaciones_usuario set leida=true,
    titulo=case new.estado when 'CUMPLIDA' then 'Promesa de pago cumplida'
      when 'CANCELADA' then 'Promesa de pago cancelada' else 'Promesa de pago actualizada' end,
    mensaje='El estado de la promesa cambió. Consulta el historial de la cuenta.'
  where tipo='alerta_sistema' and enlace=destino and not leida
    -- El AFTER puede correr después del INSERT del mismo WITH. Conservar el aviso nuevo.
    and (new.estado <> 'VENCIDA' or titulo='Promesa de pago por vencer');
  return new;
end;
$$;
revoke all on function privado.cerrar_aviso_promesa() from public,anon,authenticated;
create trigger cerrar_aviso_promesa after update of estado on public.promesas_pago
for each row when (new.estado is distinct from old.estado)
execute function privado.cerrar_aviso_promesa();

notify pgrst,'reload schema';
