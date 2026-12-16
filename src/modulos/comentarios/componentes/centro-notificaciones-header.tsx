'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/compartido/componentes/retroalimentacion/skeleton';
import { ZONA_HORARIA_NEGOCIO } from '@/modulos/configuracion/utilidades/tipo-cambio-diario';
import { obtenerClienteSupabaseNavegador } from '@/nucleo/supabase/cliente-navegador';
import {
  marcarNotificacionesLeidasAccion,
  marcarTodasNotificacionesLeidasAccion,
  obtenerNotificacionesAccion,
} from '@/modulos/comentarios/acciones/indice';
import { destinoAviso } from '../utilidades/destino-aviso';
import type { NotificacionUsuario } from '@/modulos/comentarios/tipos/indice';

const CLAVE_NOTIFICACIONES = ['notificaciones'] as const;

function fechaNotificacion(valor: string): string {
  const fecha = new Date(valor);
  return Number.isFinite(fecha.getTime())
    ? new Intl.DateTimeFormat('es-MX', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: ZONA_HORARIA_NEGOCIO,
      }).format(fecha)
    : 'Fecha no disponible';
}


/** Escucha cambios privados y vuelve a leer notificaciones bajo la sesión. */
function SincronizadorNotificaciones({ usuarioId }: { usuarioId: string }) {
  const clienteQuery = useQueryClient();
  const canalRef = useRef<RealtimeChannel | null>(null);
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idCanalRef = useRef(`sincronizacion-notificaciones-${crypto.randomUUID()}`);
  const [conectado, setConectado] = useState(false);

  useEffect(() => {
    const supabase = obtenerClienteSupabaseNavegador();
    let desmontado = false;
    const invalidar = (): void => {
      if (temporizadorRef.current) clearTimeout(temporizadorRef.current);
      temporizadorRef.current = setTimeout(() => {
        temporizadorRef.current = null;
        if (!desmontado) void clienteQuery.invalidateQueries({ queryKey: CLAVE_NOTIFICACIONES });
      }, 250);
    };
    const conectar = (): void => {
      if (desmontado || canalRef.current) return;
      const canal = supabase.channel(idCanalRef.current);
      canal.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notificaciones_usuario',
          filter: `usuario_id=eq.${usuarioId}`,
        },
        invalidar,
      );
      canalRef.current = canal;
      canal.subscribe((estado) => { if (!desmontado) setConectado(estado === 'SUBSCRIBED'); });
    };
    const desconectar = (): void => {
      if (temporizadorRef.current) clearTimeout(temporizadorRef.current);
      temporizadorRef.current = null;
      const canal = canalRef.current;
      canalRef.current = null;
      if (canal) void supabase.removeChannel(canal);
      setConectado(false);
    };
    void supabase.auth.getSession().then(({ data }) => { if (data.session) conectar(); });
    const { data: suscripcion } = supabase.auth.onAuthStateChange((_evento, sesion) => {
      if (sesion) conectar(); else desconectar();
    });
    return () => {
      desmontado = true;
      suscripcion.subscription.unsubscribe();
      desconectar();
    };
  }, [clienteQuery, usuarioId]);

  return <span className="sr-only" data-testid="sincronizador-notificaciones" data-conectado={conectado ? 'true' : 'false'} aria-live="polite">{conectado ? 'Notificaciones sincronizadas' : 'Sincronización de notificaciones conectando'}</span>;
}

