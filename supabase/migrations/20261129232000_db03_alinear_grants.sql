-- DB-03 — alinear ACLs de anon/authenticated con el estado local.
-- REVOKE ALL también elimina privilegios por columna; por eso se re-otorgan
-- explícitamente solo las 8 columnas legibles de public.usuarios.
REVOKE ALL ON TABLE public.clientes FROM anon, authenticated;
REVOKE ALL ON TABLE public.contador_folios FROM anon, authenticated;
REVOKE ALL ON TABLE public.cotizacion_lineas FROM anon, authenticated;
REVOKE ALL ON TABLE public.documentos_cliente FROM anon, authenticated;
REVOKE ALL ON TABLE public.intentos_login FROM anon, authenticated;
REVOKE ALL ON TABLE public.lotes_planeacion_correlation FROM anon, authenticated;
REVOKE ALL ON TABLE public.permisos_rol FROM anon, authenticated;
REVOKE ALL ON TABLE public.pipeline FROM anon, authenticated;
REVOKE ALL ON TABLE public.reasignaciones_correlation FROM anon, authenticated;
REVOKE ALL ON TABLE public.usuarios FROM anon, authenticated;
GRANT SELECT ON TABLE public.clientes TO authenticated;
GRANT SELECT ON TABLE public.cotizacion_lineas TO authenticated;
GRANT SELECT ON TABLE public.permisos_rol TO authenticated;
GRANT SELECT ON TABLE public.pipeline TO authenticated;
GRANT SELECT (id, email, nombre_completo, rol, activo, creado_en, actualizado_en, ultimo_login_at) ON TABLE public.usuarios TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
-- supabase_admin no es configurable desde el rol postgres en Supabase
-- (permission denied to change default privileges); se aplica solo si el rol
-- que ejecuta la migración tiene membership, y se reporta en el PR lo que
-- quede pendiente de aplicar desde el dashboard.
DO $db03$
BEGIN
  IF to_regrole('supabase_admin') IS NOT NULL
     AND pg_has_role(current_user, 'supabase_admin', 'USAGE') THEN
    ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
  END IF;
END $db03$;
