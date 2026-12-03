'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/compartido/componentes/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/compartido/componentes/ui/dialog';
import { Input } from '@/compartido/componentes/ui/input';
import { EstadoVacio } from '@/compartido/componentes/retroalimentacion/estado-vacio';
import { Skeleton } from '@/compartido/componentes/retroalimentacion/skeleton';
import { BadgeEstado } from '@/compartido/componentes/diseno/badge-estado';
import { formatearNumero } from '@/compartido/utilidades/formatear';
import {
  avanceProcesoDePartida,
  ETIQUETAS_ESTADO_CORRIDA,
  esEstadoCorridaTerminal,
} from '@/modulos/produccion/utilidades/indice';
import type { VerificacionInicio } from '@/modulos/produccion/tipos/indice';
import type { OrdenTableroProduccion } from '@/modulos/produccion/servicios/indice';
import type { CatalogosPiso } from '@/modulos/produccion/acciones/consultas-b6';

import { iniciarCorridaAccion, completarCorridaAccion, cancelarCorridaAccion } from '../acciones/indice';
import { obtenerCorridasOrdenAccion } from '../acciones/consultas-b6';
import { DialogoChecklistInicio } from './dialogo-checklist-inicio';
import { CLAVE_CORRIDAS_ORDEN } from './claves-consulta';

type MensajeCorrida = { texto: string; tipo: 'error' | 'estado' };

/**
 * SII-B6.1: corridas de la orden seleccionada. Alta con ítems compatibles,
 * ciclo PLANIFICADA→EN_PROCESO→PAUSADA/COMPLETADA/CANCELADA por acciones.
 */
