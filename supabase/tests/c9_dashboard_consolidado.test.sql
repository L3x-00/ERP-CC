-- Tanda C — RPC consolidada del dashboard.
-- Verifica que cada sección devuelta sea idéntica a su RPC individual, que el
-- costo TI siga siendo opcional, que la función no exponga secciones no
-- pedidas y que solo `service_role` pueda ejecutarla.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT plan(13);

-- Fixtures -------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000c0001', 'c-consolidado-admin@prueba.local'),
  ('00000000-0000-4000-8000-0000000c0002', 'c-consolidado-vend@prueba.local');

UPDATE public.usuarios
SET nombre_completo = 'Admin Consolidado C', rol = 'admin', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c0001';

UPDATE public.usuarios
SET nombre_completo = 'Vendedor Consolidado C', rol = 'vendedor', activo = true
WHERE id = '00000000-0000-4000-8000-0000000c0002';

INSERT INTO public.clientes (id, nombre_comercial, razon_social, estado)
VALUES ('00000000-0000-4000-8000-0000000c0010', 'Cliente C', 'Cliente C SA', 'activo');

INSERT INTO public.ordenes_produccion
  (id, folio, cliente_id, estado, es_interna, fecha_compromiso, creado_en)
VALUES
  ('00000000-0000-4000-8000-0000000c0020', 'OP-990001',
   '00000000-0000-4000-8000-0000000c0010', 'completada', true,
   '2001-01-20T00:00:00Z', '2001-01-05T00:00:00Z');

-- CxC vencida: alimenta cobranza, aging y el indicador no cero del contador.
INSERT INTO public.cuentas_por_cobrar
  (id, orden_id, cliente_id, monto_total, saldo_pendiente, moneda,
   tipo_cambio_origen, estado, fecha_vencimiento, cobrable_desde, creado_en)
VALUES
  ('00000000-0000-4000-8000-0000000c0030', '00000000-0000-4000-8000-0000000c0020',
   '00000000-0000-4000-8000-0000000c0010', 1000, 1000, 'MXN', 1, 'pendiente',
   '2001-01-15T00:00:00Z', '2001-01-05T00:00:00Z', '2001-01-05T00:00:00Z');

-- Cobro del periodo: alimenta el flujo de caja.
INSERT INTO public.pagos_ar
  (ar_id, folio_recibo, solicitud_id, monto_pagado, moneda_pago,
   tipo_cambio_pago, monto_aplicado_ar, monto_sobrepago_ar, metodo_pago,
   creado_por, creado_en)
VALUES
  ('00000000-0000-4000-8000-0000000c0030', 'REC-000001',
   '00000000-0000-4000-8000-0000000c0031', 200, 'MXN', 1, 200, 0,
   'transferencia', '00000000-0000-4000-8000-0000000c0001',
   '2001-01-10T00:00:00Z');

-- Gasto pendiente y vencido: alimenta CxP, salidas y costo de TI.
INSERT INTO public.gastos
  (folio, orden_id, categoria, descripcion, monto_subtotal, monto_iva,
   monto_total, moneda, tipo_cambio, estado_pago, fecha_vencimiento,
   fecha_gasto, creado_por, creado_en)
VALUES
  ('GTO-990001', '00000000-0000-4000-8000-0000000c0020', 'maquila_externa',
   'Servicio C', 500, 80, 580, 'MXN', 1, 'pendiente', '2001-01-15T00:00:00Z',
   '2001-01-15T00:00:00Z', '00000000-0000-4000-8000-0000000c0001',
   '2001-01-15T00:00:00Z');

-- 1-5. Cada sección es idéntica a su RPC individual. ---------------------------
SELECT is(
  public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
    ARRAY['ejecutivas']
  ) -> 'ejecutivas',
  public.obtener_metricas_dashboard_ejecutivo(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z'
  ),
  'La sección ejecutiva es igual a su RPC individual'
);

