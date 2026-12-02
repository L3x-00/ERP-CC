'use client';

import { BadgeEstado } from '@/compartido/componentes/diseno/badge-estado';
import { BarraProgreso } from '@/compartido/componentes/diseno/barra-progreso';
import { Badge } from '@/compartido/componentes/ui/badge';
import { cn } from '@/compartido/utilidades/cn';
import { formatearFecha, formatearNumero } from '@/compartido/utilidades/formatear';
import type {
  AreaCatalogoProduccion,
  OrdenTableroProduccion,
} from '@/modulos/produccion/servicios/indice';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import { agruparLotesPorOrden } from '@/modulos/produccion/servicios/lotes-tablero-servicio';
import { columnaAdminLote } from '@/modulos/produccion/utilidades/columna-lote';
import { ContadorSesionVivo } from './contador-sesion-vivo';
import { GrupoLotesOrden } from './grupo-lotes-orden';
import {
  ESTADOS_KANBAN_PRODUCCION,
  type EstadoKanbanProduccion,
} from '@/modulos/produccion/tipos/indice';

export const ETIQUETAS_ESTADO: Record<EstadoKanbanProduccion, string> = {
  bandeja: 'Bandeja',
  en_proceso: 'En proceso',
  pausada: 'Pausada',
  lista: 'Lista',
  entregada: 'Entregada',
};

const VARIANTES_ESTADO: Record<EstadoKanbanProduccion, 'neutro' | 'info' | 'alerta' | 'exito'> = {
  bandeja: 'neutro',
  en_proceso: 'info',
  pausada: 'alerta',
  lista: 'info',
  entregada: 'exito',
};

export interface PropsKanbanProduccion {
  ordenes: readonly OrdenTableroProduccion[];
  /** Lotes creados que todavía no abren una sesión. */
  lotes?: readonly LoteTablero[];
  ordenSeleccionadaId: string | null;
  estadosActivos: readonly EstadoKanbanProduccion[];
  actualizando: boolean;
  /** OBS-09: catálogo de taller para mostrar área y estación legibles. */
  areas?: readonly AreaCatalogoProduccion[];
  /** OBS-09: nombre del operador asignado por id. */
  responsables?: Readonly<Record<string, string>>;
  onSeleccionarOrden: (ordenId: string) => void;
  /** Abre la ficha del lote para operarlo como una sola corrida. */
  onAbrirLote?: (lote: LoteTablero) => void;
  onAlternarEstado: (estado: EstadoKanbanProduccion) => void;
}

function totalesAvance(orden: OrdenTableroProduccion): { producidas: number; solicitadas: number } {
  return orden.partidas.reduce(
    (total, partida) => ({
      producidas: total.producidas + partida.cantidadProducida,
      solicitadas: total.solicitadas + partida.cantidadSolicitada,
    }),
    { producidas: 0, solicitadas: 0 },
  );
}

function avanceOrden(orden: OrdenTableroProduccion): string {
  const { producidas, solicitadas } = totalesAvance(orden);
  return `${producidas}/${solicitadas} piezas`;
}

function porcentajeOrden(orden: OrdenTableroProduccion): number {
  const { producidas, solicitadas } = totalesAvance(orden);
  return solicitadas > 0 ? (producidas / solicitadas) * 100 : 0;
}

