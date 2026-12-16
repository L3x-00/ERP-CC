import 'server-only';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { z } from 'zod';

export const campos = 'plan,responsable,siguiente,anticipar,version';
export const esquemaTaller = z.object({
  plan:z.boolean(), responsable:z.boolean(), siguiente:z.boolean(), anticipar:z.boolean(),
  version:z.number().int().positive().max(2147483646),
}).strict();
export type PreferenciasTaller = z.infer<typeof esquemaTaller>;

/** Solo controles opcionales. Un fallo de lectura deja operativo el flujo manual. */
export async function preferenciasTaller(): Promise<PreferenciasTaller | null> {
  try {
    const {data,error} = await crearClienteSupabaseAdmin().from('preferencias_taller')
      .select(campos).eq('id',true).maybeSingle();
    return error ? null : esquemaTaller.safeParse(data).data ?? null;
  } catch { return null; }
}
