import { cookies } from 'next/headers';
import type { SesionOperador, UsuarioAutenticado } from '@/modulos/autenticacion/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { COOKIE_SESION_OPERADOR } from '@/nucleo/autenticacion/constantes';
import {
  deserializarSesionOperador,
  sesionOperadorEsDelegada,
  sesionOperadorExpirada,
  sesionOperadorRevocadaPorPin,
  sesionOperadorVencidaAbsoluta,
} from '@/nucleo/autenticacion/sesion';
import { registrarLog } from '@/nucleo/auditoria/registrar-log';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';

export type ContextoSesionOperador = {
  operador: UsuarioAutenticado;
  sesion: SesionOperador;
  administrador: UsuarioAutenticado | null;
};

export async function obtenerSesionOperadorFirmada(): Promise<SesionOperador | null> {
  const valorCookie = (await cookies()).get(COOKIE_SESION_OPERADOR)?.value;
  return valorCookie ? deserializarSesionOperador(valorCookie) : null;
}

/**
 * Recupera la identidad de piso solamente si la cookie HMAC sigue vigente y el
 * usuario continúa activo con rol operador. La cookie no basta por sí misma:
 * esta segunda verificación permite revocar acceso al desactivar la cuenta.
 */
export async function obtenerContextoSesionOperadorActiva(): Promise<ContextoSesionOperador | null> {
  const sesion = await obtenerSesionOperadorFirmada();
  if (!sesion || sesionOperadorExpirada(sesion) || sesionOperadorVencidaAbsoluta(sesion)) {
    return null;
  }

  const { data: operador, error } = await crearClienteSupabaseAdmin()
    .from('usuarios')
    .select('id, email, nombre_completo, activo, ultimo_login_at, creado_en, actualizado_en, pin_cambiado_en')
    .eq('id', sesion.usuarioId)
    .eq('rol', 'operador')
    .eq('activo', true)
    .maybeSingle();

  // Un fallo de consulta no es una sesión inválida: si se devolviera `null`, las
  // páginas redirigirían al PIN por un corte transitorio. Se propaga el error
  // para que la pantalla de piso reintente sin pedir credenciales.
  if (error) {
    console.error('[AUTENTICACION] No se pudo verificar la sesión del operador:', error);
    throw new Error('No se pudo verificar la sesión del operador');
  }

  if (!operador || sesionOperadorRevocadaPorPin(sesion, operador.pin_cambiado_en)) {
    return null;
  }

  const operadorAutenticado: UsuarioAutenticado = {
    id: operador.id,
    email: operador.email,
    nombreCompleto: operador.nombre_completo,
    rol: 'operador',
    activo: operador.activo,
    pinCambiadoEn: operador.pin_cambiado_en,
    ultimoLoginEn: operador.ultimo_login_at,
    creadoEn: operador.creado_en,
    actualizadoEn: operador.actualizado_en,
    permisos: [],
  };

  if (!sesionOperadorEsDelegada(sesion)) {
    return { operador: operadorAutenticado, sesion, administrador: null };
  }

  const administrador = await obtenerUsuarioServidor();
  if (!administrador || administrador.rol !== 'admin'
    || administrador.id !== sesion.administradorId) {
    return null;
  }

  return { operador: operadorAutenticado, sesion, administrador };
}

/**
 * Identidad de piso para consumidores tolerantes a fallos (acciones que ya
 * validan `null`). Un error de consulta devuelve `null` en vez de tumbar la
 * acción: se puede reintentar sin expulsar al operador al teclado del PIN.
 */
export async function obtenerOperadorConSesionActiva(): Promise<UsuarioAutenticado | null> {
  try {
    return (await obtenerContextoSesionOperadorActiva())?.operador ?? null;
  } catch (error) {
    console.error('[AUTENTICACION] No se pudo resolver la sesión de piso:', error);
    return null;
  }
}

/**
 * Rechaza y audita cualquier escritura intentada desde una vista delegada.
 *
 * Un fallo transitorio de consulta devuelve `null` (la acción responde con un
 * error reintentable) en vez de propagar un 500; no borra la cookie ni expulsa.
 */
export async function obtenerOperadorParaMutacion(
  accionSolicitada: string,
  recursoId: string,
): Promise<UsuarioAutenticado | null> {
  let contexto: ContextoSesionOperador | null;
  try {
    contexto = await obtenerContextoSesionOperadorActiva();
  } catch (error) {
    console.error('[AUTENTICACION] No se pudo verificar la sesión para mutar:', error);
    return null;
  }
  if (!contexto) return null;

  if (!sesionOperadorEsDelegada(contexto.sesion)) {
    return contexto.operador;
  }

  if (contexto.administrador) {
    await registrarLog(
      contexto.administrador,
      'mutacion_vista_operador_rechazada',
      'produccion',
      recursoId,
      {
        accionSolicitada,
        operadorId: contexto.operador.id,
        motivo: contexto.sesion.motivoDelegacion,
      },
    );
  }
  return null;
}

export type AccesoLecturaPiso = {
  /** Operador cuyo trabajo se consulta; null en la vista de administrador, que ve todo el piso. */
  operadorId: string | null;
};

/**
 * Quién puede LEER el piso: la terminal de operador (cookie de PIN vigente, también la vista delegada
 * de un admin, que solo bloquea escrituras) o un administrador con sesión del sistema. Es el mismo
 * criterio de la página /produccion-piso; las mutaciones siguen usando `obtenerOperadorParaMutacion`.
 */
export async function obtenerAccesoLecturaPiso(): Promise<AccesoLecturaPiso | null> {
  const contexto = await obtenerContextoSesionOperadorActiva();
  if (contexto) return { operadorId: contexto.operador.id };

  const usuario = await obtenerUsuarioServidor();
  if (usuario?.rol === 'admin' && usuario.activo) return { operadorId: null };
  return null;
}
