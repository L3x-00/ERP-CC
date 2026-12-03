/**
 * Avance real por proceso: se calcula con lo declarado en
 * `registros_avance_partida` (expuesto como `hechoPiezas` en `metasProceso`),
 * no con `partidas_orden_produccion.cantidad_producida`, que solo acumula
 * cuando cierra la meta final. Así una orden con corte y doblez muestra lo
 * cortado aunque todavía no esté doblada.
 */

export interface MetaAvanceProceso {
  nombre: string;
  secuencia: number;
  hechoPiezas: number;
  metaPiezas: number;
}

export interface PartidaConAvanceProceso {
  metasProceso?: readonly MetaAvanceProceso[];
}

export interface AvanceProcesoOrden {
  nombre: string;
  secuencia: number;
  hechoPiezas: number;
  metaPiezas: number;
  porcentaje: number;
}

export interface AvanceMetaCorrida {
  hechoPiezas: number;
  metaPiezas: number;
}

/** Normaliza el nombre para emparejar la corrida con su meta sin distinguir caja. */
export function normalizarNombreProceso(nombre: string): string {
  return nombre.trim().toLocaleLowerCase('es');
}

/**
 * Avance de una partida en el proceso de la corrida. Devuelve null si la
 * partida no tiene desglose de metas o el proceso no aparece en su ruta.
 */
export function avanceProcesoDePartida(
  partida: PartidaConAvanceProceso,
  procesoNombre: string,
): AvanceMetaCorrida | null {
  const buscado = normalizarNombreProceso(procesoNombre);
  const meta = (partida.metasProceso ?? []).find(
    (actual) => normalizarNombreProceso(actual.nombre) === buscado,
  );
  return meta ? { hechoPiezas: meta.hechoPiezas, metaPiezas: meta.metaPiezas } : null;
}

/**
 * Suma el avance de todas las partidas por nombre de proceso, conservando el
 * orden de la ruta (la secuencia más temprana con la que aparece).
 */
export function avancesPorProceso(
  partidas: readonly PartidaConAvanceProceso[],
): AvanceProcesoOrden[] {
  const acumulado = new Map<string, AvanceProcesoOrden>();
  for (const partida of partidas) {
    for (const meta of partida.metasProceso ?? []) {
      const clave = normalizarNombreProceso(meta.nombre);
      const actual = acumulado.get(clave);
      if (actual) {
        actual.hechoPiezas += meta.hechoPiezas;
        actual.metaPiezas += meta.metaPiezas;
        actual.secuencia = Math.min(actual.secuencia, meta.secuencia);
      } else {
        acumulado.set(clave, {
          nombre: meta.nombre.trim(),
          secuencia: meta.secuencia,
          hechoPiezas: meta.hechoPiezas,
          metaPiezas: meta.metaPiezas,
          porcentaje: 0,
        });
      }
    }
  }

  return [...acumulado.values()]
    .map((proceso) => ({
      ...proceso,
      porcentaje: proceso.metaPiezas > 0
        ? Math.min((proceso.hechoPiezas / proceso.metaPiezas) * 100, 100)
        : 0,
    }))
    .sort((primero, segundo) => (
      primero.secuencia - segundo.secuencia
      || primero.nombre.localeCompare(segundo.nombre, 'es')
    ));
}
