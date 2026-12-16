'use server';

import { crearClienteSupabaseServidor } from '@/nucleo/supabase/servidor';
import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { mensajeErrorComentarios, obtenerNotificacionesUsuario } from '@/modulos/comentarios/servicios/indice';
import type { NotificacionUsuario } from '@/modulos/comentarios/tipos/indice';
import { esquemaConsultaNotificaciones } from '@/modulos/comentarios/validaciones/indice';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

/** Consulta el centro de notificaciones del usuario autenticado. */
export async function obtenerNotificacionesAccion(
  entrada: unknown = {},
): Promise<RespuestaAccion<{ avisos: NotificacionUsuario[]; total: number; tareas: NotificacionUsuario[]; hasta: string }>> {
  const analisis = esquemaConsultaNotificaciones.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };

  const admin = crearClienteSupabaseAdmin();
  // SII-B8 F3: los recordatorios de promesas se materializan al abrir el centro
  // de notificaciones (idempotente; no bloquea si falla).
  try {
    await admin.rpc('procesar_recordatorios_promesas', { p_actor_id: null });
  } catch (error) {
    console.error('[COMENTARIOS] Recordatorios de promesas no procesados:', error);
  }

  try {
    const cliente = await crearClienteSupabaseServidor();
    const [avisos, total, ultimo, tareas] = await Promise.all([
      obtenerNotificacionesUsuario(cliente, usuario.id, analisis.data),
      cliente.from('notificaciones_usuario').select('id', { count: 'exact', head: true })
        .eq('usuario_id', usuario.id).eq('leida', false),
      cliente.from('notificaciones_usuario').select('creado_en').eq('usuario_id', usuario.id)
        .order('creado_en', { ascending: false }).limit(1),
      usuario.rol === 'admin' ? obtenerNotificacionesUsuario(cliente, usuario.id,
        { soloNoLeidas:false, limite:100 }, true) : [],
    ]);
    if (total.error || ultimo.error) throw total.error ?? ultimo.error;
    return { exito: true, datos: { avisos, tareas, total: total.count ?? 0, hasta: ultimo.data?.[0]?.creado_en ?? '' } };
  } catch (error) {
    console.error('[COMENTARIOS] Error al consultar notificaciones:', error);
    return { exito: false, error: mensajeErrorComentarios(error) };
  }
}
