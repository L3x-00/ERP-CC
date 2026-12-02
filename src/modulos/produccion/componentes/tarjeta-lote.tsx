'use client';

import { Badge } from '@/compartido/componentes/ui/badge';
import { cn } from '@/compartido/utilidades/cn';
import { formatearFecha, formatearNumero } from '@/compartido/utilidades/formatear';
import type { EstadoCorrida, LoteTablero } from '@/modulos/produccion/tipos/indice';
import { ContadorSesionVivo } from './contador-sesion-vivo';

export const ETIQUETA_ESTADO_LOTE: Record<EstadoCorrida, string> = {
  PLANIFICADA: 'Planificada',
  EN_PROCESO: 'En proceso',
  PAUSADA: 'Pausada',
  COMPLETADA: 'Terminada',
  CANCELADA: 'Cancelada',
};

const VARIANTE_ESTADO_LOTE = {
  PLANIFICADA: 'info',
  EN_PROCESO: 'proceso',
  PAUSADA: 'alerta',
  COMPLETADA: 'exito',
  CANCELADA: 'neutro',
} as const;

interface PropsTarjetaLote {
  lote: LoteTablero;
  testId?: string;
  onAbrirOrden?: (ordenId: string) => void;
  /** Abre la ficha del lote para operarlo como una sola corrida. */
  onAbrirLote?: (lote: LoteTablero) => void;
  /** Fila dentro del grupo de una orden: misma información, menos altura. */
  compacta?: boolean;
  className?: string;
}

/**
 * Un lote existe antes de abrir la primera sesión. Esta tarjeta lo hace visible
 * en «En proceso» para que el operador sepa que ya lo creó y puede operarlo.
 */
export function TarjetaLote({
  lote,
  testId = `tarjeta-lote-${lote.id}`,
  onAbrirOrden,
  onAbrirLote,
  compacta = false,
  className,
}: PropsTarjetaLote) {
  const abrir = onAbrirLote
    ? () => onAbrirLote(lote)
    : onAbrirOrden
      ? () => onAbrirOrden(lote.ordenId)
      : undefined;
  // Una pausa automática por jornada deja el lote pendiente de declarar avance
  // aunque la corrida siga con estado viejo: la tarjeta debe leerse «Pausada».
  const estadoMostrado: EstadoCorrida = lote.sesion?.pendienteActualizacionAvance
    && lote.estado !== 'COMPLETADA'
    && lote.estado !== 'CANCELADA'
    ? 'PAUSADA'
    : lote.estado;
  // El cronómetro solo corre cuando la tarjeta se lee «En proceso». Una pausa
  // por jornada puede conservar el estado de sesión viejo: el pendiente manda.
  const sesionEnCurso = estadoMostrado === 'EN_PROCESO'
    && lote.sesion?.estadoSesion === 'activa'
    && lote.sesion.pendienteActualizacionAvance !== true;
  return (
    <div
      data-testid={testId}
      data-estado-lote={estadoMostrado}
      role={abrir ? 'button' : undefined}
      tabIndex={abrir ? 0 : undefined}
      aria-label={abrir ? `Abrir lote ${lote.codigo} de ${lote.folioOrden}` : undefined}
      onClick={abrir}
      onKeyDown={abrir ? (evento) => {
        if (evento.key === 'Enter' || evento.key === ' ') {
          evento.preventDefault();
          abrir();
        }
      } : undefined}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg border border-acento/40 bg-acento-suave/20 text-left transition-colors',
        compacta ? 'gap-1 p-2' : 'p-3',
        abrir && 'cursor-pointer hover:border-acento focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/50',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {compacta ? null : (
            <p className="text-xs font-semibold uppercase tracking-wide text-acento-texto">
              {estadoMostrado === 'PLANIFICADA'
                ? 'Lote en bandeja'
                : estadoMostrado === 'PAUSADA'
                  ? 'Lote pausado'
                  : 'Lote en curso'}
            </p>
          )}
          <strong className={cn(
            'font-mono font-semibold text-texto-primario',
            compacta ? 'text-sm' : 'text-base',
          )}>
            {compacta ? `Lote ${lote.codigo}` : lote.codigo}
          </strong>
        </div>
        <Badge variante={VARIANTE_ESTADO_LOTE[estadoMostrado]}>
          {ETIQUETA_ESTADO_LOTE[estadoMostrado]}
        </Badge>
      </div>
      <p className="truncate text-xs text-texto-secundario">
        {lote.folioOrden} · {lote.clienteNombre}
      </p>
      <p className="text-sm font-medium text-texto-primario">{lote.procesoNombre}</p>
      {sesionEnCurso && lote.sesion ? (
        <ContadorSesionVivo
          fechaInicio={lote.sesion.fechaInicio}
          limiteHoras={lote.limiteHoras ?? null}
          testId={`contador-sesion-lote-${lote.id}`}
        />
      ) : null}
      <ul className="flex flex-col gap-1" data-testid={`items-${testId}`}>
        {lote.items.map((item) => (
          <li
            key={item.partidaId}
            className="flex items-center justify-between gap-2 text-xs text-texto-secundario"
          >
            <span className="truncate">{item.codigoItem || 'Pieza'}</span>
            <span className="shrink-0 tabular-nums">
              {formatearNumero(item.cantidad, 0)} piezas
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-texto-tenue">
        Total del lote: {formatearNumero(lote.cantidadPlanificada, 0)} piezas · creado{' '}
        {formatearFecha(lote.creadoEn)}
      </p>
    </div>
  );
}
