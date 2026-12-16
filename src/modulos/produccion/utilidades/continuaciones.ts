import type { ProcesoEspacioOperador as Proceso } from '../tipos/espacio-operador';

/** Recorre cada pieza del lote, no el nombre de la estación ni la posición visual. */
export function continuaciones(procesos: readonly Proceso[], titular: string, recientes: readonly string[] = []): Proceso[] {
  const rutas = new Map<string, Proceso[]>();
  for (const p of procesos) {
    const ruta = rutas.get(p.partidaId) ?? [];
    ruta.push(p);
    rutas.set(p.partidaId, ruta);
  }
  const lista: Proceso[] = [];
  for (const ruta of rutas.values()) {
    ruta.sort((a,b) => a.secuencia - b.secuencia);
    const siguiente = ruta.find(p => !p.procesoCompleto);
    if (!siguiente || siguiente.esExterno || siguiente.pendientePiezas <= 0 ||
        siguiente.piezasDisponibles === 0 || siguiente.sesionActiva || siguiente.equipoOcupadoPor ||
        siguiente.pendienteActualizacionAvance || !siguiente.puedeIniciar ||
        (siguiente.reclamo && !siguiente.reclamadoPorMi) ||
        (siguiente.responsableId && siguiente.responsableId !== titular && !siguiente.reclamadoPorMi)) continue;
    const previo = ruta[ruta.indexOf(siguiente) - 1];
    const propio = previo?.sesiones?.some(s => s.operadorId === titular && !s.sesionInvalida);
    if (propio || recientes.includes(siguiente.partidaId) || siguiente.reclamadoPorMi ||
        siguiente.responsableId === titular) lista.push(siguiente);
  }
  return lista.sort((a,b) => Number(recientes.includes(b.partidaId)) - Number(recientes.includes(a.partidaId))
    || Number(Boolean(b.procesoPrevioNombre)) - Number(Boolean(a.procesoPrevioNombre))
    || (a.fechaCompromiso ?? '').localeCompare(b.fechaCompromiso ?? ''));
}
