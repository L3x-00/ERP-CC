-- La preferencia solo se aplica al aviso anticipado, nunca al cálculo del saldo.
create function privado.anticipar_promesas() returns boolean
language sql stable set search_path = '' as $$ select true $$;
revoke all on function privado.anticipar_promesas() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.procesar_recordatorios_promesas(
  p_actor_id uuid DEFAULT NULL
)
RETURNS TABLE (
  cumplidas integer,
  vencidas integer,
  recordatorios_previos integer,
  recordatorios_vencidas integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_hoy date := (now() AT TIME ZONE 'America/Tijuana')::date;
  v_cumplidas integer := 0;
  v_vencidas integer := 0;
  v_previos integer := 0;
  v_vencidas_notificadas integer := 0;
BEGIN
  IF p_actor_id IS NOT NULL
     AND NOT privado.actor_con_permiso(p_actor_id, 'registrar_pagos')
     AND NOT privado.actor_con_permiso(p_actor_id, 'ver_finanzas') THEN
    RAISE EXCEPTION 'sin_permiso_promesas' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- CUMPLIDA automática: la AR quedó pagada.
  UPDATE public.promesas_pago AS promesa
  SET estado = 'CUMPLIDA'
  FROM public.cuentas_por_cobrar AS cuenta
  WHERE promesa.cuenta_id = cuenta.id
    AND promesa.estado IN ('VIGENTE', 'VENCIDA')
    AND cuenta.estado = 'pagado';
  GET DIAGNOSTICS v_cumplidas = ROW_COUNT;

  -- Recordatorio 2 días antes (una vez por promesa y destinatario).
  WITH objetivo AS (
    UPDATE public.promesas_pago
    SET recordatorio_previo_en = now()
    WHERE estado = 'VIGENTE'
      AND EXISTS (SELECT 1 FROM public.cuentas_por_cobrar c
        WHERE c.id=promesas_pago.cuenta_id AND c.estado IN ('pendiente','parcial')
          AND c.anulada_en IS NULL AND c.saldo_pendiente>0)
      AND (select privado.anticipar_promesas())
      AND recordatorio_previo_en IS NULL
      AND fecha_prometida >= v_hoy
      AND fecha_prometida <= v_hoy + 2
    RETURNING id, cuenta_id, fecha_prometida, monto, creado_por
  ), destinos AS (
    SELECT objetivo.id, objetivo.cuenta_id, objetivo.fecha_prometida, objetivo.monto,
           cuenta.orden_id, cuenta.referencia_interna,
           coalesce(
             nullif(btrim(cliente.nombre_comercial), ''),
             cliente.razon_social,
             'Cliente'
           ) AS cliente_nombre,
           destino.usuario_id
    FROM objetivo
    JOIN public.cuentas_por_cobrar AS cuenta ON cuenta.id = objetivo.cuenta_id
    JOIN public.clientes AS cliente ON cliente.id = cuenta.cliente_id
    CROSS JOIN LATERAL (
      SELECT u.id AS usuario_id FROM public.usuarios u
      WHERE u.id=objetivo.creado_por AND u.activo AND
        (privado.actor_con_permiso(u.id,'registrar_pagos') OR privado.actor_con_permiso(u.id,'ver_finanzas'))
      UNION
      SELECT usuario.id
      FROM public.usuarios AS usuario
      JOIN public.permisos_rol AS permiso ON permiso.rol = usuario.rol
      WHERE usuario.activo AND permiso.permiso = 'registrar_pagos'
    ) AS destino
  )
  INSERT INTO public.notificaciones_usuario (usuario_id, tipo, titulo, mensaje, enlace)
  SELECT destino.usuario_id, 'alerta_sistema', 'Promesa de pago por vencer',
    left('La promesa de $' || round(destino.monto, 2)::text
      || ' vence el ' || to_char(destino.fecha_prometida, 'DD/MM/YYYY')
      || ' (cuenta ' || destino.referencia_interna
      || ' · ' || destino.cliente_nombre || ').',500),
    '/ordenes?ordenId=' || destino.orden_id::text || '&cuentaId=' || destino.cuenta_id::text || '&promesa=' || destino.id::text
  FROM destinos AS destino;
  GET DIAGNOSTICS v_previos = ROW_COUNT;

  -- Vencidas: transición única (la bandera evita re-notificar).
  WITH objetivo AS (
    UPDATE public.promesas_pago
    SET estado = 'VENCIDA', recordatorio_vencida_en = now()
    WHERE estado = 'VIGENTE'
      AND EXISTS (SELECT 1 FROM public.cuentas_por_cobrar c
        WHERE c.id=promesas_pago.cuenta_id AND c.estado IN ('pendiente','parcial')
          AND c.anulada_en IS NULL AND c.saldo_pendiente>0)
      AND fecha_prometida < v_hoy
    RETURNING id, cuenta_id, fecha_prometida, monto, creado_por
  ), destinos AS (
    SELECT objetivo.id, objetivo.cuenta_id, objetivo.fecha_prometida, objetivo.monto,
           cuenta.orden_id, cuenta.referencia_interna,
           coalesce(
             nullif(btrim(cliente.nombre_comercial), ''),
             cliente.razon_social,
             'Cliente'
           ) AS cliente_nombre,
           destino.usuario_id
    FROM objetivo
    JOIN public.cuentas_por_cobrar AS cuenta ON cuenta.id = objetivo.cuenta_id
    JOIN public.clientes AS cliente ON cliente.id = cuenta.cliente_id
    CROSS JOIN LATERAL (
      SELECT u.id AS usuario_id FROM public.usuarios u
      WHERE u.id=objetivo.creado_por AND u.activo AND
        (privado.actor_con_permiso(u.id,'registrar_pagos') OR privado.actor_con_permiso(u.id,'ver_finanzas'))
      UNION
      SELECT usuario.id
      FROM public.usuarios AS usuario
      JOIN public.permisos_rol AS permiso ON permiso.rol = usuario.rol
      WHERE usuario.activo AND permiso.permiso = 'registrar_pagos'
    ) AS destino
  )
  INSERT INTO public.notificaciones_usuario (usuario_id, tipo, titulo, mensaje, enlace)
  SELECT destino.usuario_id, 'alerta_sistema', 'Promesa de pago vencida',
    left('La promesa de $' || round(destino.monto, 2)::text
      || ' venció el ' || to_char(destino.fecha_prometida, 'DD/MM/YYYY')
      || '. La cuenta ' || destino.referencia_interna
      || ' de ' || destino.cliente_nombre || ' sigue con saldo.',500),
    '/ordenes?ordenId=' || destino.orden_id::text || '&cuentaId=' || destino.cuenta_id::text || '&promesa=' || destino.id::text
  FROM destinos AS destino;
  GET DIAGNOSTICS v_vencidas_notificadas = ROW_COUNT;

  SELECT count(*)::integer INTO v_vencidas
  FROM public.promesas_pago AS promesa
  WHERE promesa.estado = 'VENCIDA';

  RETURN QUERY SELECT v_cumplidas, v_vencidas, v_previos, v_vencidas_notificadas;
END;
$function$;

COMMENT ON FUNCTION public.procesar_recordatorios_promesas(uuid) IS
  'SII-B8 F3: marca promesas cumplidas/vencidas y genera recordatorios internos idempotentes (2 dias antes y al vencer) con el hoy de America/Tijuana (AUD-12). Solo service_role.';

REVOKE ALL ON FUNCTION public.procesar_recordatorios_promesas(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.procesar_recordatorios_promesas(uuid) TO service_role;

-- Los pasos posteriores no generan remisiones ni movimientos de dinero.
create function privado.pendientes_despacho() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.estado_sii,new.cerrada_admin_en) is not distinct from
    (old.estado_sii,old.cerrada_admin_en) then return new; end if;
  perform privado.tarea_supervision(new.id,'entrega=1','Revisar entrega',
    'Comprueba las cantidades disponibles para entregar.',new.estado_sii='PRODUCCION_COMPLETADA');
  perform privado.tarea_supervision(new.id,'cierre=1','Completar cierre administrativo',
    'Revisa costos y margen antes de cerrar.',new.estado_sii='CERRADA' and new.cerrada_admin_en is null);
  return new;
end;
$$;
revoke all on function privado.pendientes_despacho() from public,anon,authenticated;
create trigger pendientes_despacho after update of estado_sii,cerrada_admin_en on public.ordenes_produccion
for each row execute function privado.pendientes_despacho();

create function privado.pendientes_cuenta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.tarea_supervision(new.orden_id,'cuentaId=' || new.id,'Revisar cobro',
    'La cuenta ' || new.referencia_interna || ' tiene saldo. Revisa los pagos antes de registrar otro.',
    new.estado in ('pendiente','parcial') and new.cobrable_desde is not null
    and new.saldo_pendiente > 0 and new.anulada_en is null);
  return new;
end;
$$;
revoke all on function privado.pendientes_cuenta() from public,anon,authenticated;
create trigger pendientes_cuenta after insert or update of estado,saldo_pendiente,cobrable_desde,anulada_en
on public.cuentas_por_cobrar for each row execute function privado.pendientes_cuenta();
