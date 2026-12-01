import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import {
  filaALineaCotizacion,
  filaAOportunidad,
} from '@/modulos/pipeline/tipos/indice';
import type { LineaCotizacion, Oportunidad } from '@/modulos/pipeline/tipos/indice';

/** Oportunidad junto con sus líneas de cotización asociadas. */
export type OportunidadConLineas = {
  oportunidad: Oportunidad;
  lineas: LineaCotizacion[];
  /**
   * RFQ-17: orden de producción vinculada (una a lo sumo), para explicar por qué
   * una cotización aprobada es inmutable. Solo se carga cuando el consumidor la
   * pide (`conOrdenVinculada`): `undefined` si no se solicitó, `null` si no hay.
   */
  ordenVinculada?: { folio: string; estado: string } | null;
};

/**
 * Carga una oportunidad por id con sus líneas de cotización.
 *
 * Devuelve `null` tanto si la oportunidad no existe como si RLS la oculta al
 * usuario actual (indistinguibles a propósito: no se filtra su existencia).
 *
 * @param cliente Cliente Supabase (servidor o navegador).
 * @param id Identificador de la oportunidad.
 * @param opciones `conOrdenVinculada` agrega la orden que generó la cotización
 *   (una consulta extra, solo para vistas que la muestran).
 * @returns La oportunidad con sus líneas ordenadas, o `null` si no existe, RLS
 * la oculta o la consulta falla (el detalle queda en el log interno).
 */
export async function obtenerOportunidadPorId(
  cliente: SupabaseClient<Database>,
  id: string,
  opciones?: { conOrdenVinculada?: boolean },
): Promise<OportunidadConLineas | null> {
  try {
    const { data: fila, error } = await cliente
      .from('pipeline')
      .select('id, folio_op, folio_cnc, folio_rfq, estado_rfq, nombre_contacto, empresa, correo, telefono, cliente_id, contacto_id, vendedor_id, responsable_id, canal, fecha_solicitud, descripcion_general, moneda, condiciones_pago, prioridad, iva_porcentaje, etiquetas, es_orden_interna, po_cliente, fecha_requerida, horas_estimadas, notas, fecha_seguimiento, proximo_paso, proxima_accion_codigo, proxima_accion_texto, fecha_proxima_accion, responsable_proxima_accion_id, fecha_vencimiento_cotizacion, motivo_perdida, notas_perdida, fecha_ultimo_contacto, fecha_envio_cotizacion, canal_detalle, etapa, plazo_comercial, creado_en, actualizado_en')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      throw new Error(`Error al cargar la oportunidad: ${error.message}`);
    }
    if (!fila) {
      return null;
    }

    const { data: filasLineas, error: errorLineas } = await cliente
      .from('cotizacion_lineas')
      .select('id, pipeline_id, descripcion, cantidad, material, espesor, area, procesos, area_trabajo_codigo, estacion_codigo, es_externo, proveedor_externo, es_descuento, precio_unitario, orden, creado_en, calculo_tecnico')
      .eq('pipeline_id', id)
      .order('orden', { ascending: true });
    if (errorLineas) {
      throw new Error(`Error al cargar líneas de cotización: ${errorLineas.message}`);
    }

    if (opciones?.conOrdenVinculada) {
      const { data: filaOrden, error: errorOrden } = await cliente
        .from('ordenes_produccion')
        .select('folio, estado')
        .eq('cotizacion_id', id)
        .limit(1)
        .maybeSingle();
      if (errorOrden) {
        throw new Error(`Error al cargar la orden vinculada: ${errorOrden.message}`);
      }
      return {
        oportunidad: filaAOportunidad(fila),
        lineas: (filasLineas ?? []).map(filaALineaCotizacion),
        ordenVinculada: filaOrden ? { folio: filaOrden.folio, estado: filaOrden.estado } : null,
      };
    }

    return {
      oportunidad: filaAOportunidad(fila),
      lineas: (filasLineas ?? []).map(filaALineaCotizacion),
    };
  } catch (error) {
    console.error('[PIPELINE] Fallo al cargar oportunidad por id:', error);
    return null;
  }
}
