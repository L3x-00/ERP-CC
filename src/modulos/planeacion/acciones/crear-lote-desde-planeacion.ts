'use server';

import { z } from 'zod';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { nuevoCorrelationId } from '@/nucleo/auditoria/registrar-log';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

const esquema = z.object({
  ordenId: z.uuid('Orden inválida'),
  procesoNombre: z.string().trim().min(2).max(120),
  correlationId: z.uuid('ID de petición inválido').optional(),
  items: z.array(z.object({
    partidaId: z.uuid('Ítem inválido'),
    metaProcesoId: z.uuid('Operación inválida'),
    cantidad: z.number().positive('Cantidad inválida'),
    fecha: z.iso.date('Fecha inválida'),
    turno: z.enum(['matutino', 'vespertino', 'nocturno']),
    recursoId: z.uuid('Recurso inválido'),
    horas: z.number().positive('Horas inválidas').max(24),
  })).min(2, 'Selecciona al menos dos ítems').max(200),
}).strict();

export type LoteCreadoPlaneacion = {
  id: string;
  ordenId: string;
  codigo: string;
  items: number;
  yaAplicado: boolean;
};

/** Crea el lote sugerido y programa su primera operación en una transacción. */
export async function crearLoteDesdePlaneacionAccion(
  entrada: unknown,
): Promise<RespuestaAccion<LoteCreadoPlaneacion>> {
  const analisis = esquema.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (!(await can(usuario, 'gestionar_planeacion'))) {
    return { exito: false, error: 'No tienes permiso para programar lotes.' };
  }

  const correlationId = analisis.data.correlationId ?? nuevoCorrelationId();
  const admin = crearClienteSupabaseAdmin();
  try {
    const { data: proceso, error: errorProceso } = await admin
      .from('catalogo_procesos')
      .select('id')
      .eq('activo', true)
      .ilike('nombre', analisis.data.procesoNombre)
      .maybeSingle();
    if (errorProceso || !proceso) {
      return { exito: false, error: 'No se encontró el proceso del lote.' };
    }
    const { data, error } = await admin.rpc('crear_lote_y_programar_planeacion', {
      p_orden_id: analisis.data.ordenId,
      p_proceso_id: proceso.id,
      p_items: analisis.data.items.map((item) => ({
        partida_id: item.partidaId,
        meta_proceso_id: item.metaProcesoId,
        cantidad: item.cantidad,
        fecha: item.fecha,
        turno: item.turno,
        recurso_id: item.recursoId,
        horas: item.horas,
      })),
      p_actor_id: usuario.id,
      p_correlation_id: correlationId,
    });
    if (error) return { exito: false, error: error.message };

    const fila = (data ?? {}) as unknown as Record<string, unknown>;
    if (typeof fila.id !== 'string' || typeof fila.codigo !== 'string') {
      return { exito: false, error: 'Respuesta inválida al crear el lote' };
    }
    return {
      exito: true,
      datos: {
        id: fila.id,
        ordenId: analisis.data.ordenId,
        codigo: fila.codigo,
        items: Number(fila.items ?? analisis.data.items.length),
        yaAplicado: fila.ya_aplicado === true,
      },
    };
  } catch (error) {
    console.error('[PLANEACION] Error al crear lote:', error);
    return {
      exito: false,
      error: error instanceof Error ? error.message : 'No se pudo crear el lote',
    };
  }
}
