'use server';

import { z } from 'zod';
import { obtenerOperadorParaMutacion } from '@/nucleo/autenticacion/obtener-operador-sesion';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

export async function leerAvisoPiso(identidadEsperada: string, id: string): Promise<boolean> {
  if (!z.uuid().safeParse(id).success) return false;
  const operador = await obtenerOperadorParaMutacion('leer_aviso_piso', id);
  if (!operador || operador.id !== identidadEsperada) return false;
  const { data, error } = await crearClienteSupabaseAdmin().from('notificaciones_usuario')
    .update({ leida:true }).eq('usuario_id', operador.id).eq('id', id).eq('tipo','estado_orden')
    .like('enlace','/ordenes?ordenId=%&piso=%').select('id').maybeSingle();
  return !error && !!data;
}