export function PanelCorridasProduccion({
  orden,
  catalogos,
  corridaSeleccionadaId,
  onSeleccionarCorrida,
  onOperarCorrida,
}: {
  orden: OrdenTableroProduccion | null;
  catalogos: CatalogosPiso | null;
  corridaSeleccionadaId: string | null;
  onSeleccionarCorrida: (corridaId: string | null) => void;
  onOperarCorrida: () => void;
}) {
  const clienteConsultas = useQueryClient();
  const [checklistCorrida, setChecklistCorrida] = useState<string | null>(null);
  const [cancelar, setCancelar] = useState<string | null>(null);
  const [motivoCancelar, setMotivoCancelar] = useState('');
  const [mensaje, setMensaje] = useState<MensajeCorrida | null>(null);
  const [procesando, setProcesando] = useState(false);

  const consulta = useQuery({
    queryKey: [...CLAVE_CORRIDAS_ORDEN, orden?.id ?? 'sin-orden'],
    queryFn: async () => {
      if (!orden) return [];
      const resultado = await obtenerCorridasOrdenAccion({ ordenId: orden.id });
      if (!resultado.exito || !resultado.datos) {
        throw new Error(resultado.exito ? 'La consulta no devolvió datos' : resultado.error);
      }
      return resultado.datos;
    },
    enabled: orden !== null,
  });
  const corridas = consulta.data ?? [];

  async function confirmarInicioCorrida(verificacion: VerificacionInicio): Promise<{ exito: true } | { exito: false; error: string }> {
    if (!checklistCorrida) return { exito: false, error: 'Corrida inválida' };
    try {
      const resultado = await iniciarCorridaAccion({ corridaId: checklistCorrida, verificacion });
      if (!resultado.exito) return { exito: false, error: resultado.error };
      setMensaje({ texto: 'Corrida iniciada', tipo: 'estado' });
      setChecklistCorrida(null);
      await clienteConsultas.invalidateQueries({ queryKey: CLAVE_CORRIDAS_ORDEN });
      return { exito: true };
    } catch {
      return { exito: false, error: 'No se pudo iniciar la corrida. Comprueba su estado antes de volver a intentarlo.' };
    }
  }

  async function completar(corridaId: string): Promise<void> {
    setProcesando(true);
    try {
      const resultado = await completarCorridaAccion({ corridaId });
      setMensaje(resultado.exito
        ? { texto: 'Corrida completada', tipo: 'estado' }
        : { texto: resultado.error, tipo: 'error' });
      await clienteConsultas.invalidateQueries({ queryKey: CLAVE_CORRIDAS_ORDEN });
    } catch {
      setMensaje({ texto: 'No se pudo completar la corrida. Comprueba sesiones abiertas y piezas pendientes.', tipo: 'error' });
    } finally {
      setProcesando(false);
    }
  }

  async function confirmarCancelacion(): Promise<void> {
    if (!cancelar || motivoCancelar.trim().length < 3) return;
    setProcesando(true);
    try {
      const resultado = await cancelarCorridaAccion({ corridaId: cancelar, motivo: motivoCancelar.trim() });
      if (!resultado.exito) {
        setMensaje({ texto: resultado.error, tipo: 'error' });
        return;
      }
      setMensaje({ texto: 'Corrida cancelada', tipo: 'estado' });
      setCancelar(null);
      setMotivoCancelar('');
      await clienteConsultas.invalidateQueries({ queryKey: CLAVE_CORRIDAS_ORDEN });
    } catch {
      setMensaje({ texto: 'No se pudo cancelar la corrida. Comprueba su estado y vuelve a intentarlo.', tipo: 'error' });
    } finally {
      setProcesando(false);
    }
  }

  return (
    <section className="rounded-lg border border-borde bg-superficie p-4" data-testid="panel-corridas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-texto-primario">Corridas</h2>
      </div>

      {!orden && <p className="mt-2 text-sm text-texto-secundario">Selecciona una orden del Kanban.</p>}
      {orden && consulta.isLoading && <Skeleton className="mt-3 h-20" />}
      {mensaje !== null && (
        <p
          role={mensaje.tipo === 'error' ? 'alert' : 'status'}
          className={mensaje.tipo === 'error' ? 'mt-2 text-sm text-peligro-texto' : 'mt-2 text-sm text-exito-texto'}
        >
          {mensaje.texto}
        </p>
      )}
      {orden && !consulta.isLoading && corridas.length === 0 && (
        <EstadoVacio
          titulo="Sin corridas"
          descripcion="Crea una corrida con partidas compatibles del mismo proceso; si inicias una sesión sin corrida se genera una automática."
        />
      )}

      {corridas.length > 0 && (
        <ul className="mt-3 flex flex-col gap-3">
          {corridas.map((corrida) => (
            <li
              key={corrida.id}
              data-testid={`corrida-${corrida.codigo}`}
              className={
                corrida.id === corridaSeleccionadaId
                  ? 'rounded-md border border-acento bg-acento-suave/40 p-3'
                  : 'rounded-md border border-borde p-3'
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{corrida.codigo}</span>
                  <BadgeEstado estado={corrida.estado} etiqueta={ETIQUETAS_ESTADO_CORRIDA[corrida.estado]} />
                  <span className="text-xs text-texto-secundario">
                    {corrida.procesoNombre} · {formatearNumero(corrida.cantidadPlanificada)} planificadas
                    {corrida.requierePrimeraPieza ? ' · requiere primera pieza' : ''}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variante="contorno"
                    tamano="sm"
                    data-testid={`operar-corrida-${corrida.codigo}`}
                    onClick={() => { onSeleccionarCorrida(corrida.id); onOperarCorrida(); }}
                  >
                    Operar
                  </Button>
                  {corrida.estado === 'PLANIFICADA' || corrida.estado === 'PAUSADA' ? (
                    <Button
                      type="button"
                      variante="contorno"
                      tamano="sm"
                      disabled={procesando}
                      data-testid={`iniciar-corrida-${corrida.codigo}`}
                      onClick={() => { setMensaje(null); setChecklistCorrida(corrida.id); }}
                    >
                      Iniciar
                    </Button>
                  ) : null}
                  {corrida.estado === 'EN_PROCESO' || corrida.estado === 'PAUSADA' ? (
                    <Button
                      type="button"
                      variante="contorno"
                      tamano="sm"
                      disabled={procesando}
                      data-testid={`completar-corrida-${corrida.codigo}`}
                      onClick={() => void completar(corrida.id)}
                    >
                      Completar
                    </Button>
                  ) : null}
                  {!esEstadoCorridaTerminal(corrida.estado) ? (
                    <Button
                      type="button"
                      variante="destructivo"
                      tamano="sm"
                      disabled={procesando}
                      data-testid={`cancelar-corrida-${corrida.codigo}`}
                      onClick={() => { setMensaje(null); setCancelar(corrida.id); }}
                    >
                      Cancelar
                    </Button>
                  ) : null}
                </div>
              </div>
              <ul className="mt-2 flex flex-col gap-1 text-xs text-texto-secundario">
                {corrida.items.map((item) => {
                  const partida = orden?.partidas.find((actual) => actual.id === item.partidaId);
                  const avance = partida
                    ? avanceProcesoDePartida(partida, corrida.procesoNombre)
                    : null;
                  // El avance del proceso vive en las metas; cantidadProducida
                  // solo suma al cerrar la meta final y aquí mostraría 0.
                  const producidas = avance?.hechoPiezas ?? item.cantidadProducida;
                  const meta = avance?.metaPiezas ?? item.cantidadSolicitada;
                  return (
                    <li key={`${corrida.id}-${item.partidaId}`}>
                      <span className="font-mono">{item.codigoItem}</span>
                      {' · '}{item.partidaCodigo}
                      {' · '}{formatearNumero(item.cantidad)} en corrida
                      {' · '}producidas {formatearNumero(producidas, 0)}/{formatearNumero(meta, 0)}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}

      <DialogoChecklistInicio
        abierto={checklistCorrida !== null}
        procesando={procesando}
        titulo="Inicio de corrida"
        procesoNombre={corridas.find((corrida) => corrida.id === checklistCorrida)?.procesoNombre}
        onAbiertoCambiar={(abierto) => { if (!abierto) setChecklistCorrida(null); }}
        onConfirmar={confirmarInicioCorrida}
      />

      <Dialog open={cancelar !== null} onOpenChange={(valor) => !valor && setCancelar(null)}>
        <DialogContent aria-label="Cancelar corrida">
          <DialogHeader>
            <DialogTitle>Cancelar corrida</DialogTitle>
            <DialogDescription>Exige motivo y se rechaza si ya hay producción finalizada.</DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-sm font-medium" htmlFor="corrida-motivo-cancelar">
            Motivo
            <Input
              id="corrida-motivo-cancelar"
              value={motivoCancelar}
              maxLength={300}
              onChange={(evento) => setMotivoCancelar(evento.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variante="contorno" disabled={procesando} onClick={() => setCancelar(null)}>
              Volver
            </Button>
            <Button
              type="button"
              variante="destructivo"
              disabled={motivoCancelar.trim().length < 3 || procesando}
              data-testid="confirmar-cancelar-corrida"
              onClick={() => void confirmarCancelacion()}
            >
              Confirmar cancelación
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
