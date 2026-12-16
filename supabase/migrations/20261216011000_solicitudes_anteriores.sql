-- Archivar las solicitudes anteriores que ya no se pueden atender, sin borrar su historial.
-- No tocar avisos de inicio, que contienen además el identificador de orden.
set local lock_timeout='5s';
update public.notificaciones_usuario n
set leida=true, titulo='Solicitud anterior', mensaje='Esta reserva ya no necesita programación. Revisa el calendario.'
where n.tipo='alerta_sistema' and not n.leida
  and n.enlace ~ '^/planeacion[?]reclamoId=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  and not exists (
    select from public.reclamos_proceso_operador r
    where r.id::text=split_part(n.enlace,'=',2) and r.estado='activo' and r.programacion_id is null
  );
