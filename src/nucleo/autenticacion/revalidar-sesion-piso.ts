import type { UsuarioAutenticado } from '@/modulos/autenticacion/tipos/indice';
import { revalidacionPisoDebeExpirar } from './sesion';

export type FilaOperadorRevalidacion = { id: string; pinCambiadoEn: string | null };
export type FilaVigente = { id: string } | null;

export type EntradaRevalidacionPiso = {
  operador: { id: string; pinCambiadoEn?: string | null } | null;
  administrador: UsuarioAutenticado | null;
  administradorDirectoId: string | null;
  /** Vencimiento fijo de la delegación; `Infinity` para la terminal PIN. */
  expiraEnMs: number;
  ahora?: Date;
  consultarOperador: (
    id: string,
  ) => Promise<{ data: FilaOperadorRevalidacion | null; error: unknown }>;
  consultarAdministrador: (
    id: string,
  ) => Promise<{ data: FilaVigente; error: unknown }>;
};

/**
 * Revalida la sesión del relay SSE. Devuelve `true` solo cuando la sesión dejó
 * de ser válida de forma demostrable; un error de consulta se trata como
 * transitorio para no expulsar a la terminal por un corte de red.
 */
export async function revalidarSesionPiso(
  entrada: EntradaRevalidacionPiso,
): Promise<boolean> {
  const ahora = entrada.ahora ?? new Date();

  if (entrada.operador === null) {
    const id = entrada.administradorDirectoId;
    if (id === null) {
      return false;
    }
    const { data, error } = await entrada.consultarAdministrador(id);
    return revalidacionPisoDebeExpirar({
      rol: 'administrador',
      errorConsulta: error !== null && error !== undefined,
      administradorVigente: data !== null,
    });
  }

  const [operadorActual, administradorActual] = await Promise.all([
    entrada.consultarOperador(entrada.operador.id),
    entrada.administrador
      ? entrada.consultarAdministrador(entrada.administrador.id)
      : Promise.resolve({ data: { id: 'no-requerido' }, error: null }),
  ]);

  return revalidacionPisoDebeExpirar({
    rol: 'operador',
    errorConsulta: operadorActual.error != null || administradorActual.error != null,
    ahoraMs: ahora.getTime(),
    expiraEnMs: entrada.expiraEnMs,
    operadorActual: operadorActual.data === null
      ? null
      : { pinCambiadoEn: operadorActual.data.pinCambiadoEn },
    pinCambiadoEn: entrada.operador.pinCambiadoEn ?? null,
    administradorRequerido: entrada.administrador !== null,
    administradorVigente: administradorActual.data !== null,
  });
}
