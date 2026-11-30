import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE_SESION_OPERADOR, COOKIE_SESION_OPERADOR_RESPALDO } from '@/nucleo/autenticacion/constantes';
import { obtenerJwksProyecto } from '@/nucleo/autenticacion/jwks-proyecto';
import {
  haySesionValida,
  usuarioValidadoPorAuth,
} from '@/nucleo/autenticacion/sesion-middleware';
import {
  crearOpcionesCookieSesionPin,
  sesionRespaldadaEsRestaurable,
} from '@/nucleo/autenticacion/cookie-sesion-operador';
import {
  deserializarSesionOperador,
  sesionOperadorEsDelegada,
  sesionOperadorExpirada,
  sesionOperadorVencidaAbsoluta,
} from '@/nucleo/autenticacion/sesion';

/** Rutas públicas: sin autenticación requerida. El manual de usuario es
 * documentación abierta; no expone datos del ERP. */
const RUTAS_PUBLICAS = ['/iniciar-sesion', '/operador', '/es/docs', '/docs'];

/**
 * Middleware de autenticación:
 * - Refresca sesión Supabase (cookies) en cada request — necesario para que el
 *   token no expire silenciosamente (patrón canónico de @supabase/ssr).
 * - Decide la redirección con la sesión verificada en local (JWT firmado con
 *   ES256 + JWKS memorizado); en las rutas de piso y en el login usa `getUser()`
 *   porque ahí convive la sesión PIN y no se puede rebotar a quien no tiene
 *   sesión real.
 * - /produccion-piso* requiere sesión de operador (cookie firmada, timeout);
 *   un usuario del sistema autenticado entra en solo lectura (la página decide
 *   por rol, sin PIN).
 * - Usuario autenticado en /iniciar-sesion → redirige a /dashboard.
 * - Sin sesión en ruta protegida → redirige a /iniciar-sesion.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // `response` se reasigna UNA vez para todo el lote, no dentro del
          // forEach — recrearlo por cada cookie descartaba las ya puestas.
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const { pathname } = request.nextUrl;
  const esRutaPublica = RUTAS_PUBLICAS.some(
    (ruta) => pathname === ruta || pathname.startsWith(ruta + '/'),
  );

  const esRutaPiso = pathname.startsWith('/produccion-piso');
  const esEntradaProduccion = pathname === '/produccion';
  const esInicioSesion = pathname.startsWith('/iniciar-sesion');

  // Verificación local del JWT salvo donde hace falta la respuesta de Auth:
  // - piso: convive la sesión PIN (sin JWT) y decide por el usuario real;
  // - login: se redirige con la sesión validada por Auth y **solo si la cuenta
  //   sigue habilitada**; si el JWT existe pero la fila está desactivada, el
  //   layout devuelve al login y rebotar otra vez sería un bucle.
  const requiereAuthServidor = esRutaPiso || esEntradaProduccion || esInicioSesion;
  const usuarioAuth = requiereAuthServidor ? await usuarioValidadoPorAuth(supabase.auth) : null;
  const autenticado = requiereAuthServidor
    ? usuarioAuth !== null
    : await haySesionValida(supabase.auth, obtenerJwksProyecto);

  // La vista delegada permanece en piso hasta que se cierre explícitamente.
  // Al vencer, se elimina su cookie para no bloquear después la operación admin.
  if (esRutaPiso || esEntradaProduccion) {
    const valorCookie = request.cookies.get(COOKIE_SESION_OPERADOR)?.value;
    const sesionOperador = valorCookie
      ? await deserializarSesionOperador(valorCookie)
      : null;
    const sesionInvalida = !sesionOperador || sesionOperadorExpirada(sesionOperador)
      || sesionOperadorVencidaAbsoluta(sesionOperador);

    if (esRutaPiso && sesionInvalida) {
      // Si la delegación de un administrador venció, la terminal PIN que estaba
      // respaldada vuelve a tomar el control. Se redirige para que la petición
      // siguiente ya viaje con la cookie restaurada.
      const restaurada = await restaurarSesionRespaldada();
      if (restaurada) return restaurada;

      // Un administrador con sesión del sistema entra al piso en solo lectura
      // sin PIN; la terminal de operador (sin sesión) sigue exigiendo PIN.
      if (!autenticado) {
        const url = request.nextUrl.clone();
        url.pathname = '/operador';
        const redireccion = NextResponse.redirect(url);
        if (valorCookie) redireccion.cookies.delete(COOKIE_SESION_OPERADOR);
        redireccion.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
        return redireccion;
      }
      if (valorCookie) response.cookies.delete(COOKIE_SESION_OPERADOR);
      response.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
      return response;
    }

    if (esEntradaProduccion && sesionOperador && sesionOperadorEsDelegada(sesionOperador)) {
      if (sesionInvalida) {
        response.cookies.delete(COOKIE_SESION_OPERADOR);
        response.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
      } else {
        const url = request.nextUrl.clone();
        url.pathname = '/produccion-piso';
        return NextResponse.redirect(url);
      }
    }

    if (esRutaPiso) {
      // Terminal PIN vigente: cualquier respaldo viejo ya no aplica.
      if (sesionOperador && !sesionOperadorEsDelegada(sesionOperador)) {
        response.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
      }
      return response;
    }
  }

  /**
   * Restaura la cookie PIN guardada mientras un administrador usó la vista
   * delegada. Solo aplica a rutas de piso, exige que el respaldo siga vigente y
   * redirige a la misma ruta para que la petición siguiente ya lo incluya.
   */
  async function restaurarSesionRespaldada(): Promise<NextResponse | null> {
    const respaldo = request.cookies.get(COOKIE_SESION_OPERADOR_RESPALDO)?.value;
    if (!respaldo) return null;

    const sesionRespaldo = await deserializarSesionOperador(respaldo);
    if (!sesionRespaldadaEsRestaurable(sesionRespaldo)) {
      response.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
      return null;
    }

    const url = request.nextUrl.clone();
    const redireccion = NextResponse.redirect(url);
    redireccion.cookies.set(COOKIE_SESION_OPERADOR, respaldo, crearOpcionesCookieSesionPin());
    redireccion.cookies.delete(COOKIE_SESION_OPERADOR_RESPALDO);
    return redireccion;
  }

  /**
   * ¿La cuenta sigue habilitada? El login solo rebota a `/dashboard` cuando la
   * fila de `usuarios` existe y está activa. Si la consulta falla se deja ver el
   * formulario: es preferible pedir credenciales a dejar al usuario en un bucle
   * de redirecciones.
   */
  async function cuentaHabilitada(usuarioId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from('usuarios')
        .select('activo')
        .eq('id', usuarioId)
        .maybeSingle();
      return !error && data?.activo === true;
    } catch {
      return false;
    }
  }

  // Autenticado en login → directo al dashboard segmentado.
  if (autenticado && esInicioSesion && usuarioAuth) {
    if (await cuentaHabilitada(usuarioAuth.id)) {
      const url = request.nextUrl.clone();
      url.pathname = '/dashboard';
      return NextResponse.redirect(url);
    }
  }

  // Sin sesión en ruta protegida → login (la raíz "/" redirige en su page).
  if (!autenticado && !esRutaPublica && pathname !== '/') {
    const url = request.nextUrl.clone();
    url.pathname = '/iniciar-sesion';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Todas las rutas EXCEPTO:
     * - api (API routes)
     * - _next/static, _next/image (assets)
     * - favicon.ico y archivos estáticos
     */
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
