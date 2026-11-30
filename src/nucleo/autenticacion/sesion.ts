import type { SesionOperador } from '@/modulos/autenticacion/tipos/indice';
import { MAXIMO_SESION_OPERADOR_MINUTOS } from './constantes';

/**
 * Sesión de operador de piso: cookie httpOnly firmada con HMAC-SHA256.
 * Usa Web Crypto API — compatible con Edge (middleware) y Node (Server Actions).
 */

/** Longitud mínima del secreto HMAC: 32 caracteres/bytes de entropía efectiva. */
const LONGITUD_MINIMA_SECRETO = 32;

function obtenerSecreto(): string {
  const secreto = process.env.SECRETO_SESION_OPERADOR;
  if (!secreto || secreto.length < LONGITUD_MINIMA_SECRETO) {
    throw new Error(
      'Falta variable de entorno SECRETO_SESION_OPERADOR o no alcanza la longitud mínima requerida',
    );
  }
  return secreto;
}

function aBase64Url(bytes: Uint8Array): string {
  let binario = '';
  bytes.forEach((byte) => {
    binario += String.fromCharCode(byte);
  });
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function desdeBase64Url(texto: string): Uint8Array<ArrayBuffer> {
  const base64 = texto.replace(/-/g, '+').replace(/_/g, '/');
  const binario = atob(base64);
  return Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0));
}

async function obtenerClaveHmac(usos: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(obtenerSecreto()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usos,
  );
}

/**
 * Serializa sesión de operador a valor de cookie firmado: `payload.firma`.
 */
export async function serializarSesionOperador(sesion: SesionOperador): Promise<string> {
  const payload = aBase64Url(new TextEncoder().encode(JSON.stringify(sesion)));
  const clave = await obtenerClaveHmac(['sign']);
  const firma = await crypto.subtle.sign('HMAC', clave, new TextEncoder().encode(payload));
  return `${payload}.${aBase64Url(new Uint8Array(firma))}`;
}

/**
 * Deserializa y verifica cookie de sesión de operador.
 * @returns SesionOperador o null si firma inválida o formato corrupto.
 */
export async function deserializarSesionOperador(
  valorCookie: string,
): Promise<SesionOperador | null> {
  const partes = valorCookie.split('.');
  if (partes.length !== 2) {
    return null;
  }

  const [payload, firma] = partes;

  try {
    const clave = await obtenerClaveHmac(['verify']);
    const valida = await crypto.subtle.verify(
      'HMAC',
      clave,
      desdeBase64Url(firma),
      new TextEncoder().encode(payload),
    );
    if (!valida) {
      return null;
    }

    const sesion = JSON.parse(
      new TextDecoder().decode(desdeBase64Url(payload)),
    ) as SesionOperador;

    if (!sesion.usuarioId || !sesion.iniciadaEn || !sesion.ultimaActividadEn || !sesion.timeoutMinutos) {
      return null;
    }

    if (sesion.modo !== undefined && sesion.modo !== 'pin' && sesion.modo !== 'delegada') {
      return null;
    }

    if (sesionOperadorEsDelegada(sesion)) {
      const expiracion = new Date(sesion.expiraEn ?? '').getTime();
      if (!sesion.administradorId || !sesion.nombreAdministrador
        || !sesion.motivoDelegacion || !Number.isFinite(expiracion)) {
        return null;
      }
    }

    return sesion;
  } catch {
    return null;
  }
}

/**
 * Verifica si la sesión de operador expiró.
 *
 * C10: la terminal de piso no caduca por tiempo. El operador conserva su sesión
 * hasta que pulsa «Salir» o rota su PIN (la cookie persistente sobrevive al
 * cierre del navegador); la revocación sigue vigente al rotar el PIN o
 * desactivar la cuenta. La vista delegada de un administrador mantiene su
 * vencimiento fijo.
 */
export function sesionOperadorExpirada(sesion: SesionOperador, ahora: Date = new Date()): boolean {
  if (!sesionOperadorEsDelegada(sesion)) {
    return false;
  }
  const expiraEn = new Date(sesion.expiraEn ?? '').getTime();
  return !Number.isFinite(expiraEn) || ahora.getTime() > expiraEn;
}

/** Las cookies previas a C5 no traen modo y conservan semantica de PIN. */
export function sesionOperadorEsDelegada(sesion: SesionOperador): boolean {
  return sesion.modo === 'delegada';
}

/**
 * Verifica la vigencia absoluta de la sesión desde `iniciadaEn`, sin importar
 * cuántas veces se haya renovado por actividad. Evita heredar la sesión de piso
 * entre turnos.
 *
 * C10: solo aplica a la vista delegada; la terminal PIN no vence por tiempo.
 */
export function sesionOperadorVencidaAbsoluta(
  sesion: SesionOperador,
  ahora: Date = new Date(),
): boolean {
  if (!sesionOperadorEsDelegada(sesion)) {
    return false;
  }
  const inicio = new Date(sesion.iniciadaEn).getTime();
  if (!Number.isFinite(inicio)) {
    return true;
  }
  return ahora.getTime() > inicio + MAXIMO_SESION_OPERADOR_MINUTOS * 60 * 1000;
}

/** Estado de la revalidación periódica del relay SSE de piso. */
export type RevalidacionPiso =
  | {
    rol: 'operador';
    /** La consulta a `usuarios` falló: no se puede afirmar que la sesión cayó. */
    errorConsulta: boolean;
    ahoraMs: number;
    /** Vencimiento fijo de la delegación; `Infinity` para la terminal PIN. */
    expiraEnMs: number;
    operadorActual: { pinCambiadoEn: string | null } | null;
    pinCambiadoEn: string | null;
    /** La sesión es delegada: además del operador, el administrador debe seguir vigente. */
    administradorRequerido: boolean;
    administradorVigente: boolean;
  }
  | {
    rol: 'administrador';
    /** La consulta al administrador falló: no se puede afirmar que la sesión cayó. */
    errorConsulta: boolean;
    administradorVigente: boolean;
  };

/**
 * Decide si la revalidación periódica debe cerrar la terminal de piso.
 *
 * Un error transitorio de consulta no expulsa: la conexión se reconecta y la
 * siguiente petición vuelve a validar (las mutaciones siguen bloqueadas por el
 * servidor). Solo expulsa una fila ausente, un PIN rotado, una delegación
 * vencida o un administrador requerido que dejó de ser válido.
 */
export function revalidacionPisoDebeExpirar(estado: RevalidacionPiso): boolean {
  if (estado.errorConsulta) {
    return false;
  }

  if (estado.rol === 'administrador') {
    return !estado.administradorVigente;
  }

  if (estado.ahoraMs >= estado.expiraEnMs) {
    return true;
  }
  if (estado.operadorActual === null) {
    return true;
  }
  if ((estado.operadorActual.pinCambiadoEn ?? null) !== (estado.pinCambiadoEn ?? null)) {
    return true;
  }
  return estado.administradorRequerido && !estado.administradorVigente;
}

/** Una rotación de PIN revoca las cookies emitidas con el PIN anterior. */
export function sesionOperadorRevocadaPorPin(
  sesion: SesionOperador,
  pinCambiadoEn: string | null,
): boolean {
  // La versión exacta evita falsos permisos por precisión de milisegundos o
  // diferencias de reloj entre el servidor Next y Postgres.
  return (sesion.pinCambiadoEn ?? null) !== (pinCambiadoEn ?? null);
}
