'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

const CLAVE_OCUPACION_INICIO = ['produccion', 'ocupacion-inicio'] as const;

const MS_AGRUPACION_RAFAGA = 350;
const MS_GRACIA_OPERACION_LOCAL = 1_500;
const EVENTO_OPERACION_LOCAL = 'ordenes:piso-operacion-local';

/**
 * Sincroniza una terminal PIN sin exponer una clave privilegiada al navegador.
 * El EventSource sólo recibe una señal sin payload desde una ruta que vuelve a
 * validar la cookie HMAC; la ruta RSC carga después los datos ya acotados al
 * operador asignado. En la vista de administrador revalida su sesión y sale a
 * `rutaAlExpirar` si deja de ser válida.
 */
export function SincronizadorPisoRealtime({
  rutaAlExpirar = '/operador',
}: {
  rutaAlExpirar?: string;
}) {
  const router = useRouter();
  const clienteConsultas = useQueryClient();
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bloquearHastaRef = useRef(0);

  useEffect(() => {
    let desmontado = false;
    let eventos: EventSource | null = null;

    function ejecutarRefresco(): void {
      temporizadorRef.current = null;
      // La gracia puede haberse activado después de agendar el timer: se
      // comprueba al ejecutar, no solo al programar.
      const restante = bloquearHastaRef.current - Date.now();
      if (restante > 0) {
        programar(restante);
        return;
      }
      if (!desmontado) {
        void clienteConsultas.invalidateQueries({ queryKey: CLAVE_OCUPACION_INICIO });
        router.refresh();
      }
    }

    function programar(espera: number): void {
      // No reiniciar el temporizador: con varias escrituras seguidas, resetearlo
      // dejaría la invalidación sin dispararse.
      if (temporizadorRef.current !== null) return;
      temporizadorRef.current = setTimeout(ejecutarRefresco, espera);
    }

    function programarRefresco(): void {
      programar(MS_AGRUPACION_RAFAGA);
    }

    function bloquearRefrescoPorOperacionLocal(): void {
      bloquearHastaRef.current = Date.now() + MS_GRACIA_OPERACION_LOCAL;
    }

    function conectar(): void {
      eventos?.close();
      const fuente = new EventSource('/api/produccion-piso/sincronizacion');
      fuente.addEventListener('cambio', programarRefresco);
      fuente.addEventListener('open', programarRefresco);
      fuente.addEventListener('sesion_expirada', () => {
        router.replace(rutaAlExpirar);
      });
      eventos = fuente;
    }

    function alCambiarVisibilidad(): void {
      if (document.visibilityState !== 'visible') return;
      // Al dormir la tablet el stream puede haber quedado cerrado: se vuelve a
      // abrir para no perder cambios hasta la siguiente recarga manual.
      if (eventos === null || eventos.readyState === EventSource.CLOSED) {
        conectar();
      }
      programarRefresco();
    }

    conectar();
    window.addEventListener(EVENTO_OPERACION_LOCAL, bloquearRefrescoPorOperacionLocal);
    document.addEventListener('visibilitychange', alCambiarVisibilidad);

    return () => {
      desmontado = true;
      eventos?.close();
      eventos = null;
      window.removeEventListener(EVENTO_OPERACION_LOCAL, bloquearRefrescoPorOperacionLocal);
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
      if (temporizadorRef.current !== null) {
        clearTimeout(temporizadorRef.current);
        temporizadorRef.current = null;
      }
    };
  }, [router, clienteConsultas, rutaAlExpirar]);

  return null;
}
