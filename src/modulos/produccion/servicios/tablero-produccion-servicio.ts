import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import {
  COLUMNAS_ORDEN_OPERATIVA,
  COLUMNAS_PARTIDA_OPERATIVA,
  filaAOrdenOperativa,
  filaAPartida,
  type OrdenOperativa,
  type Partida,
} from '@/modulos/ordenes/tipos/ordenes';
import {
  COLUMNAS_PROGRAMACION_AREA,
  COLUMNAS_RECURSO_PLANEACION_OPERATIVO,
  filaAProgramacionArea,
  filaARecursoPlaneacion,
  type ProgramacionArea,
  type RecursoPlaneacion,
} from '@/modulos/planeacion/tipos/indice';
import {
  COLUMNAS_SESION_TRABAJO_OPERATIVA,
  calcularDisponibilidadProcesos,
  filaAMetaProcesoPartida,
  filaANotaEntrega,
  filaASesionTrabajo,
  type EstadoKanbanProduccion,
  type FilaSesionTrabajoOperativa,
  type MetaProcesoPartida,
  type NotaEntrega,
  type SesionTrabajo,
} from '@/modulos/produccion/tipos/indice';
import { codigosFamiliaArea } from '@/modulos/produccion/utilidades/indice';
import { pausarSesionesJornadaExcedidaServicio } from '@/modulos/produccion/servicios/corridas-servicio';
import { obtenerLotesTableroServicio } from '@/modulos/produccion/servicios/lotes-tablero-servicio';
import type { LoteTablero } from '@/modulos/produccion/tipos/corridas';
import type { ConsultarTableroProduccionInput } from '@/modulos/produccion/validaciones/indice';
import { dividirEnLotes } from '@/modulos/ordenes/utilidades/lotes';
import { ordenConcluida } from '@/modulos/ordenes/utilidades/conclusion-orden';

/** PRD-09: hecho/meta/pendiente/porcentaje de una pareja partida×proceso. */
export interface MetaProcesoAvance extends MetaProcesoPartida {
  hechoPiezas: number;
  pendientePiezas: number;
  porcentaje: number;
  esFinal: boolean;
  /** Piezas terminadas por el proceso anterior disponibles para esta etapa. */
  disponiblePiezas: number | null;
  procesoPrevioNombre: string | null;
}

export interface PartidaTableroProduccion extends Partida {
  cantidadEntregada: number;
  programaciones: ProgramacionArea[];
  /** Vacío en trabajos históricos sin desglose de procesos. */
  metasProceso: MetaProcesoAvance[];
  /** Ficha de la orden: material y medidas vigentes del catálogo (solo lectura). */
  materialCodigo?: string | null;
  materialNombre?: string | null;
  materialUnidad?: string | null;
  materialAnchoMm?: number | null;
  materialLargoMm?: number | null;
}

export interface OrdenTableroProduccion extends OrdenOperativa {
  estadoKanban: EstadoKanbanProduccion;
  partidas: PartidaTableroProduccion[];
  sesiones: SesionTrabajo[];
  notasEntrega: NotaEntrega[];
  /** Nombre comercial resuelto; el UUID nunca se muestra en la interfaz. */
  clienteNombre?: string;
}

/** OBS-14: entrada mínima del catálogo de taller para etiquetas y filtro. */
export interface AreaCatalogoProduccion {
  codigo: string;
  nombre: string;
  padreCodigo: string | null;
  areaPlaneacion: string | null;
}

export interface DatosTableroProduccion {
  ordenes: OrdenTableroProduccion[];
  /** Lotes en curso, visibles en «En proceso» aunque aún no tengan sesión. */
  lotes: LoteTablero[];
  recursos: RecursoPlaneacion[];
  /** Catálogo de taller para resolver nombres y filtrar por área. */
  areas?: AreaCatalogoProduccion[];
  /** OBS-09: nombre del operador asignado, por `operador_asignado_id`. */
  responsables?: Record<string, string>;
}