SELECT is(
  public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
    ARRAY['costoTi']
  ) -> 'costoTi',
  public.obtener_costo_ti_periodo(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z'
  ),
  'La sección de costo TI es igual a su RPC individual'
);

SELECT is(
  public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
    ARRAY['equipo']
  ) -> 'equipo',
  public.obtener_metricas_pipeline_equipo(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z'
  ),
  'La sección de equipo es igual a su RPC individual'
);

SELECT is(
  public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
    ARRAY['contador']
  ) -> 'contador',
  public.obtener_metricas_contador(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z'
  ),
  'La sección de contador es igual a su RPC individual'
);

SELECT is(
  public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z',
    '00000000-0000-4000-8000-0000000c0002', ARRAY['vendedor']
  ) -> 'vendedor',
  public.obtener_metricas_vendedor(
    '00000000-0000-4000-8000-0000000c0002',
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z'
  ),
  'La sección de vendedor es igual a su RPC individual'
);

-- 6. El fixture de contador no es cero. ---------------------------------------
SELECT is(
  (public.obtener_dashboard_consolidado(
    '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
    ARRAY['contador']
  ) #>> '{contador,actual,cobranza,arVencidoMxn}')::numeric,
  1000::numeric,
  'La CxC vencida del fixture llega a la sección del contador'
);

-- 7. Solo se devuelven las secciones pedidas. ---------------------------------
SELECT is(
  (SELECT array_agg(clave ORDER BY clave)
     FROM jsonb_object_keys(public.obtener_dashboard_consolidado(
       '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
       ARRAY['ejecutivas', 'costoTi']
     )) AS clave),
  ARRAY['costoTi', 'ejecutivas'],
  'El JSON solo incluye las secciones solicitadas'
);

-- 8-10. Validación de parámetros. ---------------------------------------------
SELECT throws_ok(
  $$SELECT public.obtener_dashboard_consolidado(
      '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL, ARRAY[]::text[])$$,
  '23514',
  'secciones_dashboard_invalidas',
  'Un arreglo vacío de secciones se rechaza'
);

SELECT throws_ok(
  $$SELECT public.obtener_dashboard_consolidado(
      '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL, ARRAY['finanzas'])$$,
  '23514',
  'secciones_dashboard_invalidas',
  'Una sección fuera del whitelist se rechaza'
);

SELECT throws_ok(
  $$SELECT public.obtener_dashboard_consolidado(
      '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL, ARRAY['vendedor'])$$,
  '23514',
  'usuario_vendedor_requerido',
  'La sección de vendedor exige usuario'
);

-- 11. Definición endurecida. --------------------------------------------------
SELECT ok(
  (SELECT prosecdef AND proconfig = ARRAY['search_path=""']
     FROM pg_proc
    WHERE oid = 'public.obtener_dashboard_consolidado(timestamptz,timestamptz,uuid,text[])'::regprocedure),
  'La RPC es SECURITY DEFINER con search_path vacío'
);

-- 12. Privilegios: solo el servidor. -----------------------------------------
SELECT ok(
  has_function_privilege('service_role',
    'public.obtener_dashboard_consolidado(timestamptz,timestamptz,uuid,text[])', 'EXECUTE')
  AND NOT has_function_privilege('authenticated',
    'public.obtener_dashboard_consolidado(timestamptz,timestamptz,uuid,text[])', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.obtener_dashboard_consolidado(timestamptz,timestamptz,uuid,text[])', 'EXECUTE'),
  'Solo service_role puede ejecutar la RPC consolidada'
);

-- 13. Llamada real con el rol del servidor. -----------------------------------
SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$SELECT public.obtener_dashboard_consolidado(
      '2001-01-01T00:00:00Z', '2001-02-01T00:00:00Z', NULL,
      ARRAY['ejecutivas', 'costoTi', 'equipo', 'contador'])$$,
  'service_role ejecuta la RPC consolidada con las cuatro secciones'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
