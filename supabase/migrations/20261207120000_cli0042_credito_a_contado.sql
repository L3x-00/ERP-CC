-- =============================================================================
-- Datos: CLI-0042 quedó marcado con pago a crédito sin días configurados.
--
-- `archivar_orden_al_entregar()` rechaza la entrega que completa una orden
-- cuando el cliente tiene `condiciones_pago = 'credito'` sin días válidos,
-- porque activaría una cuenta por cobrar sin vencimiento. El cliente opera de
-- contado: se corrige su condición y se deja el crédito apagado y sin plazo.
--
-- La coherencia de crédito (crédito habilitado con días entre 1 y 365) ya la
-- garantiza `clientes_credito_coherente`; aquí solo cambia la condición de pago.
-- Idempotente y acotada al folio: si el cliente ya tiene un crédito coherente
-- (con días válidos) no se toca, y tampoco se alteran otros clientes ni sus CxC.
-- =============================================================================

UPDATE public.clientes AS cliente
SET condiciones_pago = 'contado',
    credito_habilitado = false,
    dias_credito = 0
WHERE cliente.folio = 'CLI-0042'
  AND lower(btrim(coalesce(cliente.condiciones_pago, ''))) = 'credito'
  AND (
    cliente.credito_habilitado IS NOT TRUE
    OR cliente.dias_credito IS NULL
    OR cliente.dias_credito NOT BETWEEN 1 AND 365
  );
