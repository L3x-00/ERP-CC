import type { JwksProyecto } from '@/nucleo/autenticacion/jwks-proyecto';

/**
 * Verificación de la sesión Supabase en el middleware.
 *
 * El middleware decide *si hay sesión* para redirigir; la autorización real
 * (rol, permisos, `usuarios.activo`) la resuelve cada RSC con
 * `obtenerUsuarioServidor()`, que valida el JWT en el Worker (`getClaims`, con
 * caída a `getUser()`) y consulta la fila del usuario.
 */

/** Subconjunto de `supabase.auth` que necesita el middleware. */
export type ClienteAuthSesion = {
  getClaims(
    jwt?: string,
    options?: { jwks?: JwksProyecto },
  ): Promise<{
    data: { claims: { sub?: string } | null } | null;
    error: unknown;
  }>;
  getUser(): Promise<{ data: { user: { id: string } | null } }>;
};

type ObtenerJwks = () => Promise<JwksProyecto | null>;

/**
 * Pregunta a Auth (fuente de verdad) y devuelve el usuario validado.
 *
 * `getUser()` además purga la cookie cuando la sesión ya no existe. Nunca
 * lanza: si Auth falla, el middleware no puede tumbar la navegación; el RSC
 * vuelve a intentarlo y es él quien niega el acceso a los datos.
 */
export async function usuarioValidadoPorAuth(
  auth: ClienteAuthSesion,
): Promise<{ id: string } | null> {
  try {
    const { data } = await auth.getUser();
    return data.user ? { id: data.user.id } : null;
  } catch {
    return null;
  }
}

/** Igual que `usuarioValidadoPorAuth`, solo que responde presencia de sesión. */
export async function sesionValidadaPorAuth(auth: ClienteAuthSesion): Promise<boolean> {
  return (await usuarioValidadoPorAuth(auth)) !== null;
}

/**
 * ¿La petición trae una sesión válida?
 *
 * Con las claves públicas a mano, `getClaims()` verifica la firma en el propio
 * Worker y, si el token está vencido, lo renueva igual que `getUser()` (misma
 * escritura de cookies). Casos:
 *
 * - `claims.sub` presente y sin error → válida, sin consultar a Auth.
 * - Sin sesión: `getClaims` responde `{ claims: null, error: null }` → inválida
 *   sin peticiones extra.
 * - Error o excepción de verificación (clave rotada, JWKS caído, token corrupto,
 *   algoritmo no soportado): se cae a `getUser()`. Un error nunca expulsa al
 *   usuario por sí solo.
 */
export async function haySesionValida(
  auth: ClienteAuthSesion,
  obtenerJwks: ObtenerJwks,
): Promise<boolean> {
  const jwks = await obtenerJwks();
  if (jwks) {
    try {
      const { data, error } = await auth.getClaims(undefined, { jwks });
      if (!error) return Boolean(data?.claims?.sub);
    } catch {
      // `getClaims` solo devuelve `error` para fallos de Auth; un JWK con un
      // algoritmo que WebCrypto no soporta (o un token mal formado) lanza.
      // Nunca se deja escapar: se trata como verificación fallida.
    }
  }
  return sesionValidadaPorAuth(auth);
}