/** OBS-09/PRD-11: área, estación y responsable de las partidas de la orden. */
export function resumenTallerOrden(
  orden: OrdenTableroProduccion,
  areas: readonly AreaCatalogoProduccion[],
  responsables: Readonly<Record<string, string>>,
): string {
  const nombreArea = new Map(areas.map((area) => [area.codigo, area.nombre]));
  const codigosArea = [
    ...new Set(
      orden.partidas
        .map((partida) => partida.areaTrabajoCodigo)
        .filter((valor): valor is string => Boolean(valor)),
    ),
  ];
  const estaciones = [
    ...new Set(
      orden.partidas
        .map((partida) => partida.maquinaAsignada)
        .filter((valor): valor is string => Boolean(valor)),
    ),
  ];
  const responsablesOrden = [
    ...new Set(
      orden.partidas
        .map((partida) => partida.operadorAsignadoId)
        .filter((valor): valor is string => Boolean(valor))
        .map((id) => responsables[id] ?? 'Operador'),
    ),
  ];
  return [
    codigosArea.length > 0
      ? `Área: ${codigosArea.map((codigo) => nombreArea.get(codigo) ?? codigo).join(', ')}`
      : null,
    estaciones.length > 0 ? `Estación: ${estaciones.join(', ')}` : null,
    responsablesOrden.length > 0 ? `Responsable: ${responsablesOrden.join(', ')}` : null,
  ]
    .filter((parte): parte is string => parte !== null)
    .join(' · ');
}

