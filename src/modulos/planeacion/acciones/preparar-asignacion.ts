'use server';

import { z } from 'zod';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import {
  filaAProgramacionAreaConOperacion,
  type ProgramacionArea,
} from '@/modulos/planeacion/tipos/indice';
import { obtenerAsignacionesPlaneacionServicio } from '@/modulos/planeacion/servicios/planeacion-servicio';

const esquema = z.object({
  partidaId: z.uuid('Partida inválida'),
  correlationId: z.uuid('ID de petición inválido').optional(),
}).strict();

/**
 * Prepara la programación de una orden asignada desde Producción y devuelve
 * la fila completa para abrir el modal en modo reprogramación.
 */
export async function prepararAsignacionAccion(
  entrada: unknown,
): Promise<RespuestaAccion<ProgramacionArea>> {
  const analisis = esquema.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (!(await can(usuario, 'gestionar_planeacion'))) {
    return { exito: false, error: 'No tienes permiso para programar la asignación.' };
  }

  const admin = crearClienteSupabaseAdmin();
  try {
    const asignaciones = await obtenerAsignacionesPlaneacionServicio(admin);
    const asignacion = asignaciones.get(analisis.data.partidaId);
    if (!asignacion) {
      return { exito: false, error: 'La partida ya no tiene una reserva de reasignación activa.' };
    }
    if (!asignacion.materializable) {
      return { exito: false, error: asignacion.motivo ?? 'La operación no se puede programar.' };
    }

    if (!asignacion.metaProcesoId) {
      return { exito: false, error: 'La operación asignada no tiene una meta válida.' };
    }
    if (!asignacion.programacionId) {
      const { error } = await admin.rpc('preparar_reclamo_operador', {
        p_reclamo_id: asignacion.reclamoId,
        p_operador_id: asignacion.operadorId,
      });
      if (error) return { exito: false, error: error.message };
    }

    const { data, error: errorFila } = await admin
      .from('programacion_areas')
      .select('*, metas_proceso_partida!programacion_areas_meta_proceso_id_fkey (nombre)')
      .eq('partida_id', asignacion.partidaId)
      .eq('meta_proceso_id', asignacion.metaProcesoId)
      .in('estado_planeacion', ['programada', 'en_preparacion', 'en_proceso', 'bloqueada'])
      .order('creado_en', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (errorFila || !data) {
      return { exito: false, error: 'No se pudo leer la programación creada.' };
    }
    return { exito: true, datos: filaAProgramacionAreaConOperacion(data) };
  } catch (error) {
    console.error('[PLANEACION] Error al preparar asignación:', error);
    return {
      exito: false,
      error: error instanceof Error ? error.message : 'No se pudo preparar la asignación',
    };
  }
}
