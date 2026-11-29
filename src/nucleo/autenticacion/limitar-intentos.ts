import { headers } from 'next/headers';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { BLOQUEO_LOGIN_MINUTOS, INTENTOS_LOGIN_MAXIMOS } from './constantes';

/** Contexto de intento de login: cada uno tiene su propio contador. */
export type ContextoIntento = 'pin' | 'password';

/**
 * Identifica al solicitante para efectos de rate-limiting (no de auditoría).
 * Cloudflare fija `cf-connecting-ip` en el tráfico edge→origen; esa cabecera no
 * la puede inyectar el cliente. `x-real-ip` **no** es fijada por Cloudflare y
 * se rechaza. En último término se usa el último salto de `x-forwarded-for`
 * (el primero lo puede falsificar el cliente).
 */
export function identificadorDeCabeceras(listaCabeceras: Headers): string {
  // Única cabecera de plataforma aceptada como llave del rate limit.
  const verificadaPorPlataforma = listaCabeceras.get('cf-connecting-ip');
  if (verificadaPorPlataforma) {
    const candidata = verificadaPorPlataforma.split(',')[0]?.trim();
    if (candidata) return candidata;
  }

  // En proxies encadenados el último salto es el más cercano al servidor; el
  // primer valor de XFF lo puede inyectar el cliente y no sirve como llave.
  const reenviadaPor = listaCabeceras.get('x-forwarded-for');
  if (reenviadaPor) {
    const saltos = reenviadaPor
      .split(',')
      .map((salto) => salto.trim())
      .filter((salto) => salto !== '');
    const ultimo = saltos[saltos.length - 1];
    if (ultimo) return ultimo;
  }

  return 'desconocido';
}

export async function obtenerIdentificadorSolicitante(): Promise<string> {
  return identificadorDeCabeceras(await headers());
}

/**
 * Determina si un `bloqueado_hasta` sigue vigente. Función pura (sin I/O)
 * para poder probarla sin depender de la base de datos.
 */
export function bloqueoVigente(bloqueadoHasta: string | null, ahora: Date = new Date()): boolean {
  if (!bloqueadoHasta) {
    return false;
  }
  return new Date(bloqueadoHasta).getTime() > ahora.getTime();
}

/**
 * Verifica si un identificador está bloqueado por exceso de intentos
 * fallidos en el contexto dado ('pin' o 'password').
 */
export async function estaBloqueado(
  identificador: string,
  contexto: ContextoIntento,
): Promise<boolean> {
  const cliente = crearClienteSupabaseAdmin();
  const { data } = await cliente
    .from('intentos_login')
    .select('bloqueado_hasta')
    .eq('identificador', identificador)
    .eq('contexto', contexto)
    .maybeSingle();

  return bloqueoVigente((data as { bloqueado_hasta: string | null } | null)?.bloqueado_hasta ?? null);
}

/**
 * Registra un intento fallido de forma atómica (función SQL
 * `registrar_intento_fallido`, evita condición de carrera entre intentos
 * concurrentes). Al alcanzar `INTENTOS_LOGIN_MAXIMOS` fija el bloqueo por
 * `BLOQUEO_LOGIN_MINUTOS`.
 */
export async function registrarIntentoFallido(
  identificador: string,
  contexto: ContextoIntento,
): Promise<void> {
  const cliente = crearClienteSupabaseAdmin();
  const { error } = await cliente.rpc('registrar_intento_fallido', {
    p_identificador: identificador,
    p_contexto: contexto,
    p_max_intentos: INTENTOS_LOGIN_MAXIMOS,
    p_bloqueo_segundos: BLOQUEO_LOGIN_MINUTOS * 60,
  });

  if (error) {
    console.error('[RATE_LIMIT] Error al registrar intento fallido:', error.message);
  }
}

/**
 * Limpia el contador de intentos tras un login exitoso.
 */
export async function limpiarIntentos(
  identificador: string,
  contexto: ContextoIntento,
): Promise<void> {
  const cliente = crearClienteSupabaseAdmin();
  const { error } = await cliente
    .from('intentos_login')
    .delete()
    .eq('identificador', identificador)
    .eq('contexto', contexto);

  if (error) {
    console.error('[RATE_LIMIT] Error al limpiar intentos:', error.message);
  }
}