/** Kanban derivado: las columnas no escriben ningún estado en la base de datos. */
export function KanbanProduccion({
  ordenes,
  lotes = [],
  ordenSeleccionadaId,
  estadosActivos,
  actualizando,
  areas = [],
  responsables = {},
  onSeleccionarOrden,
  onAbrirLote,
  onAlternarEstado,
}: PropsKanbanProduccion) {
  const pendienteDeLote = (lote: LoteTablero): boolean =>
    lote.sesion?.pendienteActualizacionAvance === true;
  const columnaDeLote = (lote: LoteTablero): EstadoKanbanProduccion | null =>
    columnaAdminLote(lote.estado, pendienteDeLote(lote));
  const pausadaActiva = estadosActivos.length === 0 || estadosActivos.includes('pausada');
  // Una orden cuyo lote pausado pendiente se pinta en «Pausada» se representa
  // con la tarjeta del lote. La ocultación depende de que esa columna esté
  // visible, para no dejar la orden sin ninguna representación.
  const ordenesConLotePausadoVisible = new Set(
    (pausadaActiva ? lotes : [])
      .filter((lote) => columnaDeLote(lote) === 'pausada')
      .map((lote) => lote.ordenId),
  );
  // En «En proceso» la orden es la unidad: su lote se resume dentro de la
  // tarjeta y no se pinta aparte. Bandeja y Pausada conservan la tarjeta del
  // lote. Un lote sin tarjeta de orden en la misma columna se pinta igual: es
  // la red de seguridad para no ocultar trabajo real.
  const columnas = ESTADOS_KANBAN_PRODUCCION.map((estado) => {
    const activa = estadosActivos.length === 0 || estadosActivos.includes(estado);
    const ordenesColumna = ordenes.filter(
      (orden) => orden.estadoKanban === estado
        && !(estado === 'pausada' && ordenesConLotePausadoVisible.has(orden.id)),
    );
    const idsConTarjeta = new Set(ordenesColumna.map((orden) => orden.id));
    const lotesDelEstado = lotes.filter((lote) => columnaDeLote(lote) === estado);
    const lotesColumna = !activa
      ? []
      : estado === 'en_proceso'
        ? lotesDelEstado.filter((lote) => !idsConTarjeta.has(lote.ordenId))
        : lotesDelEstado;
    return { estado, ordenesColumna, lotesColumna };
  });
  const totalOrdenesPintadas = columnas.reduce(
    (total, columna) => total + columna.ordenesColumna.length,
    0,
  );
  const totalLotesPintados = columnas.reduce(
    (total, columna) => total + columna.lotesColumna.length,
    0,
  );
  const lotesEnProcesoPorOrden = new Map<string, LoteTablero[]>();
  for (const lote of lotes) {
    if (columnaDeLote(lote) !== 'en_proceso') continue;
    const actuales = lotesEnProcesoPorOrden.get(lote.ordenId) ?? [];
    actuales.push(lote);
    lotesEnProcesoPorOrden.set(lote.ordenId, actuales);
  }

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="titulo-kanban-produccion">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="titulo-kanban-produccion" className="text-base font-semibold text-texto-primario">
          Control de producción
        </h2>
        <p className="text-sm text-texto-secundario" aria-live="polite">
          {actualizando
            ? 'Actualizando…'
            : `${totalOrdenesPintadas} órdenes${totalLotesPintados > 0 ? ` y ${totalLotesPintados} lotes` : ''} visibles`}
        </p>
      </div>
      <fieldset className="flex flex-wrap gap-2 text-sm">
        <legend className="sr-only">Filtrar columnas de producción</legend>
        {ESTADOS_KANBAN_PRODUCCION.map((estado) => (
          <label
            key={estado}
            className="flex min-h-11 items-center gap-2 rounded-md border border-borde px-3"
          >
            <input
              type="checkbox"
              checked={estadosActivos.includes(estado)}
              onChange={() => onAlternarEstado(estado)}
            />
            {ETIQUETAS_ESTADO[estado]}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-3 xl:grid-cols-5" data-testid="kanban-produccion">
        {columnas.map(({ estado, ordenesColumna, lotesColumna }) => {
          return (
            <section
              key={estado}
              className="min-h-40 rounded-lg border border-borde bg-superficie-2/40 p-3"
              aria-label={ETIQUETAS_ESTADO[estado]}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
                  {ETIQUETAS_ESTADO[estado]}
                </h3>
                <Badge
                  variante={VARIANTES_ESTADO[estado]}
                  data-testid={`conteo-columna-${estado}`}
                >
                  {ordenesColumna.length + lotesColumna.length}
                </Badge>
              </div>
              <div className="flex flex-col gap-3">
                {agruparLotesPorOrden(lotesColumna).map((grupo) => (
                  <GrupoLotesOrden
                    key={grupo.ordenId}
                    grupo={grupo}
                    testIdPrefijo="tarjeta-lote-produccion"
                    onAbrirOrden={onSeleccionarOrden}
                    onAbrirLote={onAbrirLote}
                  />
                ))}
                {ordenesColumna.map((orden) => (
                  <article
                    key={orden.id}
                    data-testid={`tarjeta-produccion-${orden.id}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Abrir orden ${orden.folio}`}
                    onClick={() => onSeleccionarOrden(orden.id)}
                    onKeyDown={(evento) => {
                      if (evento.key === 'Enter' || evento.key === ' ') {
                        evento.preventDefault();
                        onSeleccionarOrden(orden.id);
                      }
                    }}
                    className={cn(
                      'flex min-h-[200px] cursor-pointer flex-col gap-2 rounded-lg border p-4 text-left transition-colors',
                      'hover:border-acento/50 hover:bg-acento-suave/20',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/50',
                      orden.id === ordenSeleccionadaId
                        ? 'border-acento/60 bg-acento-suave'
                        : 'border-borde bg-superficie',
                    )}
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <strong
                          className="min-w-0 truncate whitespace-nowrap font-mono text-base font-semibold text-texto-primario"
                          title={orden.folio}
                        >
                          {orden.folio}
                        </strong>
                        {orden.esInterna && (
                          <span
                            className="rounded-full bg-superficie-2 px-2 py-0.5 text-[10px] font-semibold text-texto-secundario"
                            title="Trabajo interno (TI): no genera cobranza ni cuenta como venta"
                          >
                            TI
                          </span>
                        )}
                      </div>
                      <BadgeEstado
                        estado={orden.estadoKanban}
                        etiqueta={ETIQUETAS_ESTADO[orden.estadoKanban]}
                      />
                    </div>
                    {(lotesEnProcesoPorOrden.get(orden.id) ?? []).length > 0 ? (
                      <div
                        className="flex flex-col gap-1"
                        data-testid={`lotes-orden-${orden.id}`}
                      >
                        {(lotesEnProcesoPorOrden.get(orden.id) ?? []).map((lote) => {
                          const sesionEnCurso = lote.sesion?.estadoSesion === 'activa'
                            && lote.sesion.pendienteActualizacionAvance !== true;
                          return (
                            <div
                              key={lote.id}
                              className="flex flex-wrap items-center gap-1.5 text-[11px] text-texto-secundario"
                            >
                              <span>
                                En proceso por lotes ·{' '}
                                <span className="font-mono">{lote.codigo}</span> ·{' '}
                                {lote.items.length} {lote.items.length === 1 ? 'ítem' : 'ítems'}
                              </span>
                              {sesionEnCurso && lote.sesion ? (
                                <ContadorSesionVivo
                                  fechaInicio={lote.sesion.fechaInicio}
                                  limiteHoras={lote.limiteHoras ?? null}
                                  testId={`contador-lote-orden-${lote.id}`}
                                />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                    <p className="text-sm font-medium text-texto-secundario">{avanceOrden(orden)}</p>
                    {orden.clienteNombre ? (
                      <p
                        className="truncate text-xs text-texto-secundario"
                        data-testid={`cliente-produccion-${orden.id}`}
                      >
                        {orden.clienteNombre}
                      </p>
                    ) : null}
                    <BarraProgreso
                      valor={porcentajeOrden(orden)}
                      mostrarPorcentaje
                      etiqueta={`Avance de ${orden.folio}`}
                    />
                    <details
                      className="rounded-md border border-borde bg-superficie-2/30 px-2 py-1"
                      onClick={(evento) => evento.stopPropagation()}
                      onKeyDown={(evento) => evento.stopPropagation()}
                    >
                      <summary className="cursor-pointer text-xs text-texto-secundario marker:content-none">
                        Ver avance por proceso ({orden.partidas.reduce((total, partida) => total + partida.metasProceso.length, 0)})
                      </summary>
                      <div className="mt-2 flex flex-col gap-1">
                        {resumenTallerOrden(orden, areas, responsables) ? (
                          <p
                            className="text-xs text-texto-secundario"
                            data-testid={`detalle-taller-${orden.id}`}
                          >
                            {resumenTallerOrden(orden, areas, responsables)}
                          </p>
                        ) : null}
                        {orden.partidas.map((partida) => (
                          <div
                            key={partida.id}
                            className="flex flex-col gap-1 rounded-md border border-borde bg-superficie p-2"
                            data-testid={`avance-procesos-${partida.id}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 truncate text-[10px] font-semibold uppercase tracking-wide text-texto-tenue">
                                {partida.codigoPieza}
                                {partida.descripcion ? (
                                  <span className="font-normal normal-case tracking-normal"> · {partida.descripcion}</span>
                                ) : null}
                              </p>
                              <p className="shrink-0 text-[10px] tabular-nums text-texto-secundario">
                                {formatearNumero(partida.cantidadProducida, 0)}/{formatearNumero(partida.cantidadSolicitada, 0)}{' '}
                                {partida.unidadMedida}
                              </p>
                            </div>
                            {partida.metasProceso.map((meta) => (
                              <p
                                key={meta.id}
                                className="text-xs text-texto-secundario"
                                data-testid={`avance-proceso-${partida.id}-${meta.secuencia}`}
                              >
                                {meta.secuencia}. {meta.nombre}: {formatearNumero(meta.hechoPiezas, 0)}/{formatearNumero(meta.metaPiezas, 0)}
                                {' · '}{formatearNumero(meta.pendientePiezas, 0)} pend · {Math.round(meta.porcentaje)}%
                                {meta.disponiblePiezas !== null
                                  ? ` · ${formatearNumero(meta.disponiblePiezas, 0)} disp.`
                                  : ''}
                              </p>
                            ))}
                          </div>
                        ))}
                      </div>
                    </details>
                    <p className="text-sm text-texto-secundario">
                      Compromiso: <span className="whitespace-nowrap">{formatearFecha(orden.fechaCompromiso)}</span>
                    </p>
                  </article>
                ))}
                {ordenesColumna.length === 0 && lotesColumna.length === 0 ? (
                  <p className="py-4 text-center text-sm text-texto-tenue">Sin órdenes</p>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
