'use client';

import { useState } from 'react';
import { Badge } from '@/compartido/componentes/ui/badge';
import { Button } from '@/compartido/componentes/ui/button';
import { Input, Select } from '@/compartido/componentes/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/compartido/componentes/ui/dialog';
import { hoyIso } from '@/modulos/planeacion/utilidades/fechas-planeacion';
import { turnosDelDia } from '@/modulos/planeacion/utilidades/horario-laboral';
import { SeccionDesplegable } from '@/compartido/componentes/ui/seccion-desplegable';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import { MOTIVOS_PAUSA_CATALOGO } from '@/modulos/produccion/tipos/indice';
import type { MotivoPausaCatalogo } from '@/modulos/produccion/servicios/consultas-b6-servicio';
import { DetalleLoteFicha } from './detalle-lote-ficha';

interface PropsDialogoDetalleLote {
  lote: LoteTablero | null;
  puedeOperar: boolean;
  /** Operador que está mirando la ficha; null en la vista de administrador. */
  operadorId?: string | null;
  /** Admin habilitado para cerrar un lote pausado por jornada. */
  puedeCerrarPendiente?: boolean;
  procesando?: boolean;
  onIniciar?: (lote: LoteTablero, fecha: string, turno: string) => void;
  motivosPausa?: readonly MotivoPausaCatalogo[];
  onPausar?: (lote: LoteTablero, datos: {
    motivoPausa: string;
    piezasProducidas: number;
    notas?: string;
  }) => void;
  onFinalizar?: (lote: LoteTablero) => void;
  onReanudar?: (lote: LoteTablero) => void;
  onAbrirItem?: (partidaId: string) => void;
  /** Equipo/área ocupada: reemplaza «Iniciar corrida» en el modal del lote. */
  mensajeEquipoOcupado?: string | null;
  onCerrar: () => void;
}

/**
 * Ficha del lote: la misma tarjeta se abre desde el tablero y desde el enlace
 * «Ver lote» de la ficha del ítem. PLANIFICADA ofrece el inicio; EN_PROCESO y
 * PAUSADA muestran la sesión y sus acciones, sin campos de inicio editables.
 */
