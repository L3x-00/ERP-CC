import bcrypt from 'bcryptjs';
import { RONDAS_SAL_BCRYPT } from '@/nucleo/autenticacion/constantes';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import {
  filaAUsuario,
  type FilaUsuario,
  type Usuario,
} from '@/modulos/autenticacion/tipos/indice';

/**
 * Genera el hash bcrypt de un PIN de operador.
 *
 * @param pin PIN en texto plano (6 dígitos exactos).
 * @returns Hash bcrypt listo para guardar en `usuarios.pin_operador`.
 */
export async function hashearPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, RONDAS_SAL_BCRYPT);
}

/**
 * Compara un PIN en texto plano contra un hash bcrypt almacenado.
 *
 * @param pin PIN en texto plano ingresado por el operador.
 * @param hash Hash bcrypt almacenado en la base de datos.
 * @returns `true` si el PIN corresponde al hash.
 */
export async function verificarPin(pin: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pin, hash);
}

/**
 * Resultado discriminado de la búsqueda por PIN. `duplicado` es un fallo
 * cerrado explícito: un PIN compartido jamás autentica.
 */
export type ResultadoBusquedaPin =
  | { estado: 'unico'; usuario: Usuario }
  | { estado: 'duplicado' }
  | { estado: 'sin_coincidencia' };

/**
 * Busca al operador cuyo PIN coincide con el ingresado.
 *
 * El PIN identifica al operador (no hay nombre de usuario en el piso),
 * por eso se compara con bcrypt contra cada operador activo con PIN
 * configurado. Usa el cliente admin (sin RLS) porque en el login de piso
 * aún no existe sesión Supabase. Solo debe llamarse desde el servidor.
 *
 * @param pin PIN en texto plano (6 dígitos exactos).
 * @returns Resultado discriminado; `unico` solo si el PIN identifica a un
 * único operador activo.
 */
export async function buscarOperadorPorPin(pin: string): Promise<ResultadoBusquedaPin> {
  const cliente = crearClienteSupabaseAdmin();

  const { data, error } = await cliente
    .from('usuarios')
    .select('id, email, nombre_completo, rol, pin_operador, pin_cambiado_en, activo, ultimo_login_at, creado_en, actualizado_en')
    .eq('rol', 'operador')
    .eq('activo', true)
    .not('pin_operador', 'is', null);

  if (error || !data) {
    return { estado: 'sin_coincidencia' };
  }

  let coincidencia: Usuario | null = null;
  for (const fila of data as FilaUsuario[]) {
    if (fila.pin_operador && (await verificarPin(pin, fila.pin_operador))) {
      // Un PIN compartido no puede autenticar a un operador de manera segura.
      // Fallar cerrado evita que el orden de lectura decida una identidad de piso.
      if (coincidencia !== null) return { estado: 'duplicado' };
      coincidencia = filaAUsuario(fila);
    }
  }

  return coincidencia === null
    ? { estado: 'sin_coincidencia' }
    : { estado: 'unico', usuario: coincidencia };
}
