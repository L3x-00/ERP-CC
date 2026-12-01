import type { ProcesoEspacioOperador } from '@/modulos/produccion/tipos/espacio-operador';

/** Sugerencia de lote: ítems de una misma orden con material, calibre y proceso inicial iguales. */
export interface SugerenciaCorrida {
  clave: string;
  ordenId: string;
  materialCodigo: string;
  espesorMm: number;
  procesoNombre: string;
  procesos: ProcesoEspacioOperador[];
  mensaje: string;
}

/** Motivo por el que un proceso no puede entrar en una sugerencia, o null si puede. */
export function motivoNoAgrupable(proceso: ProcesoEspacioOperador): string | null {
  if (proceso.secuencia !== 1) return 'no es el proceso inicial del ítem';
  if (!proceso.material) return 'el ítem no tiene material';
  if (proceso.material.espesorMm == null) return 'no se pudo confirmar el calibre del material';
  if (proceso.procesoCompleto || proceso.pendientePiezas <= 0) return 'no hay piezas pendientes';
  if (proceso.sesionActiva) return 'ya tiene una sesión activa';
  if (proceso.reclamo) return 'ya está reclamado';
  if (proceso.loteId) return `ya está en el lote ${proceso.loteCodigo ?? ''}`.trim();
  return null;
}

function listaItems(procesos: readonly ProcesoEspacioOperador[]): string {
  const nombres = procesos.map(
    (proceso) => `${proceso.codigoPieza} (${proceso.descripcion ?? 'pieza'})`,
  );
  if (nombres.length <= 2) return nombres.join(' y ');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/**
 * Sugerencias para agrupar el proceso inicial de varios ítems en una corrida.
 * El cliente decide: esto solo lee el tablero, no escribe en la base.
 */
export function sugerenciasDeAgrupacion(
  procesos: readonly ProcesoEspacioOperador[],
): SugerenciaCorrida[] {
  const elegibles = procesos.filter((proceso) => motivoNoAgrupable(proceso) === null);
  const grupos = new Map<string, ProcesoEspacioOperador[]>();
  for (const proceso of elegibles) {
    const material = proceso.material!;
    const clave = [proceso.ordenId, material.id, material.espesorMm, proceso.procesoNombre].join('|');
    const actuales = grupos.get(clave) ?? [];
    actuales.push(proceso);
    grupos.set(clave, actuales);
  }

  return [...grupos.entries()]
    .filter(([, agrupados]) => agrupados.length >= 2)
    .map(([clave, agrupados]) => {
      const primero = agrupados[0]!;
      const material = primero.material!;
      return {
        clave,
        ordenId: primero.ordenId,
        materialCodigo: material.codigo,
        espesorMm: material.espesorMm!,
        procesoNombre: primero.procesoNombre,
        procesos: agrupados,
        mensaje: `El ${listaItems(agrupados)} comparten el proceso de ${primero.procesoNombre} en el mismo material (${material.codigo}, calibre ${material.espesorMm} mm). Puede iniciarlos en una misma corrida.`,
      };
    });
}

/**
 * Obs. 2026-12-01: cuando un ítem es el proceso inicial pero la regla impide
 * agruparlo con los demás (material o calibre distinto), explica el motivo en
 * pantalla para que el operador no busque un botón que no existe. Devuelve
 * `null` si no aplica o si ya hay otra causa visible.
 */
export function motivoSinSugerenciaLote(
  proceso: ProcesoEspacioOperador,
  procesos: readonly ProcesoEspacioOperador[],
): string | null {
  const companeros = procesos.filter((otro) => (
    otro.id !== proceso.id
    && otro.ordenId === proceso.ordenId
    && otro.secuencia === 1
    && otro.procesoNombre === proceso.procesoNombre
  ));
  if (companeros.length === 0) return null;

  // Otras causas (reclamo, sesión, lote, sin piezas) ya tienen su propio aviso.
  const motivoPropio = motivoNoAgrupable(proceso);
  if (motivoPropio !== null) {
    if (motivoPropio === 'el ítem no tiene material'
      || motivoPropio === 'no se pudo confirmar el calibre del material') {
      return 'No se puede crear un lote con este ítem: falta confirmar su material y calibre. '
        + 'Puedes procesarlo por separado o pedir a Planeación que complete el material.';
    }
    return null;
  }

  const material = proceso.material!;

  // Solo compara con ítems que realmente podrían agruparse: si el compañero ya
  // está en un lote o sin piezas, la causa del bloqueo es otra.
  const elegibles = companeros.filter((otro) => motivoNoAgrupable(otro) === null);
  if (elegibles.length === 0) return null;

  const distintos = elegibles.filter((otro) => (
    otro.material!.id !== material.id
    || otro.material!.espesorMm !== material.espesorMm
  ));
  if (distintos.length === 0) return null;

  const detalle = distintos
    .slice(0, 2)
    .map((otro) => `${otro.codigoPieza} usa ${otro.material!.codigo} `
      + `(calibre ${otro.material!.espesorMm} mm)`)
    .join('; ');
  const resto = distintos.length > 2 ? ` y ${distintos.length - 2} ítem(s) más` : '';

  return 'No se puede crear un lote con este ítem: la regla exige el mismo material y calibre. '
    + `${detalle}${resto}; este ítem usa ${material.codigo} (calibre ${material.espesorMm} mm). `
    + 'Puedes procesarlos por separado.';
}
