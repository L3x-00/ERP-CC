'use server';

import { esquemaConsultaComentarios } from '../validaciones/comentarios';
import { crearClienteSupabaseServidor } from '@/nucleo/supabase/servidor';
import { usuarioPuedeVerEntidadComentario } from '../servicios/comentarios-servicio';
import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { mensajeErrorComentarios, obtenerUsuariosMencionables } from '@/modulos/comentarios/servicios/indice';
import type { MencionUsuario } from '@/modulos/comentarios/tipos/indice';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

/** Lista nombres activos para el autocompletado, sin devolver PIN ni correo. */
export async function obtenerUsuariosMencionablesAccion(entrada: unknown): Promise<RespuestaAccion<MencionUsuario[]>> {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  try {
    const parsed = esquemaConsultaComentarios.safeParse(entrada);
    if (!parsed.success || !await usuarioPuedeVerEntidadComentario(await crearClienteSupabaseServidor(), usuario,
      parsed.data.entidadTipo, parsed.data.entidadId)) return { exito: false, error: 'No tienes acceso a este hilo.' };
    return { exito: true, datos: await obtenerUsuariosMencionables(crearClienteSupabaseAdmin(), parsed.data) };
  } catch (error) {
    console.error('[COMENTARIOS] Error al consultar usuarios mencionables:', error);
    return { exito: false, error: mensajeErrorComentarios(error) };
  }
}
