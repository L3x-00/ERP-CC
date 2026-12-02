import type { EstadoSiiOrden } from '@/modulos/ordenes/tipos/orden-sii';

/**
 * C19: la entrega total cierra la orden en SII (`estado_sii = 'CERRADA'`) y deja
 * pendiente el cierre administrativo (costo y margen) hasta que alguien lo
 * registra.
 *
 * Es la condición que gobierna el botón «Completar cierre administrativo» de la
 * ficha; se centraliza para que la cola de Órdenes y la ficha no diverjan al
 * decidir cuándo avisar.
 */
export function cierreAdministrativoPendiente(orden: {
  estadoSii: EstadoSiiOrden;
  cerradaAdminEn: string | null;
}): boolean {
  return orden.estadoSii === 'CERRADA' && orden.cerradaAdminEn === null;
}
