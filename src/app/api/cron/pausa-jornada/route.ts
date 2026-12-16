import { NextResponse } from 'next/server';

import { compararTokenSeguro } from '@/nucleo/seguridad/comparar-token';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { pausarSesionesJornadaExcedidaServicio } from '@/modulos/produccion/servicios/corridas-servicio';

export const runtime = 'nodejs';

/**
 * Barrido de pausa por jornada excedida (C27), invocado por el Worker de cron
 * `erp-cron-pausa-jornada` cada 5 minutos.
 *
 * - Falla cerrado: sin `CRON_SECRET` configurado, o con una cabecera distinta,
 *   responde 401 y no toca datos.
 * - El secreto se compara en tiempo constante.
 * - Usa el cliente `service_role`: la RPC solo está concedida a ese rol.
 * - Devuelve 500 si la RPC falla para que el cron marque el fallo.
 * - No registra el secreto ni datos de sesión; solo el número de pausas.
 */
export async function POST(request: Request): Promise<Response> {
  const secretoEsperado = process.env.CRON_SECRET;
  const secretoRecibido = request.headers.get('x-cron-secret') ?? '';

  if (
    !secretoEsperado ||
    !secretoRecibido ||
    !compararTokenSeguro(secretoEsperado, secretoRecibido)
  ) {
    return NextResponse.json({ error: 'no_autorizado' }, { status: 401 });
  }

  const cliente = crearClienteSupabaseAdmin();
  // No condicionar el control de jornada al resultado de Cobros, ni al revés.
  const [pausa, promesas] = await Promise.allSettled([
    Promise.resolve().then(() => pausarSesionesJornadaExcedidaServicio(cliente, { operadorId: null })),
    Promise.resolve().then(() => cliente.rpc('procesar_recordatorios_promesas', { p_actor_id: null })),
  ]);
  if (pausa.status === 'fulfilled' && pausa.value.length) {
    console.info('[CRON] Sesiones pausadas por jornada excedida:', pausa.value.length);
  }
  const falloPausa = pausa.status === 'rejected';
  const falloPromesas = promesas.status === 'rejected' || Boolean(promesas.value.error);
  if (falloPausa || falloPromesas) {
    console.error('[CRON] Tareas pendientes', { falloPausa, falloPromesas });
    return NextResponse.json({ error: 'fallo_interno' }, { status: 500 });
  }
  return new NextResponse(null, { status: 200 });
}