/**
 * Códigos aceptados por el filtro de área: la familia completa del área macro
 * seleccionada, resuelta por ancestros (A06). Delega en el helper compartido
 * con la terminal de piso para que servidor y cliente filtren igual.
 */
export function codigosAreaFiltrada(
  catalogo: readonly AreaCatalogoProduccion[],
  areaCodigo: string,
): Set<string> {
  return codigosFamiliaArea(catalogo, areaCodigo);
}

/**
 * PRD-09: con metas, la partida solo está completa cuando todas las parejas
 * partida×proceso alcanzaron su meta; sin desglose se conserva la comparación
 * física histórica.
 */
export function partidaProduccionCompleta(partida: PartidaTableroProduccion): boolean {
  if (partida.metasProceso.length > 0) {
    return partida.metasProceso.every((meta) => meta.hechoPiezas >= meta.metaPiezas);
  }
  return partida.cantidadProducida >= partida.cantidadSolicitada;
}

/** Deriva una columna de UI desde hechos persistidos; no escribe etiquetas en la OP. */
export function obtenerEstadoKanbanProduccion(
  orden: OrdenOperativa,
  partidas: readonly PartidaTableroProduccion[],
  sesiones: readonly SesionTrabajo[],
): EstadoKanbanProduccion {
  const todasEntregadas = partidas.length > 0 && partidas.every(
    (partida) => partida.cantidadEntregada >= partida.cantidadSolicitada,
  );
  if (todasEntregadas) return 'entregada';

  const todasCompletadas = partidas.length > 0 && partidas.every(partidaProduccionCompleta);
  if (todasCompletadas || ordenConcluida(orden)) return 'lista';

  if (sesiones.some((sesion) => sesion.estadoSesion === 'activa')) return 'en_proceso';
  const sesionMasReciente = [...sesiones].sort((primera, segunda) => (
    segunda.actualizadoEn.localeCompare(primera.actualizadoEn)
  ))[0];
  if (
    (sesionMasReciente?.estadoSesion === 'pausada' && !sesionMasReciente.recursoLiberado)
    || orden.estado === 'pausada'
  ) return 'pausada';
  if (orden.estado === 'en_proceso') return 'en_proceso';
  return 'bandeja';
}

/** PostgREST limita cada respuesta; paginar evita recortar el historial de producción. */
async function obtenerTodasLasSesiones(
  cliente: SupabaseClient<Database>,
  ordenId?: string,
) {
  const sesiones: FilaSesionTrabajoOperativa[] = [];
  const TAMANO_PAGINA = 500;
  for (let inicio = 0; ; inicio += TAMANO_PAGINA) {
    let consulta = cliente.from('sesiones_trabajo')
      .select(COLUMNAS_SESION_TRABAJO_OPERATIVA)
      .order('creado_en').order('id');
    if (ordenId) consulta = consulta.eq('orden_id', ordenId);
    const { data, error } = await consulta.range(inicio, inicio + TAMANO_PAGINA - 1);
    if (error) throw new Error(`No se pudo cargar el historial de Producción: ${error.message}`);
    sesiones.push(...(data ?? []));
    if (!data || data.length < TAMANO_PAGINA) break;
  }
  return sesiones;
}

/**
 * PRD-09: solo interesan los avances atribuidos a una meta de proceso; los
 * registros históricos sin meta se resumen en la cantidad física de la partida.
 */
