-- La vista previa nunca debe reemplazar a alguien que recibió la partida en paralelo.
create function public.asignar_si_libre_op(p_partida_id uuid, p_operador_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.partidas_orden_produccion
    where id = p_partida_id and operador_asignado_id is null for update;
  if not found or p_operador_id is null then raise exception 'responsable_cambio'; end if;
  perform public.asignar_operador_a_partida_op(p_partida_id, p_operador_id);
  perform privado.avisar_piso(p_operador_id, p.orden_id, p.id, null,
    'Tienes trabajo programado', 'Revisa el horario y las piezas antes de empezar.')
    from public.partidas_orden_produccion p where p.id = p_partida_id;
end;
$$;
revoke all on function public.asignar_si_libre_op(uuid,uuid) from public,anon,authenticated;
grant execute on function public.asignar_si_libre_op(uuid,uuid) to service_role;
