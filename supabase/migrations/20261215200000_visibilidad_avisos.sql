-- La misma política limita páginas, totales, cambios en vivo y lectura masiva.
create policy avisos_acceso_vigente on public.notificaciones_usuario
as restrictive for all to authenticated
using (
  usuario_id = (select auth.uid()) and
  case
    when tipo = 'mencion' then
      case when enlace ~ '^/(ordenes[?]ordenId|clientes[?]clienteId|pipeline[?]cotizacionId)=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then privado.puede_ver_entidad_comentario(
        case split_part(enlace,'?',1) when '/ordenes' then 'orden' when '/clientes' then 'cliente' else 'cotizacion' end,
        split_part(enlace,'=',2)::uuid)
      else false end
    when titulo ilike 'Promesa de pago%' then
      (select privado.es_admin()) or (select privado.usuario_tiene_permiso('registrar_pagos'))
      or (select privado.usuario_tiene_permiso('ver_finanzas'))
    when enlace like '/planeacion?%' then
      (select privado.es_admin()) or (select privado.usuario_tiene_permiso('gestionar_planeacion'))
    else (select privado.es_admin())
  end
)
with check (usuario_id = (select auth.uid()) and leida);
grant update (leida) on public.notificaciones_usuario to authenticated;
