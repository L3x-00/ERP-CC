'use client';

import { etiquetaMotivoPausa } from '../tipos/espacio-operador';
import { Badge } from '@/compartido/componentes/ui/badge';
import { formatearFecha, formatearNumero } from '@/compartido/utilidades/formatear';
import type { EstadoCorrida, LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  etiquetaFechaHoraNegocio,
  tiempoAcumuladoLegible,
} from '@/modulos/produccion/utilidades/formato-operador';
import { ContadorSesionVivo } from './contador-sesion-vivo';
import { ETIQUETA_ESTADO_LOTE } from './tarjeta-lote';

interface PropsDetalleLoteFicha {
  lote: LoteTablero;
  /** Abre la ficha del ítem; sin callback la ficha queda en solo lectura. */
  onAbrirItem?: (partidaId: string) => void;
  /**
   * Sufijo para distinguir los `data-testid` cuando hay varias fichas en
   * pantalla. El diálogo no lo usa; el panel de la orden pasa el id del lote.
   */
  sufijoTestId?: string;
}

/**
 * Cuerpo informativo del lote: qué se fabrica y cómo va la corrida. No incluye
 * campos de inicio, formularios de pausa ni botones de acción; esos viven en
 * quien lo monta. Así la misma ficha sirve en el diálogo operativo y en la
 * consulta de solo lectura de «Orden en piso».
 */
export function DetalleLoteFicha({
  lote,
  onAbrirItem,
  sufijoTestId = '',
}: PropsDetalleLoteFicha) {
  const sesion = lote.sesion ?? null;
  // Pausa automática por jornada: la corrida queda pendiente de avance y el
  // cronómetro debe detenerse aunque el estado de la sesión todavía diga activa.
  const pendienteAvance = sesion?.pendienteActualizacionAvance === true;
  const enCurso = lote.estado !== 'PLANIFICADA';
  const estadoMostrado: EstadoCorrida = pendienteAvance
    && lote.estado !== 'COMPLETADA'
    && lote.estado !== 'CANCELADA'
    ? 'PAUSADA'
    : lote.estado;
  const sesionActiva = sesion?.estadoSesion === 'activa' && !pendienteAvance;
  const piezasHechas = lote.items.reduce((total, item) => total + (item.hechoPiezas ?? 0), 0);
  const avance = lote.cantidadPlanificada > 0
    ? Math.min(100, Math.round(piezasHechas / lote.cantidadPlanificada * 100))
    : 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variante={estadoMostrado === 'PAUSADA' ? 'alerta' : 'info'}>
          {ETIQUETA_ESTADO_LOTE[estadoMostrado]}
        </Badge>
        <span className="text-sm font-medium text-texto-primario">{lote.procesoNombre}</span>
        <span className="text-xs text-texto-secundario">
          {formatearNumero(lote.cantidadPlanificada, 0)} piezas en {lote.items.length} ítems
        </span>
      </div>

      <section className="grid gap-2 rounded-lg border border-borde bg-superficie-2/40 p-3" aria-label="Ítems del lote">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
          Qué fabricar
        </h3>
        <ul className="grid gap-2">
          {lote.items.map((item) => (
            <li
              key={item.partidaId}
              className="grid gap-1 rounded-md border border-borde p-2 text-sm"
              data-testid={`item-lote-${item.partidaId}${sufijoTestId}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  <span className="font-mono">{item.codigoItem}</span>
                  {item.descripcion ? ` · ${item.descripcion}` : ''}
                </span>
                <span className="tabular-nums text-texto-secundario">
                  {formatearNumero(item.cantidad, 0)} piezas
                </span>
              </div>
              {item.materialCodigo ? (
                <p
                  className="text-xs text-texto-secundario"
                  data-testid={`material-lote-${item.partidaId}${sufijoTestId}`}
                >
                  {item.materialCodigo} · {item.materialNombre ?? 'Material'}
                  {item.anchoMm != null && item.largoMm != null
                    ? ` · ${item.anchoMm} × ${item.largoMm} mm`
                    : ''}
                  {item.pendientePiezas != null ? ` · ${item.pendientePiezas} pendientes` : ''}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {item.primeraPiezaPendiente ? (
                  <Badge variante="alerta">Primera pieza pendiente</Badge>
                ) : null}
                {onAbrirItem ? (
                  <button
                    type="button"
                    className="text-acento-texto underline"
                    onClick={() => onAbrirItem(item.partidaId)}
                    data-testid={`ver-item-lote-${item.partidaId}${sufijoTestId}`}
                  >
                    Ver ficha del ítem
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-texto-secundario">
          Creado el {formatearFecha(lote.creadoEn)}. Los ítems se operan en una sola corrida; al
          cerrar se registra el avance de cada uno.
        </p>
      </section>

      {enCurso ? (
        <section className="grid gap-2 rounded-lg border border-borde p-3" aria-label="Seguimiento de la corrida">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
            Esta corrida
          </h3>
          {sesion ? (
            <>
              <div className="flex flex-wrap items-baseline gap-3 text-sm">
                <span data-testid={`tiempo-acumulado-lote${sufijoTestId}`}>
                  Tiempo acumulado: <strong>{tiempoAcumuladoLegible(sesion.horasNetas)}</strong>
                </span>
                {sesionActiva ? (
                  <ContadorSesionVivo
                    fechaInicio={sesion.fechaInicio}
                    limiteHoras={lote.limiteHoras ?? null}
                    testId={`contador-sesion-lote${sufijoTestId}`}
                  />
                ) : (
                  <Badge variante="alerta" data-testid={`estado-pausa-lote${sufijoTestId}`}>
                    {pendienteAvance
                      ? `Pausada por jornada${sesion.fechaFin ? ` · corte ${etiquetaFechaHoraNegocio(sesion.fechaFin)}` : ''}`
                      : `Pausada${sesion.fechaFin ? ` ${etiquetaFechaHoraNegocio(sesion.fechaFin)}` : ''}${sesion.motivoPausa ? ` · ${etiquetaMotivoPausa(sesion.motivoPausa)}` : ''}`}
                  </Badge>
                )}
                <span className="text-xs text-texto-secundario">
                  Sesión iniciada {etiquetaFechaHoraNegocio(sesion.fechaInicio)} (hora del taller)
                  {sesion.operadorNombre ? ` · ${sesion.operadorNombre}` : ''}
                </span>
              </div>
              <div className="grid gap-1">
                <div className="flex justify-between text-xs text-texto-secundario">
                  <span>Avance del lote</span>
                  <span>{avance}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-superficie-2">
                  <div className="h-full bg-acento" style={{ width: `${avance}%` }} />
                </div>
              </div>
              {lote.items.some((item) => item.primeraPiezaPendiente) ? (
                <p className="text-xs text-advertencia-texto">
                  Hay ítems con primera pieza pendiente. El formulario de cierre permite
                  aprobarlas ítem por ítem antes de finalizar el lote.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-texto-secundario">
              La corrida está en curso pero todavía no hay datos de sesión. Actualiza el tablero.
            </p>
          )}
        </section>
      ) : null}
    </>
  );
}