async function obtenerAvancesProceso(cliente: SupabaseClient<Database>) {
  const avances: {
    meta_proceso_id: string;
    cantidad_producida: number;
    cantidad_consumida: number;
  }[] = [];
  const TAMANO_PAGINA = 1000;
  for (let inicio = 0; ; inicio += TAMANO_PAGINA) {
    const { data, error } = await cliente.from('registros_avance_partida')
      .select('meta_proceso_id, cantidad_producida, cantidad_consumida')
      .not('meta_proceso_id', 'is', null)
      .order('id')
      .range(inicio, inicio + TAMANO_PAGINA - 1);
    if (error) throw new Error(`No se pudo cargar el avance por proceso: ${error.message}`);
    for (const avance of data ?? []) {
      if (avance.meta_proceso_id) {
        const producidas = Number(avance.cantidad_producida);
        const consumidas = Number(avance.cantidad_consumida);
        avances.push({
          meta_proceso_id: avance.meta_proceso_id,
          cantidad_producida: producidas,
          // C17: los históricos sin consumo descuentan lo producido.
          cantidad_consumida: consumidas > 0 ? consumidas : producidas,
        });
      }
    }
    if (!data || data.length < TAMANO_PAGINA) break;
  }
  return avances;
}

/**
 * Proyección de tablero sin N+1. La parcialidad y el estado de entrega se
 * derivan del historial inmutable, nunca del payload Realtime ni de Zustand.
 */
