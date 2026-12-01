import type { PartidaProgramablePlaneacion } from '@/modulos/planeacion/componentes/panel-asignacion-planeacion';
import type { OperacionProgramablePartida } from '@/modulos/planeacion/tipos/planeacion';

export interface SugerenciaLotePlaneacion {
  clave: string;
  ordenId: string;
  procesoNombre: string;
  materialCodigo: string;
  espesorMm: number;
  items: { partidaId: string; etiqueta: string; cantidad: number }[];
  mensaje: string;
}

interface EntradaLote extends OperacionProgramablePartida {
  ordenId: string;
  partidaId: string;
  etiqueta: string;
}

function motivoNoAgrupable(operacion: OperacionProgramablePartida): string | null {
  if (operacion.secuencia !== 1) return 'no es el proceso inicial del ítem';
  if (!operacion.materialId) return 'el ítem no tiene material';
  if (operacion.espesorMm == null) return 'no se pudo confirmar el calibre del material';
  if ((operacion.pendientePiezas ?? 0) <= 0) return 'no hay piezas pendientes';
  if (operacion.sesionActiva) return 'ya tiene una sesión activa';
  if (operacion.reclamada) return 'ya está reclamada';
  if (operacion.loteId) return 'ya está en un lote';
  if (operacion.horasEstimadasSugeridas == null) return 'no hay duración válida del ruteo';
  if (!operacion.recursoIdSugerido || !operacion.fechaProgramadaSugerida) {
    return 'no hay recurso o fecha sugeridos';
  }
  return null;
}

/**
 * Misma regla que el piso: 2+ ítems de una orden con material, calibre y
 * proceso inicial iguales, sin sesión, reclamo ni lote, con tiempo y capacidad
 * sugeridos. No escribe en la base; solo alimenta el botón de Planeación.
 */
export function sugerenciasLotePlaneacion(
  partidas: readonly PartidaProgramablePlaneacion[],
): SugerenciaLotePlaneacion[] {
  const elegibles: EntradaLote[] = [];
  for (const partida of partidas) {
    for (const operacion of partida.operaciones) {
      if (motivoNoAgrupable(operacion) !== null) continue;
      elegibles.push({
        ...operacion,
        ordenId: partida.ordenId,
        partidaId: partida.partidaId,
        etiqueta: partida.etiqueta,
      });
    }
  }

  const grupos = new Map<string, EntradaLote[]>();
  for (const operacion of elegibles) {
    // D1: el lote es un solo bloque físico. Si cambia el equipo o el día, se
    // sugiere otro lote; el servidor lo revalida aunque la vista cambie.
    const clave = [
      operacion.ordenId,
      operacion.materialId,
      operacion.espesorMm,
      operacion.nombre,
      operacion.recursoIdSugerido,
      operacion.fechaProgramadaSugerida,
    ].join('|');
    const actuales = grupos.get(clave) ?? [];
    actuales.push(operacion);
    grupos.set(clave, actuales);
  }

  return [...grupos.entries()]
    .filter(([, items]) => items.length >= 2)
    .map(([clave, items]) => {
      const primero = items[0]!;
      return {
        clave,
        ordenId: primero.ordenId,
        procesoNombre: primero.nombre,
        materialCodigo: primero.materialCodigo ?? '',
        espesorMm: primero.espesorMm!,
        items: items.map((item) => ({
          partidaId: item.partidaId,
          etiqueta: item.etiqueta,
          cantidad: item.pendientePiezas!,
        })),
        mensaje: `${items.length} ítems comparten ${primero.nombre} en ${primero.materialCodigo ?? 'el mismo material'} (calibre ${primero.espesorMm} mm). Pueden trabajarse en un lote.`,
      };
    });
}
