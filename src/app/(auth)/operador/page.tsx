import Link from 'next/link';
import { redirect } from 'next/navigation';

import { LogotipoEmpresa } from '@/compartido/componentes/diseno/logotipo-empresa';
import { BotonTema } from '@/compartido/componentes/navegacion/boton-tema';
import { TecladoPin } from '@/modulos/autenticacion/componentes/teclado-pin';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { obtenerContextoSesionOperadorActiva } from '@/nucleo/autenticacion/obtener-operador-sesion';

/**
 * Página de acceso de operadores de piso mediante PIN numérico.
 * Sigue el tema claro/oscuro del sistema y ofrece el alternador en la puerta
 * de acceso. La validación del PIN ocurre en `TecladoPin` vía
 * la Server Action `validarPinAccion`. Si hay una sesión de administrador,
 * se ofrece el atajo al piso en solo lectura: ese rol no usa PIN.
 */
export default async function PaginaOperador() {
  // La terminal PIN no caduca por tiempo: si la cookie sigue vigente, entrar
  // directo al piso en vez de mostrar el teclado. Un error de consulta se trata
  // como "sin sesión" para no dejar la puerta en un bucle de error.
  const contexto = await obtenerContextoSesionOperadorActiva().catch(() => null);
  if (contexto) {
    redirect('/produccion-piso');
  }

  const usuario = await obtenerUsuarioServidor();
  const esAdmin = usuario?.rol === 'admin' && usuario.activo;

  return (
    <main className="relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-fondo p-3 text-texto-primario sm:p-6">
      <BotonTema className="absolute right-4 top-4 z-20" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage:
            'radial-gradient(60% 50% at 78% 18%, var(--splash-brillo), transparent 65%), radial-gradient(50% 50% at 8% 90%, var(--acento-anillo), transparent 60%), linear-gradient(to right, var(--splash-linea) 1px, transparent 1px), linear-gradient(to bottom, var(--splash-linea) 1px, transparent 1px)',
          backgroundSize: 'auto, auto, 44px 44px, 44px 44px',
        }}
      />

      <div className="animar-aparecer relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-borde bg-superficie/85 shadow-elevada backdrop-blur-sm md:grid-cols-[1fr_auto] dark:border-white/10 dark:bg-white/[0.035]">
        <aside className="relative flex flex-col justify-between gap-8 border-b border-borde p-6 md:border-b-0 md:border-r md:p-9 dark:border-white/10">
          <div>
            <LogotipoEmpresa tamano="lg" />
            <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.26em] text-exito-texto">
              Terminal de piso
            </p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Acceso de operador</h1>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-texto-secundario">
              Identifícate con tu PIN de 6 dígitos para entrar a tu espacio de trabajo y registrar la
              producción del día.
            </p>
          </div>

          {esAdmin ? (
            <div
              data-testid="acceso-admin-piso"
              className="rounded-2xl border border-acento/30 bg-acento-suave/40 p-4 text-left"
            >
              <p className="text-sm font-semibold text-texto-primario">
                Sesión de administrador detectada
              </p>
              <p className="mt-1 text-xs leading-relaxed text-texto-secundario">
                Tu rol no requiere PIN: puedes ver el piso completo en solo lectura.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href="/produccion-piso"
                  className="rounded-lg bg-acento px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-acento-hover"
                >
                  Ver piso (solo lectura)
                </Link>
                <Link
                  href="/produccion"
                  className="rounded-lg border border-borde-fuerte bg-superficie px-3 py-2 text-sm font-medium text-texto-primario transition-colors hover:bg-superficie-2"
                >
                  Panel de producción
                </Link>
              </div>
            </div>
          ) : null}

          <p className="text-xs text-texto-tenue">
            ¿Eres administrador?{' '}
            <Link href="/iniciar-sesion" className="font-medium text-acento-texto hover:underline">
              Ingresa con tu correo
            </Link>
          </p>
        </aside>

        <section className="flex items-center justify-center p-5 sm:p-8">
          <TecladoPin />
        </section>
      </div>
    </main>
  );
}
