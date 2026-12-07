/**
 * Prepara el payload del cierre de sesión sin reconstruirlo campo por campo.
 *
 * Los proveedores del detalle del operador envuelven la acción del servidor y
 * deben conservar todos los datos del cierre. Una lista blanca olvida los
 * campos nuevos (por ejemplo `usarHoraServidor` o `motivoExceso`) y el cierre
 * se ejecuta sin ellos en silencio.
 */
export function datosCierreParaAccion<T extends { sesionId: string }>(
  datos: T,
  metaProcesoId: string | null | undefined,
): T & { metaProcesoId?: string } {
  return {
    ...datos,
    ...(metaProcesoId ? { metaProcesoId } : {}),
  };
}
