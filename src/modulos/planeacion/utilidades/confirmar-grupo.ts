/** Nunca sustituir un responsable ni decidir entre candidatos equivalentes. */
export function responsableSugerido(habilitados: string[], actual: string | null) {
  if (actual) return habilitados.includes(actual) ? actual : null;
  return habilitados.length === 1 ? habilitados[0] : null;
}

/** Cada operación se valida bajo el bloqueo existente de capacidad del servidor. */
export async function confirmarGrupo<T>(filas: readonly T[], confirmar: (fila:T) => Promise<{exito:boolean;error?:string}>) {
  let guardadas = 0;
  for (const fila of filas) {
    try {
      const respuesta = await confirmar(fila);
      if (!respuesta.exito) return {guardadas, error:respuesta.error ?? 'Revisa el horario y la disponibilidad.'};
      guardadas++;
    } catch {
      return {guardadas, error:'Se perdió la conexión. Actualiza el calendario antes de volver a confirmar.'};
    }
  }
  return {guardadas, error:null};
}
