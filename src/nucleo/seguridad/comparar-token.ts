import { timingSafeEqual } from 'node:crypto';

/**
 * Compara dos tokens en tiempo constante.
 *
 * `timingSafeEqual` lanza si los búferes miden distinto, así que la longitud se
 * comprueba antes: el resultado es `false` en ese caso y no se filtra el largo
 * por una excepción.
 */
export function compararTokenSeguro(esperado: string, recibido: string): boolean {
  const buferEsperado = Buffer.from(esperado);
  const buferRecibido = Buffer.from(recibido);
  if (buferEsperado.length !== buferRecibido.length) return false;
  return timingSafeEqual(buferEsperado, buferRecibido);
}
