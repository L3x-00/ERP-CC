import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import type { AvisoPiso } from '../utilidades/tareas-piso';

/** Solo se llama con la identidad validada por la página de piso, nunca desde el cliente. */
export async function avisosPiso(admin: SupabaseClient<Database>, operadorId: string): Promise<AvisoPiso[] | null> {
  try {
    const { data, error } = await admin.from('notificaciones_usuario')
      .select('id, titulo, mensaje, leida, enlace').eq('usuario_id', operadorId)
      .eq('tipo','estado_orden').like('enlace','/ordenes?ordenId=%&piso=%')
      .order('leida').order('creado_en', { ascending:false }).order('id').limit(50);
    return error ? null : data;
  } catch { return null; }
}