export async function obtenerDatosTableroProduccionServicio(
  cliente: SupabaseClient<Database>,
  filtros: ConsultarTableroProduccionInput,
  admin?: SupabaseClient<Database>,
): Promise<DatosTableroProduccion> {
  // C15: el tablero interno también refleja la pausa por jornada aunque nadie
  // abra la ficha del operador. Es idempotente y un fallo no bloquea la lectura.
  if (admin) {
    try {
      await pausarSesionesJornadaExcedidaServicio(admin, { operadorId: null });
    } catch (error) {
      console.error('[PRODUCCION] No se pudieron pausar las sesiones vencidas:', error);
    }
  }

  const resultadoCatalogo = admin
    ? await admin
        .from('areas_trabajo_config')
        .select('codigo, nombre, padre_codigo, area_planeacion')
        .order('orden')
        .order('nombre')
    : { data: [], error: null };

  const consultaOrdenes = (() => {
    let consulta = cliente
      .from('ordenes_produccion')
      .select(COLUMNAS_ORDEN_OPERATIVA)
      .neq('estado', 'cancelada');
    if (filtros.ordenId) consulta = consulta.eq('id', filtros.ordenId);
    return consulta.order('fecha_compromiso');
  })();
  const consultaPartidas = (() => {
    let consulta = cliente.from('partidas_orden_produccion').select(COLUMNAS_PARTIDA_OPERATIVA);
    if (filtros.ordenId) consulta = consulta.eq('orden_id', filtros.ordenId);
    return consulta.order('creado_en');
  })();
  const consultaProgramaciones = (() => {
    let consulta = cliente
      .from('programacion_areas')
      .select(COLUMNAS_PROGRAMACION_AREA)
      .neq('estado_planeacion', 'cancelada');
    if (filtros.ordenId) consulta = consulta.eq('orden_id', filtros.ordenId);
    return consulta.order('secuencia');
  })();
  const consultaNotas = (() => {
    let consulta = cliente
      .from('notas_entrega')
      .select('id, orden_id, folio, folio_sii, recibido_por, firma_cliente_url, es_parcial, creado_por, creado_en, estado')
      .order('creado_en', { ascending: false });
    if (filtros.ordenId) consulta = consulta.eq('orden_id', filtros.ordenId);
    return consulta;
  })();

  const [resultadoOrdenes, resultadoPartidas, resultadoProgramaciones, sesiones, resultadoNotas, resultadoRenglones, resultadoRecursos, resultadoMetas, avancesProceso] = await Promise.all([
    consultaOrdenes,
    consultaPartidas,
    consultaProgramaciones,
    obtenerTodasLasSesiones(cliente, filtros.ordenId),
    consultaNotas,
    cliente
      .from('partidas_nota_entrega')
      .select('id, nota_entrega_id, partida_id, cantidad_entregada, cantidad_solicitada'),
    cliente
      .from('recursos_planeacion')
      .select(COLUMNAS_RECURSO_PLANEACION_OPERATIVO)
      .eq('activo', true)
      .order('codigo'),
    cliente
      .from('metas_proceso_partida')
      .select('id, partida_id, secuencia, nombre, meta_piezas')
      .order('partida_id')
      .order('secuencia'),
    obtenerAvancesProceso(cliente),
  ]);

  const error = [
    resultadoCatalogo.error,
    resultadoOrdenes.error,
    resultadoPartidas.error,
    resultadoProgramaciones.error,
    resultadoNotas.error,
    resultadoRenglones.error,
    resultadoRecursos.error,
    resultadoMetas.error,
  ].find((actual) => actual !== null);
  if (error) throw new Error(`No se pudo cargar el tablero de Producción: ${error.message}`);

  // Ficha de la orden: nombre del cliente y material/medidas del catálogo. Son
  // lecturas de apoyo (sin cambios de esquema) para no mostrar UUID ni obligar
  // al supervisor a abrir Órdenes o Materiales para entender la pieza.
  const partidasFilas = (resultadoPartidas.data ?? []).map(filaAPartida);
  const clienteIds = [...new Set((resultadoOrdenes.data ?? []).map((orden) => orden.cliente_id))];
  const materialIds = [
    ...new Set(
      partidasFilas
        .map((partida) => partida.materialId)
        .filter((valor): valor is string => valor !== null),
    ),
  ];
  // Nombre de cliente y material son etiquetas de apoyo: la RLS de catálogo no
  // siempre se expone al piso, así que se resuelven con el cliente admin cuando
  // está disponible (mismo criterio que áreas y nombres de responsables).
  const clienteEtiquetas = admin ?? cliente;
  const [respuestasClientes, respuestasMateriales] = await Promise.all([
    Promise.all(
      dividirEnLotes(clienteIds).map((lote) =>
        clienteEtiquetas.from('clientes').select('id, razon_social, nombre_comercial').in('id', lote),
      ),
    ),
    Promise.all(
      dividirEnLotes(materialIds).map((lote) =>
        clienteEtiquetas
          .from('catalogo_materiales')
          .select('id, codigo, nombre, unidad_base, ancho_mm, largo_mm')
          .in('id', lote),
      ),
    ),
  ]);
  const errorClientes = respuestasClientes.find((respuesta) => respuesta.error)?.error;
  if (errorClientes) {
    throw new Error(`No se pudo cargar el tablero de Producción: ${errorClientes.message}`);
  }
  const errorMateriales = respuestasMateriales.find((respuesta) => respuesta.error)?.error;
  if (errorMateriales) {
    throw new Error(`No se pudo cargar el tablero de Producción: ${errorMateriales.message}`);
  }
  const clientesPorId = new Map(
    respuestasClientes.flatMap((respuesta) => respuesta.data ?? []).map((registro) => [registro.id, registro]),
  );
  const materialesPorId = new Map(
    respuestasMateriales.flatMap((respuesta) => respuesta.data ?? []).map((registro) => [registro.id, registro]),
  );

  const areas: AreaCatalogoProduccion[] = (resultadoCatalogo.data ?? []).map((fila) => ({
    codigo: fila.codigo,
    nombre: fila.nombre,
    padreCodigo: fila.padre_codigo,
    areaPlaneacion: fila.area_planeacion,
  }));
  const codigosAceptados = filtros.areaCodigo
    ? codigosAreaFiltrada(areas, filtros.areaCodigo)
    : null;

  const recursos = (resultadoRecursos.data ?? []).map((recurso) => filaARecursoPlaneacion(recurso));
  const programacionesPorPartida = new Map<string, ProgramacionArea[]>();
  for (const programacion of (resultadoProgramaciones.data ?? []).map(filaAProgramacionArea)) {
    if (filtros.recursoId && programacion.recursoId !== filtros.recursoId) continue;
    const actuales = programacionesPorPartida.get(programacion.partidaId) ?? [];
    actuales.push(programacion);
    programacionesPorPartida.set(programacion.partidaId, actuales);
  }

  const cantidadEntregadaPorPartida = new Map<string, number>();
  // AUD-14: las notas ANULADAS no cuentan como entregadas.
  const notasVigentes = new Set(
    (resultadoNotas.data ?? [])
      .filter((nota) => nota.estado !== 'ANULADA')
      .map((nota) => nota.id),
  );
  for (const renglon of resultadoRenglones.data ?? []) {
    if (!notasVigentes.has(renglon.nota_entrega_id)) continue;
    cantidadEntregadaPorPartida.set(
      renglon.partida_id,
      (cantidadEntregadaPorPartida.get(renglon.partida_id) ?? 0) + Number(renglon.cantidad_entregada),
    );
  }

  // PRD-09: metas ordenadas por partida y suma de avances por pareja partida×proceso.
  const metasPorPartida = new Map<string, MetaProcesoPartida[]>();
  for (const meta of (resultadoMetas.data ?? []).map(filaAMetaProcesoPartida)) {
    const actuales = metasPorPartida.get(meta.partidaId) ?? [];
    actuales.push(meta);
    metasPorPartida.set(meta.partidaId, actuales);
  }
  const hechoPorMeta = new Map<string, number>();
  const consumidoPorMeta = new Map<string, number>();
  for (const avance of avancesProceso) {
    hechoPorMeta.set(
      avance.meta_proceso_id,
      (hechoPorMeta.get(avance.meta_proceso_id) ?? 0) + avance.cantidad_producida,
    );
    consumidoPorMeta.set(
      avance.meta_proceso_id,
      (consumidoPorMeta.get(avance.meta_proceso_id) ?? 0) + avance.cantidad_consumida,
    );
  }

  const partidasPorOrden = new Map<string, PartidaTableroProduccion[]>();
  for (const partida of partidasFilas) {
    // OBS-09: la cola por área solo considera la familia del área elegida.
    if (codigosAceptados && !codigosAceptados.has(partida.areaTrabajoCodigo ?? '')) continue;
    const actuales = partidasPorOrden.get(partida.ordenId) ?? [];
    const metas = metasPorPartida.get(partida.id) ?? [];
    const material = partida.materialId ? materialesPorId.get(partida.materialId) : undefined;
    const ultimaSecuencia = metas.reduce((maxima, meta) => Math.max(maxima, meta.secuencia), 0);
    const disponibilidad = calcularDisponibilidadProcesos(
      metas.map((meta) => ({
        id: meta.id,
        secuencia: meta.secuencia,
        nombre: meta.nombre,
        hechoPiezas: hechoPorMeta.get(meta.id) ?? 0,
        consumidoPiezas: consumidoPorMeta.get(meta.id) ?? (hechoPorMeta.get(meta.id) ?? 0),
      })),
    );
    actuales.push({
      ...partida,
      cantidadEntregada: cantidadEntregadaPorPartida.get(partida.id) ?? 0,
      programaciones: programacionesPorPartida.get(partida.id) ?? [],
      materialCodigo: material?.codigo ?? null,
      materialNombre: material?.nombre ?? null,
      materialUnidad: material?.unidad_base ?? null,
      materialAnchoMm: material?.ancho_mm === null || material?.ancho_mm === undefined
        ? null
        : Number(material.ancho_mm),
      materialLargoMm: material?.largo_mm === null || material?.largo_mm === undefined
        ? null
        : Number(material.largo_mm),
      metasProceso: metas.map((meta) => {
        const hechoPiezas = hechoPorMeta.get(meta.id) ?? 0;
        const disponible = disponibilidad.get(meta.id);
        return {
          ...meta,
          hechoPiezas,
          pendientePiezas: Math.max(meta.metaPiezas - hechoPiezas, 0),
          porcentaje: meta.metaPiezas > 0
            ? Math.min((hechoPiezas / meta.metaPiezas) * 100, 100)
            : 0,
          esFinal: meta.secuencia === ultimaSecuencia,
          disponiblePiezas: disponible?.disponiblePiezas ?? null,
          procesoPrevioNombre: disponible?.procesoPrevioNombre ?? null,
        };
      }),
    });
    partidasPorOrden.set(partida.ordenId, actuales);
  }

  // OBS-09: nombre del responsable para las tarjetas (los IDs no se muestran).
  const responsables: Record<string, string> = {};
  const operadorIds = [
    ...new Set(
      [...partidasFilas.map((partida) => partida.operadorAsignadoId),
        ...sesiones.map((sesion) => sesion.operador_id)]
        .filter((valor): valor is string => valor !== null),
    ),
  ];
  if (admin && operadorIds.length > 0) {
    const { data: operadores, error: errorOperadores } = await admin
      .from('usuarios')
      .select('id, nombre_completo')
      .in('id', operadorIds);
    if (errorOperadores) {
      throw new Error(`No se pudo cargar el tablero de Producción: ${errorOperadores.message}`);
    }
    for (const operador of operadores ?? []) {
      responsables[operador.id] = operador.nombre_completo;
    }
  }

  const sesionesPorOrden = new Map<string, SesionTrabajo[]>();
  for (const sesion of sesiones.map(filaASesionTrabajo)) {
    const actuales = sesionesPorOrden.get(sesion.ordenId) ?? [];
    actuales.push(sesion);
    sesionesPorOrden.set(sesion.ordenId, actuales);
  }
  const notasPorOrden = new Map<string, NotaEntrega[]>();
  for (const nota of (resultadoNotas.data ?? []).map(filaANotaEntrega)) {
    const actuales = notasPorOrden.get(nota.ordenId) ?? [];
    actuales.push(nota);
    notasPorOrden.set(nota.ordenId, actuales);
  }

  const todasLasOrdenes = (resultadoOrdenes.data ?? []).map(filaAOrdenOperativa).map((orden) => {
    const partidas = partidasPorOrden.get(orden.id) ?? [];
    const sesiones = sesionesPorOrden.get(orden.id) ?? [];
    return {
      ...orden,
      clienteNombre:
        clientesPorId.get(orden.clienteId)?.nombre_comercial
        || clientesPorId.get(orden.clienteId)?.razon_social
        || 'Cliente',
      partidas,
      sesiones,
      notasEntrega: notasPorOrden.get(orden.id) ?? [],
      estadoKanban: obtenerEstadoKanbanProduccion(orden, partidas, sesiones),
    };
  });
  const ordenes = todasLasOrdenes.filter((orden) => {
    if (filtros.recursoId && !orden.partidas.some((partida) => partida.programaciones.length > 0)) {
      return false;
    }
    // OBS-09: con filtro de área, la orden sin partidas de esa familia no entra.
    if (codigosAceptados && orden.partidas.length === 0) {
      return false;
    }
    return !filtros.estados || filtros.estados.length === 0 || filtros.estados.includes(orden.estadoKanban);
  });

  // Los lotes no tienen sesión hasta que se operan: sin esta lectura explícita
  // no aparecerían en ninguna columna del tablero. Un lote PLANIFICADA está en
  // Bandeja, así que el filtro debe pedirlo aunque no incluya «en_proceso».
  const columnasConLotes: readonly EstadoKanbanProduccion[] = ['bandeja', 'en_proceso', 'pausada'];
  const lotes = filtros.estados && !filtros.estados.some((estado) => columnasConLotes.includes(estado))
    ? []
    : await obtenerLotesTableroServicio(admin ?? cliente, todasLasOrdenes.map((orden) => orden.id));
  const lotesVisibles = codigosAceptados
    ? lotes.filter((lote) => lote.areaCodigos.some((codigo) => codigosAceptados.has(codigo)))
    : lotes;

  return { ordenes, lotes: lotesVisibles, recursos, areas, responsables };
}
