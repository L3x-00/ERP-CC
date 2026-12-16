'use server';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { nuevoCorrelationId, registrarLog } from '@/nucleo/auditoria/registrar-log';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';

/**
 * PLAN-1: fija el responsable de la partida desde Planeación. `operadorId` null
 * significa «quien sea reclame» y deja la columna sin asignar.
 */
export async function asignarResponsablePlaneacionAccion(entrada: {
  partidaId: string;
  soloSiLibre?: boolean;
  operadorId: string | null;
}): Promise<RespuestaAccion<{ partidaId: string; operadorId: string | null }>> {
  const correlationId = nuevoCorrelationId();
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (!(await can(usuario, 'gestionar_planeacion'))) {
    return { exito: false, error: 'Sin permiso para asignar responsables desde Planeación' };
  }

  const { error } = await crearClienteSupabaseAdmin()
    .rpc(entrada.soloSiLibre ? 'asignar_si_libre_op' : 'asignar_operador_a_partida_op', {
      p_partida_id: entrada.partidaId,
      p_operador_id: entrada.operadorId,
    });
  if (error) {
    const mensajes: Record<string, string> = {
      responsable_cambio: 'Ya se asignó esta pieza. Revisa el responsable en el calendario.',
      partida_con_sesion_activa: 'El operador debe registrar el avance y cerrar la sesión o pausa antes del relevo.',
      operacion_ya_reclamada: 'La operación tiene una reserva. Usa «Reasignar» en Producción para transferirla junto con la partida.',
      operador_area_no_asignada: 'Selecciona un operador habilitado para el área de esta partida.',
      operador_no_activo: 'El operador ya no está activo. Elige otro responsable.',
      orden_no_asignable: 'La orden ya está completa o cancelada. Actualiza el calendario.',
    };
    return { exito: false, error: mensajes[error.message] ?? 'Actualiza el calendario y comprueba la asignación de la partida.' };
  }

  await registrarLog(usuario, 'asignar_responsable_planeacion', 'planeacion', entrada.partidaId, {
    operadorId: entrada.operadorId,
  }, correlationId);
  return {
    exito: true,
    datos: { partidaId: entrada.partidaId, operadorId: entrada.operadorId },
  };
}
