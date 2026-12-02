import { cache } from 'react';

import { crearClienteSupabaseServidor } from '@/nucleo/supabase/servidor';
import { obtenerIdUsuarioSesion } from '@/nucleo/autenticacion/usuario-id-sesion';
import { PERMISOS } from '@/compartido/constantes/indice';
import {
  filaAUsuario,
  type FilaUsuario,
  type UsuarioAutenticado,
} from '@/modulos/autenticacion/tipos/indice';

/** Fila de usuarios sin la columna sensible `pin_operador`. */
type FilaUsuarioSinPin = Omit<FilaUsuario, 'pin_operador'>;

/** Columnas seleccionadas de `usuarios` (excluye `pin_operador` por seguridad). */
const COLUMNAS_USUARIO =
  'id, email, nombre_completo, rol, activo, ultimo_login_at, creado_en, actualizado_en';

/**
 * Obtiene el usuario autenticado actual con sus permisos resueltos.
 *
 * Versión para servidor (Server Actions y Server Components): usa el
 * cliente Supabase de servidor con las cookies de la petición. Valida la
 * sesión con el JWT en el Worker (`getClaims`) y cae a `auth.getUser()` si la
 * verificación local no es posible; después carga la fila de `usuarios` (sin
 * `pin_operador`) y resuelve los permisos desde `permisos_rol`. Para rol
 * `admin` asigna los 10 permisos de `PERMISOS` sin consultar la base de
 * datos.
 *
 * @returns El usuario autenticado con permisos, o `null` si no hay sesión.
 */
/**
 * Resuelve el usuario de la petición. Exportada para las pruebas del contrato;
 * el punto de consumo es `obtenerUsuarioServidor`, que la memoiza por petición.
 */
export async function resolverUsuarioServidor(): Promise<UsuarioAutenticado | null> {
  const cliente = await crearClienteSupabaseServidor();

  const idUsuario = await obtenerIdUsuarioSesion(cliente.auth);
  if (!idUsuario) {
    return null;
  }

  const { data: fila, error: errorFila } = await cliente
    .from('usuarios')
    .select(COLUMNAS_USUARIO)
    .eq('id', idUsuario)
    .maybeSingle();

  if (errorFila || !fila) {
    return null;
  }

  const filaTipada = fila as FilaUsuarioSinPin;
  if (!filaTipada.activo) {
    // Cuenta desactivada: tratar como "sin sesión" en todo punto de consumo,
    // no solo al momento del login.
    return null;
  }

  const usuario = filaAUsuario({ ...filaTipada, pin_operador: null });

  let permisos: string[];
  if (usuario.rol === 'admin') {
    permisos = [...PERMISOS];
  } else {
    const [{ data: filasPermisos }, { data: filasActivos }] = await Promise.all([
      cliente.from('permisos_rol').select('permiso').eq('rol', usuario.rol),
      cliente.from('permisos').select('codigo').eq('activo', true),
    ]);

    // Un permiso desactivado en el catálogo no concede acceso aunque siga asignado.
    const activos = new Set(((filasActivos ?? []) as { codigo: string }[]).map((f) => f.codigo));
    permisos = ((filasPermisos ?? []) as { permiso: string }[])
      .map((f) => f.permiso)
      .filter((codigo) => activos.has(codigo));
  }

  return { ...usuario, permisos };
}

/**
 * `cache` deduplica la lectura dentro de una misma petición (layout + página,
 * o varias acciones encadenadas en el mismo render). No comparte resultado
 * entre peticiones, así que sesión, permisos y auditoría se siguen revalidando
 * en cada Server Action.
 */
export const obtenerUsuarioServidor = cache(resolverUsuarioServidor);
