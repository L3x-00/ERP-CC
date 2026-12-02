import {
  obtenerJwksProyecto,
  type JwksProyecto,
} from '@/nucleo/autenticacion/jwks-proyecto';

/** Subconjunto de `supabase.auth` que necesita la identidad de la sesión. */
export type ClienteAuthIdentidad = {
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
 * Devuelve el id del usuario de la sesión validando el JWT en el Worker.
 *
 * - Con JWKS asimétrico (`ES256`), `getClaims()` verifica la firma sin llamar a
 *   Auth. Obtiene la sesión con `getSession()`, así que renueva un token vencido
 *   y escribe las cookies igual que `getUser()`.
 * - Sin sesión responde `{ claims: null, error: null }`: se devuelve `null` sin
 *   una petición extra, porque no hay nada que revocar.
 * - Error, excepción o proyecto con firma simétrica (`HS256`, como el stack
 *   local): se cae a `getUser()`, la fuente de verdad.
 *
 * Esta función solo identifica. `usuarios.activo` y el rol se siguen leyendo de
 * la base en cada petición, así que desactivar una cuenta o cambiar su rol es
 * inmediato, y borrar la cuenta en Auth elimina el perfil en cascada. La única
 * ventana es la de un token ya emitido que se revoca antes de vencer (cierre de
 * sesión, cambio de contraseña o bloqueo en Auth): sigue pasando hasta su `exp`
 * (≤ 1 h). Decisión del PO del 2026-12-02.
 */
export async function obtenerIdUsuarioSesion(
  auth: ClienteAuthIdentidad,
  obtenerJwks: ObtenerJwks = obtenerJwksProyecto,
): Promise<string | null> {
  const jwks = await obtenerJwks();
  if (jwks) {
    try {
      const { data, error } = await auth.getClaims(undefined, { jwks });
      if (!error) return data?.claims?.sub ?? null;
    } catch {
      // La firma local no se pudo verificar (clave rotada, algoritmo no
      // soportado): Auth decide. Un fallo aquí nunca expulsa por sí solo.
    }
  }

  try {
    const { data } = await auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}
