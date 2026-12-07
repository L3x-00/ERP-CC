/**
 * Condición espejo de `public.archivar_orden_al_entregar()`: un cliente exige
 * días de crédito válidos solo cuando su pago está marcado como crédito y la
 * cuenta por cobrar se activa al completar la entrega. Un cliente de contado
 * conserva `credito_habilitado = false` sin que eso sea un error.
 */
export type CreditoClienteEntrega = {
  condicionesPago: string | null;
  creditoHabilitado: boolean | null;
  diasCredito: number | null;
};

export function clienteCreditoSinDias(cliente: CreditoClienteEntrega): boolean {
  if ((cliente.condicionesPago ?? '').trim().toLowerCase() !== 'credito') return false;
  if (cliente.creditoHabilitado !== true) return true;
  const dias = cliente.diasCredito;
  return dias === null || !Number.isFinite(dias) || dias < 1 || dias > 365;
}