/** Campana accesible con badge y navegación sólo a rutas internas conocidas. */
export function CentroNotificacionesHeader({ usuarioId }: { usuarioId: string }) {
  const router = useRouter();
  const clienteQuery = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [limpiando, setLimpiando] = useState(false);
  const [errorLimpieza, setErrorLimpieza] = useState<string | null>(null);
  const consulta = useQuery({
    queryKey: [...CLAVE_NOTIFICACIONES, usuarioId, pagina],
    queryFn: async () => {
      const respuesta = await obtenerNotificacionesAccion({ soloNoLeidas: false, limite: 30, pagina });
      if (!respuesta.exito || !respuesta.datos) throw new Error(respuesta.exito ? 'Sin notificaciones' : respuesta.error);
      return respuesta.datos;
    },
    // Realtime ya invalida la clave cuando cambia una notificación. Mantener
    // el dato fresco 30 s evita una Server Action por cada navegación.
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!abierto) return;
    const manejarTecla = (evento: KeyboardEvent): void => {
      if (evento.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('keydown', manejarTecla);
    return () => document.removeEventListener('keydown', manejarTecla);
  }, [abierto]);

  const tareas = consulta.data?.tareas ?? [];
  const avisos = consulta.data?.avisos ?? [];
  const notificaciones = avisos.filter(a => !tareas.some(t => t.id === a.id));
  const noLeidas = consulta.data?.total ?? 0;

  async function manejarNotificacion(notificacion: NotificacionUsuario): Promise<void> {
    const enlace = destinoAviso(notificacion.enlace, notificacion.titulo);
    if (!enlace) {
      setErrorLimpieza('Este aviso no tiene un destino disponible. Actualiza la bandeja para ver los últimos cambios.');
      return;
    }
    setErrorLimpieza(null);
    if (!notificacion.leida) {
      try {
        const respuesta = await marcarNotificacionesLeidasAccion({ notificacionId: notificacion.id });
        if (!respuesta.exito) throw new Error();
        void clienteQuery.invalidateQueries({ queryKey: CLAVE_NOTIFICACIONES });
      } catch {
        setErrorLimpieza('No pudimos confirmar la lectura. El aviso sigue disponible.');
      }
    }
    setAbierto(false);
    router.push(enlace);
  }

  async function marcarTodas(): Promise<void> {
    if (limpiando || noLeidas === 0) return;
    setLimpiando(true);
    setErrorLimpieza(null);
    try {
      const respuesta = await marcarTodasNotificacionesLeidasAccion(consulta.data?.hasta ?? '');
      if (!respuesta.exito) {
        setErrorLimpieza(respuesta.error || 'No se pudieron marcar las notificaciones');
        return;
      }
      await clienteQuery.invalidateQueries({ queryKey: CLAVE_NOTIFICACIONES });
    } catch {
      setErrorLimpieza('No se pudieron marcar las notificaciones');
    } finally {
      setLimpiando(false);
    }
  }

  return (
    <div className="relative">
      <SincronizadorNotificaciones usuarioId={usuarioId} />
      <button
        type="button"
        aria-label={tareas.length ? `Notificaciones (${tareas.length} pendientes, ${noLeidas} sin leer)` : noLeidas > 0 ? `Notificaciones (${noLeidas} sin leer)` : 'Notificaciones'}
        aria-expanded={abierto}
        aria-controls="centro-notificaciones-panel"
        onClick={() => {
          if (!abierto && !consulta.isFetching && avisos.some((aviso) =>
            aviso.leida && aviso.enlace?.includes('&promesa=') &&
            ['Promesa de pago por vencer', 'Promesa de pago vencida'].includes(aviso.titulo))) {
            void consulta.refetch();
          }
          setAbierto((actual) => !actual);
        }}
        className="relative rounded-full bg-superficie-2/60 p-2.5 transition-colors duration-200 hover:bg-superficie-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 17H9m9-2V10a6 6 0 0 0-12 0v5l-2 2h16l-2-2Zm-5 5h-2" />
        </svg>
        {(noLeidas > 0 || tareas.length > 0) && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-peligro px-1 text-center text-[10px] font-bold leading-5 text-white">{tareas.length || (noLeidas > 99 ? '99+' : noLeidas)}</span>}
      </button>
      {abierto && createPortal(
        <>
          <button
            type="button"
            aria-label="Cerrar centro de notificaciones"
            onClick={() => setAbierto(false)}
            className="fixed inset-0 z-50 bg-black/40"
          />
          <aside
            id="centro-notificaciones-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Centro de notificaciones"
            className="deslizar-derecha fixed right-0 top-0 z-50 flex h-full w-[min(24rem,100vw)] flex-col bg-superficie shadow-elevada"
          >
            <div className="flex items-center justify-between gap-2 bg-superficie-2/40 px-4 py-4">
              <div className="flex items-baseline gap-2">
                <h2 className="text-base font-semibold text-texto-primario">Notificaciones</h2>
                <span className="text-xs text-texto-secundario">{noLeidas} sin leer</span>
              </div>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                aria-label="Cerrar centro de notificaciones"
                className="rounded-md p-1.5 text-texto-secundario transition-colors hover:bg-superficie-2 hover:text-texto-primario"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            {noLeidas > 0 && (
              <div className="flex flex-col gap-1 border-b border-borde/40 px-4 py-2">
                <button
                  type="button"
                  onClick={() => void marcarTodas()}
                  disabled={limpiando}
                  className="self-start rounded-md px-2 py-1 text-xs font-semibold text-acento transition-colors hover:bg-acento-suave disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40"
                >
                  {limpiando ? 'Marcando…' : `Marcar todas como leídas (${noLeidas})`}
                </button>

              </div>
            )}
            {(errorLimpieza || consulta.isError) && <div role="alert" className="px-4 py-2 text-sm text-peligro-texto">
              {errorLimpieza ?? 'No se pudo consultar la bandeja.'}{' '}
              <button type="button" className="underline" onClick={() => { setErrorLimpieza(null); void consulta.refetch(); }}>Actualizar</button>
            </div>}
            <div className="scroll-sutil flex-1 overflow-y-auto p-2">
              {tareas.length > 0 && <section aria-label="Decisiones pendientes" className="space-y-2 p-2">
                <h3 className="font-semibold">Necesitan tu decisión ({tareas.length})</h3>
                {tareas.map(t => <button key={t.id} onClick={() => void manejarNotificacion(t)}
                  className="block w-full rounded-lg border border-borde p-3 text-left text-sm">
                  <strong>{t.titulo}</strong><span className="block">{t.mensaje}</span>
                  <span className="text-acento">{t.enlace?.includes('&entrega=') ? 'Revisar entrega'
                    : t.enlace?.includes('&cuentaId=') ? 'Ver cuenta'
                    : t.enlace?.includes('&cierre=') ? 'Revisar cierre' : 'Revisar solicitud'}</span>
                </button>)}
              </section>}
              {consulta.isLoading ? (
                <div className="flex flex-col gap-2" role="status" aria-label="Cargando notificaciones">
                  {Array.from({ length: 4 }).map((_, indice) => (
                    <Skeleton key={`notificacion-cargando-${indice}`} className="h-16 w-full" />
                  ))}
                </div>
              ) : null}
              {!consulta.isLoading && !consulta.isError && notificaciones.length === 0 && tareas.length === 0 && <p className="py-4 text-center text-sm text-texto-secundario">No tienes notificaciones nuevas.</p>}
              <ul className="flex flex-col gap-1" aria-live="polite">
                {notificaciones.map((notificacion) => (
                  <li key={notificacion.id}>
                    <button
                      type="button"
                      onClick={() => void manejarNotificacion(notificacion)}
                      className={`w-full rounded-md p-2 text-left transition-colors hover:bg-superficie-2 ${notificacion.leida ? 'text-texto-secundario' : 'bg-acento-suave'}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold">{notificacion.titulo}</span>
                        {!notificacion.leida && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-acento" aria-label="Sin leer" />}
                      </span>
                      <span className="mt-1 block line-clamp-2 text-xs text-texto-secundario">{notificacion.mensaje}</span>
                      <time dateTime={notificacion.creadoEn} className="mt-1 block text-[11px] text-texto-secundario">{fechaNotificacion(notificacion.creadoEn)}</time>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {(pagina > 0 || avisos.length === 30) && <div className="flex justify-between p-3 text-sm">
              <button disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Más recientes</button>
              <span>Página {pagina + 1}</span>
              <button disabled={avisos.length < 30} onClick={() => setPagina(pagina + 1)}>Anteriores</button>
            </div>}
          </aside>
        </>,
        document.body,
      )}
    </div>
  );
}