export function DialogoDetalleLote({
  lote,
  puedeOperar,
  operadorId = null,
  puedeCerrarPendiente = false,
  procesando = false,
  motivosPausa,
  onIniciar,
  onPausar,
  onFinalizar,
  onReanudar,
  onAbrirItem,
  mensajeEquipoOcupado = null,
  onCerrar,
}: PropsDialogoDetalleLote) {
  const [fecha, setFecha] = useState(hoyIso());
  const [turno, setTurno] = useState('matutino');
  const [motivoPausa, setMotivoPausa] = useState<string>('DUDA');
  const [notasPausa, setNotasPausa] = useState('');
  const [piezasPausa, setPiezasPausa] = useState('0');

  const enCurso = lote !== null && lote.estado !== 'PLANIFICADA';
  const requiereNota = motivosPausa?.find((motivo) => motivo.codigo === motivoPausa)?.requiereNota
    ?? ['FALLA', 'OTRA', 'problema_tecnico', 'mantenimiento', 'otro'].includes(motivoPausa);
  const sesion = lote?.sesion ?? null;
  // Solo el operador dueño de la sesión puede pausarla, reanudarla o cerrarla.
  // El servidor ya rechaza a los demás; aquí se evita ofrecer un botón que
  // termina en un error de permisos.
  const sesionAjena = sesion !== null && operadorId !== null && sesion.operadorId !== operadorId;
  const puedeOperarSesion = puedeOperar && !sesionAjena;
  // Pausa automática por jornada: toda la corrida queda pendiente de avance y
  // solo se cierra con el formulario conjunto del lote.
  const pendienteAvance = sesion?.pendienteActualizacionAvance === true;
  const cierreAdminDisponible = puedeCerrarPendiente
    && pendienteAvance
    && (lote?.items.length ?? 0) >= 2;
  const itemSesion = sesion ? lote?.items.find((item) => item.partidaId === sesion.partidaId) : undefined;
  const piezasDeclaradas = Number(piezasPausa);
  const topePiezas = itemSesion?.pendientePiezas ?? lote?.cantidadPlanificada ?? 0;
  const piezasValidas = piezasPausa.trim() !== ''
    && Number.isInteger(piezasDeclaradas) && piezasDeclaradas >= 0
    && piezasDeclaradas <= topePiezas;

  return (
    <Dialog open={lote !== null} onOpenChange={(abierto) => { if (!abierto) onCerrar(); }}>
      {lote ? (
        <DialogContent className="max-w-2xl" data-testid="dialogo-detalle-lote">
          <DialogHeader>
            <DialogTitle>Lote {lote.codigo}</DialogTitle>
            <DialogDescription>
              {lote.folioOrden} · {lote.clienteNombre}
            </DialogDescription>
          </DialogHeader>

          <DetalleLoteFicha lote={lote} onAbrirItem={onAbrirItem} />

          {enCurso && sesion && sesionAjena && !cierreAdminDisponible ? (
            <div
              className="grid gap-2 rounded-lg border border-advertencia/40 bg-advertencia-suave p-3"
              data-testid="sesion-ajena-lote"
            >
              <Badge variante="alerta" className="w-fit">
                Sesión de {sesion.operadorNombre ?? 'otro operador'}
              </Badge>
              <p className="text-sm text-advertencia-texto">
                Esta sesión la está llevando {sesion.operadorNombre ?? 'otro operador'}. Solo esa
                persona puede pausarla, reanudarla o finalizar el lote. Si necesitas intervenir,
                pide apoyo a un administrador.
              </p>
            </div>
          ) : null}

          {enCurso ? (
            sesion && (puedeOperarSesion || cierreAdminDisponible) ? (
              <div className="grid gap-2 border-t border-borde pt-2">
                {puedeOperarSesion && lote.estado === 'EN_PROCESO' ? (
                  <SeccionDesplegable
                    titulo="Pausar sesión"
                    descripcion="Registra el motivo y las piezas si vas a interrumpir el lote."
                    dataTestId="pausa-lote"
                    dataTestIdBoton="abrir-pausa-lote"
                  >
                    <div className="grid gap-2">
                      <label className="grid gap-1 text-xs font-medium text-texto-secundario">
                        Motivo de pausa
                        <Select value={motivoPausa} onChange={(evento) => setMotivoPausa(evento.target.value)}>
                          {motivosPausa && motivosPausa.length > 0
                            ? motivosPausa.map((motivo) => (
                              <option key={motivo.codigo} value={motivo.codigo}>{motivo.nombre}</option>
                            ))
                            : MOTIVOS_PAUSA_CATALOGO.map((motivo) => (
                              <option key={motivo} value={motivo}>{motivo}</option>
                            ))}
                        </Select>
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-texto-secundario">
                        Piezas producidas en esta sesión
                        <Input
                          type="number"
                          min={0}
                          max={itemSesion?.pendientePiezas ?? undefined}
                          step={1}
                          value={piezasPausa}
                          onChange={(evento) => setPiezasPausa(evento.target.value)}
                          aria-invalid={!piezasValidas}
                          data-testid="piezas-pausa-lote"
                        />
                      </label>
                      {!piezasValidas ? (
                        <p className="text-xs text-advertencia-texto">
                          Indica un número entero de piezas que no supere el pendiente del ítem.
                        </p>
                      ) : null}
                      <Input
                        aria-label="Notas de la pausa"
                        value={notasPausa}
                        onChange={(evento) => setNotasPausa(evento.target.value)}
                        placeholder={requiereNota ? 'Notas obligatorias para este motivo' : 'Notas (opcional)'}
                        data-testid="notas-pausa-lote"
                      />
                      {requiereNota && !notasPausa.trim() ? (
                        <p className="text-xs text-advertencia-texto">
                          Este motivo exige una nota para pausar.
                        </p>
                      ) : null}
                      {onPausar ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variante="contorno"
                            disabled={procesando || !piezasValidas || (requiereNota && !notasPausa.trim())}
                            onClick={() => onPausar(lote, {
                              motivoPausa,
                              piezasProducidas: piezasDeclaradas,
                              ...(notasPausa.trim() ? { notas: notasPausa.trim() } : {}),
                            })}
                            data-testid="pausar-lote"
                          >
                            {procesando ? 'Pausando…' : 'Pausar sesión'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </SeccionDesplegable>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {onFinalizar && (puedeOperarSesion || cierreAdminDisponible) ? (
                    <Button
                      type="button"
                      disabled={procesando || (lote.estado === 'PAUSADA' && !pendienteAvance)}
                      onClick={() => onFinalizar(lote)}
                      data-testid="finalizar-lote"
                    >
                      {procesando
                        ? 'Abriendo formulario…'
                        : cierreAdminDisponible
                          ? 'Cerrar lote pausado'
                          : pendienteAvance
                            ? 'Actualizar avance y finalizar'
                            : lote.estado === 'PAUSADA'
                              ? 'Continúa la sesión pausada'
                              : 'Finalizar lote'}
                    </Button>
                  ) : null}
                  {puedeOperarSesion && lote.estado === 'PAUSADA' && !pendienteAvance && onReanudar ? (
                    <Button
                      type="button"
                      variante="secundario"
                      disabled={procesando}
                      onClick={() => onReanudar(lote)}
                      data-testid="reanudar-lote"
                    >
                      {procesando ? 'Reanudando…' : 'Continuar sesión pausada'}
                    </Button>
                  ) : null}
                </div>
                {onFinalizar && puedeOperarSesion ? (
                  <p className="text-xs text-texto-secundario">
                    {pendienteAvance
                      ? 'La jornada se cumplió antes de declarar el avance. Usa «Actualizar avance y finalizar» para capturar piezas, tiempo, primera pieza y consumo de todo el lote.'
                      : lote.estado === 'PAUSADA'
                        ? 'Continúa la sesión pausada para finalizar el lote.'
                        : '«Finalizar lote» abre un solo formulario para capturar piezas, tiempo, primera pieza y consumo de cada ítem.'}
                  </p>
                ) : null}
              </div>
            ) : null
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-medium text-texto-secundario">
                Día de la jornada
                <Input
                  type="date"
                  min={hoyIso()}
                  value={fecha}
                  onChange={(evento) => {
                    setFecha(evento.target.value);
                    const permitidos = evento.target.value ? turnosDelDia(evento.target.value) : [];
                    if (permitidos.length > 0 && !permitidos.includes(turno as never)) {
                      setTurno(permitidos[0]!);
                    }
                  }}
                  data-testid="fecha-inicio-corrida"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-texto-secundario">
                Turno
                <Select value={turno} onChange={(evento) => setTurno(evento.target.value)}>
                  {(fecha ? turnosDelDia(fecha) : ['matutino'] as const).map((valor) => (
                    <option key={valor} value={valor}>{valor}</option>
                  ))}
                </Select>
              </label>
            </div>
          )}

          <DialogFooter className="flex flex-wrap gap-2">
            {mensajeEquipoOcupado && lote.estado === 'PLANIFICADA' ? (
              <p
                role="alert"
                className="w-full rounded-md border border-advertencia/40 bg-advertencia-suave p-3 text-sm text-advertencia-texto"
                data-testid="equipo-ocupado-lote"
              >
                {mensajeEquipoOcupado}
              </p>
            ) : puedeOperar && onIniciar && lote.estado === 'PLANIFICADA' ? (
              <Button
                type="button"
                disabled={procesando}
                onClick={() => onIniciar(lote, fecha, turno)}
                data-testid="iniciar-corrida-lote"
              >
                {procesando ? 'Iniciando…' : 'Iniciar corrida'}
              </Button>
            ) : null}
            <Button type="button" variante="contorno" onClick={onCerrar} data-testid="cerrar-detalle-lote">
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
