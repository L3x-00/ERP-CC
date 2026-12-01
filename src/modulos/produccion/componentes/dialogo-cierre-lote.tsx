'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/compartido/componentes/ui/badge';
import { Button } from '@/compartido/componentes/ui/button';
import { Input, Textarea } from '@/compartido/componentes/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/compartido/componentes/ui/dialog';
import { formatearNumero } from '@/compartido/utilidades/formatear';
import { cerrarSesionOperadorAccion } from '@/modulos/produccion/acciones/cerrar-sesion-operador';
import { registrarInspeccionAccion } from '@/modulos/produccion/acciones/registrar-inspeccion';
import { calcularHorasSesion } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';
import type { CorridaItem, LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  ahoraHoraInputNegocio,
  resolverHoraFinSesion,
} from '@/modulos/produccion/utilidades/horas-extra';
import { etiquetaFechaHora, tiempoAcumuladoLegible } from '@/modulos/produccion/utilidades/formato-operador';

import { ContadorSesionVivo } from './contador-sesion-vivo';

interface PropsDialogoCierreLote {
  lote: LoteTablero | null;
  onCerrar: () => void;
  /** Se invoca solo cuando el servidor confirmó el cierre. */
  onCerrado?: (mensaje: string) => void;
}

type FilaItem = {
  piezas: string;
  minutos: string;
  usado: string;
  merma: string;
  motivo: string;
};

type Mensaje = { tipo: 'ok' | 'error'; texto: string };

type MotivoExceso = {
  motivoExceso: 'OLVIDE_CERRAR' | 'OTRO';
  detalleExceso: string;
};

const CLASE_ETIQUETA = 'grid gap-1 text-xs font-medium text-texto-secundario';

function filaInicial(): FilaItem {
  return { piezas: '0', minutos: '', usado: '0', merma: '0', motivo: '' };
}

function mensajeDeError(codigo: string | undefined, texto: string): string {
  switch (codigo) {
    case 'consumo_material_requerido':
      return 'Falta capturar el consumo de material propio en uno de los ítems.';
    case 'item_no_requiere_consumo':
      return 'Uno de los ítems no requiere consumo valorizado. Revisa la captura.';
    case 'material_no_corresponde_item':
      return 'El material capturado no corresponde al ítem.';
    case 'minutos_item_requeridos':
      return 'Cada ítem necesita sus minutos de esta sesión. Usa «Repartir el tiempo».';
    case 'minutos_exceden_sesion':
      return 'La suma de minutos supera el tiempo de la sesión activa.';
    case 'primera_pieza_pendiente':
      return 'Falta aprobar la primera pieza de uno de los ítems del lote.';
    case 'item_en_otro_recurso':
      return 'Un ítem del lote tiene una operación programada en otro equipo. Créale un lote aparte.';
    case 'horas_extra_sin_autorizacion':
      return 'El tiempo del día supera la jornada. Corrige las horas de fin o pide autorización de horas extra en Producción antes de finalizar el lote.';
    case 'sesion_no_activa':
      return 'La sesión del lote ya no está activa. Actualiza el tablero.';
    case 'items_incompletos':
      return 'El formulario no incluye todos los ítems del lote. Actualiza el tablero.';
    default:
      return texto;
  }
}

/** Minutos netos (sin comida) que el servidor aceptará para repartir en el lote. */
function minutosNetosSesion(inicio: Date, fin: Date): number {
  if (!Number.isFinite(inicio.getTime()) || !Number.isFinite(fin.getTime()) || fin < inicio) {
    return 0;
  }
  return Math.max(0, Math.floor(calcularHorasSesion(inicio, fin).horasNetas * 60));
}

/**
 * Cierre del lote en un solo formulario: piezas de la sesión, minutos, primera
 * pieza y consumo por ítem; pausas del lote como historial de solo lectura.
 */
export function DialogoCierreLote({ lote, onCerrar, onCerrado }: PropsDialogoCierreLote) {
  const [filas, setFilas] = useState<Record<string, FilaItem>>({});
  const [notas, setNotas] = useState('');
  const [horaFin, setHoraFin] = useState('');
  const [primeraPiezaAprobada, setPrimeraPiezaAprobada] = useState<Record<string, boolean>>({});
  const [observacionesPrimera, setObservacionesPrimera] = useState<Record<string, string>>({});
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [procesandoPrimera, setProcesandoPrimera] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const [loteIdVisto, setLoteIdVisto] = useState<string | null>(null);
  const [motivoAbierto, setMotivoAbierto] = useState(false);
  const [opcionMotivo, setOpcionMotivo] = useState<'OLVIDE_CERRAR' | 'OTRO'>('OLVIDE_CERRAR');
  const [detalleMotivo, setDetalleMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);

  // Al abrir otro lote se reinicia la captura. Patrón de React para derivar
  // estado de una prop sin un efecto que provoque renders en cascada.
  if (lote && lote.id !== loteIdVisto) {
    setLoteIdVisto(lote.id);
    const siguiente: Record<string, FilaItem> = {};
    for (const item of lote.items) siguiente[item.partidaId] = filaInicial();
    setFilas(siguiente);
    setPrimeraPiezaAprobada({});
    setObservacionesPrimera({});
    setNotas('');
    setHoraFin('');
    setMensaje(null);
    setMotivoAbierto(false);
    setOpcionMotivo('OLVIDE_CERRAR');
    setDetalleMotivo('');
    setErrorMotivo(null);
  } else if (!lote && loteIdVisto !== null) {
    // Al cerrarse, olvida el lote para que reabrirlo vuelva a iniciar limpio.
    setLoteIdVisto(null);
  }

  // Pausa automática por jornada: el corte registrado es la hora real de fin.
  // En cualquier otro cierre, si el operador declara una hora válida el tope se
  // calcula hasta esa hora (el servidor hace lo mismo y descuenta la comida);
  // si no, hasta ahora.
  const sesionPausadaPorJornada = lote?.sesion?.pendienteActualizacionAvance === true;
  const finJornada = lote?.sesion?.fechaFin ? new Date(lote.sesion.fechaFin) : null;
  const finDeclarado = lote?.sesion && horaFin.trim() !== ''
    ? resolverHoraFinSesion(horaFin, lote.sesion.fechaInicio, new Date(ahora))
    : null;
  const finReferencia = sesionPausadaPorJornada
    ? finJornada ?? new Date(ahora)
    : finDeclarado?.instante ?? new Date(ahora);
  const minutosSesion = lote?.sesion
    ? minutosNetosSesion(new Date(lote.sesion.fechaInicio), finReferencia)
    : 0;

  useEffect(() => {
    if (!lote?.sesion) return;
    const intervalo = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(intervalo);
  }, [lote?.sesion]);

  if (!lote) {
    return (
      <Dialog open={false} onOpenChange={() => onCerrar()}>
        <DialogContent />
      </Dialog>
    );
  }

  const sesion = lote.sesion;
  const items = lote.items;
  const principal = items.find((item) => item.partidaId === sesion?.partidaId) ?? items[0];
  const piezasHechas = items.reduce((total, item) => total + (item.hechoPiezas ?? 0), 0);
  const avance = lote.cantidadPlanificada > 0
    ? Math.min(100, Math.round(piezasHechas / lote.cantidadPlanificada * 100))
    : 0;

  function actualizar(partidaId: string, cambio: Partial<FilaItem>): void {
    setFilas((actual) => ({
      ...actual,
      [partidaId]: { ...(actual[partidaId] ?? filaInicial()), ...cambio },
    }));
  }

  function repartirTiempo(): void {
    const conPiezas = items.filter((item) => Number(filas[item.partidaId]?.piezas ?? '0') > 0);
    const objetivo = conPiezas.length > 0 ? conPiezas : items;
    const base = Math.floor(minutosSesion / objetivo.length);
    const resto = minutosSesion % objetivo.length;
    setFilas((actual) => {
      const siguiente = { ...actual };
      objetivo.forEach((item, indice) => {
        const valor = base + (indice < resto ? 1 : 0);
        siguiente[item.partidaId] = {
          ...(siguiente[item.partidaId] ?? filaInicial()),
          minutos: valor > 0 ? String(valor) : '',
        };
      });
      return siguiente;
    });
  }

  async function registrarPrimeraPieza(item: CorridaItem): Promise<void> {
    if (!sesion || !lote) return;
    setProcesandoPrimera(item.partidaId);
    setMensaje(null);
    try {
      const respuesta = await registrarInspeccionAccion({
        ordenId: lote.ordenId,
        corridaId: lote.id,
        partidaId: item.partidaId,
        codigoItem: item.codigoItem,
        tipo: 'PRIMERA_PIEZA',
        resultado: 'APROBADA',
        cantidadInspeccionada: 1,
        cantidadOk: 1,
        cantidadNok: 0,
        cantidadRetrabajo: 0,
        ...(observacionesPrimera[item.partidaId]?.trim()
          ? { observaciones: observacionesPrimera[item.partidaId]!.trim() }
          : {}),
      });
      if (!respuesta.exito) {
        setMensaje({ tipo: 'error', texto: respuesta.error });
        return;
      }
      setPrimeraPiezaAprobada((actual) => ({ ...actual, [item.partidaId]: true }));
      setMensaje({ tipo: 'ok', texto: `Primera pieza de ${item.codigoItem} aprobada.` });
    } finally {
      setProcesandoPrimera(null);
    }
  }

  async function finalizar(motivoExceso?: MotivoExceso): Promise<void> {
    if (!sesion || !principal) return;
    setMensaje(null);

    const pendiente = items.find((item) => (
      item.primeraPiezaPendiente && !primeraPiezaAprobada[item.partidaId]
    ));
    if (pendiente) {
      setMensaje({
        tipo: 'error',
        texto: `Aprueba la primera pieza de ${pendiente.codigoItem} antes de finalizar el lote.`,
      });
      return;
    }

    // La pausa automática por jornada pide el motivo antes de cerrar. La captura
    // del formulario se conserva: solo se interpone el paso y se reintenta con
    // el mismo payload en cuanto se confirma.
    if (sesionPausadaPorJornada && !motivoExceso) {
      setErrorMotivo(null);
      setMotivoAbierto(true);
      return;
    }

    // La hora de fin es opcional: si se captura, se interpreta en el taller y
    // debe caer entre el inicio de la sesión y ahora (admite turno nocturno).
    // En una pausa por jornada no se captura: manda el corte registrado.
    let horaFinPayload: string | undefined;
    if (!sesionPausadaPorJornada && horaFin.trim() !== '') {
      const resuelta = resolverHoraFinSesion(horaFin, sesion.fechaInicio, new Date(ahora));
      if (!resuelta) {
        setMensaje({
          tipo: 'error',
          texto: `La hora de fin debe estar entre el inicio de la sesión (${etiquetaFechaHora(sesion.fechaInicio)}) y la hora actual del taller (${ahoraHoraInputNegocio(new Date(ahora))}). Si acabas de terminar, deja el campo vacío.`,
        });
        return;
      }
      horaFinPayload = resuelta.valor;
    }

    let totalMinutos = 0;
    const itemsIntegrados = [];
    for (const item of items) {
      const fila = filas[item.partidaId] ?? filaInicial();
      const piezas = Number(fila.piezas);
      if (!Number.isInteger(piezas) || piezas < 0) {
        setMensaje({ tipo: 'error', texto: `Las piezas de ${item.codigoItem} deben ser un entero.` });
        return;
      }
      if (item.pendientePiezas != null && piezas > item.pendientePiezas) {
        setMensaje({
          tipo: 'error',
          texto: `${item.codigoItem}: no puedes declarar más de ${item.pendientePiezas} piezas pendientes.`,
        });
        return;
      }
      const minutos = Number(fila.minutos);
      if (fila.minutos.trim() === '' || !Number.isFinite(minutos) || minutos <= 0) {
        setMensaje({
          tipo: 'error',
          texto: `Indica los minutos de ${item.codigoItem}; usa «Repartir el tiempo» para calcularlos.`,
        });
        return;
      }
      totalMinutos += minutos;

      let consumo = null;
      if (item.requiereConsumo && piezas > 0) {
        const usado = Number(fila.usado);
        const merma = Number(fila.merma);
        if (!Number.isFinite(usado) || !Number.isFinite(merma) || usado < 0 || merma < 0
          || usado + merma <= 0) {
          setMensaje({
            tipo: 'error',
            texto: `Captura el consumo de material de ${item.codigoItem}.`,
          });
          return;
        }
        if (fila.motivo.trim().length < 3) {
          setMensaje({
            tipo: 'error',
            texto: `Indica el motivo del consumo de ${item.codigoItem}.`,
          });
          return;
        }
        consumo = {
          materialId: item.catalogoMaterialId ?? null,
          cantidadUsada: usado,
          cantidadScrap: merma,
          motivo: fila.motivo.trim(),
        };
      }

      itemsIntegrados.push({
        partidaId: item.partidaId,
        piezas,
        minutos,
        ...(consumo ? { consumo } : {}),
      });
    }
    // El servidor acepta como máximo el tiempo neto de la sesión (con un minuto
    // de gracia cuando aún no pasa de un minuto); replicarlo evita un rechazo tardío.
    if (totalMinutos > Math.max(minutosSesion, 1)) {
      setMensaje({
        tipo: 'error',
        texto: `La suma de minutos (${totalMinutos}) supera el tiempo neto de la sesión (${minutosSesion} min).`,
      });
      return;
    }

    setProcesando(true);
    try {
      const respuesta = await cerrarSesionOperadorAccion({
        sesionId: sesion.sesionId,
        piezasProducidas: Number(filas[principal.partidaId]?.piezas ?? '0'),
        estadoDestino: 'finalizada',
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        ...(horaFinPayload ? { horaFin: horaFinPayload } : {}),
        ...(motivoExceso ?? {}),
        itemsIntegrados,
      });
      if (!respuesta.exito) {
        setMensaje({
          tipo: 'error',
          texto: mensajeDeError(respuesta.codigo, respuesta.error),
        });
        return;
      }
      onCerrado?.('Lote finalizado. Cada ítem quedó con su avance y consumo.');
      onCerrar();
    } finally {
      setProcesando(false);
    }
  }

  /** C31: confirma el motivo del exceso de jornada y reintenta el cierre. */
  function confirmarMotivo(): void {
    const texto = detalleMotivo.trim();
    if (opcionMotivo === 'OTRO' && texto.length < 10) {
      setErrorMotivo('Escribe al menos 10 caracteres para explicar la demora.');
      return;
    }
    const detalle = opcionMotivo === 'OTRO'
      ? texto
      : `Pausa automática por jornada; corte ${sesion?.fechaFin
        ? etiquetaFechaHora(sesion.fechaFin)
        : 'de la jornada'}`;
    setErrorMotivo(null);
    setMotivoAbierto(false);
    void finalizar({ motivoExceso: opcionMotivo, detalleExceso: detalle });
  }

  return (
    <Dialog open={lote !== null} onOpenChange={(abierto) => { if (!abierto && !procesando) onCerrar(); }}>
      <DialogContent
        className="max-h-[90vh] max-w-4xl overflow-y-auto"
        data-testid="dialogo-cierre-lote"
      >
        <DialogHeader>
          <DialogTitle>Finalizar lote {lote.codigo}</DialogTitle>
          <DialogDescription>
            {lote.folioOrden} · {lote.clienteNombre} · {lote.procesoNombre}
          </DialogDescription>
        </DialogHeader>

        <section className="grid gap-2 rounded-lg border border-borde bg-superficie-2/40 p-3 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span>
              Inicio: <strong>{sesion ? etiquetaFechaHora(sesion.fechaInicio) : 'sin sesión'}</strong>
            </span>
            {sesion?.operadorNombre ? <span>Operador: <strong>{sesion.operadorNombre}</strong></span> : null}
            {sesion ? (
              <span>
                Tiempo acumulado: <strong>{tiempoAcumuladoLegible(sesion.horasNetas)}</strong>
              </span>
            ) : null}
            {sesion && sesionPausadaPorJornada ? (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-advertencia-suave px-2 py-0.5 text-[11px] font-semibold text-advertencia-texto"
                data-testid="corte-jornada-cierre-lote"
              >
                Pausada por jornada
                {finJornada ? ` · ${etiquetaFechaHora(finJornada.toISOString())}` : ''}
              </span>
            ) : sesion ? (
              <ContadorSesionVivo
                fechaInicio={sesion.fechaInicio}
                limiteHoras={lote.limiteHoras ?? 0}
                testId="contador-cierre-lote"
              />
            ) : null}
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
        </section>

        {!sesion ? (
          <p role="alert" className="rounded-md border border-advertencia/40 bg-advertencia-suave p-3 text-sm text-advertencia-texto">
            El lote no tiene una sesión activa. Actualiza el tablero.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
            Ítems del lote
          </h3>
          <Button type="button" variante="contorno" tamano="sm" onClick={repartirTiempo}>
            Repartir el tiempo de esta sesión ({minutosSesion} min)
          </Button>
        </div>
        <p className="text-xs text-texto-secundario">
          El lote se trabajó en una sola corrida: los minutos se reparten entre sus ítems.
          Puedes ajustarlos a mano; la suma no debe exceder el tiempo de la sesión activa.
        </p>

        <div className="grid gap-3">
          {items.map((item) => {
            const fila = filas[item.partidaId] ?? filaInicial();
            const primeraAprobada = !item.primeraPiezaPendiente
              || primeraPiezaAprobada[item.partidaId];
            return (
              <section
                key={item.partidaId}
                className="grid gap-3 rounded-lg border border-borde p-3"
                data-testid={`cierre-item-${item.partidaId}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-texto-primario">
                      <span className="font-mono">{item.codigoItem}</span>
                      {item.descripcion ? ` · ${item.descripcion}` : ''}
                    </p>
                    <p className="text-xs text-texto-secundario">
                      {item.materialCodigo
                        ? `${item.materialCodigo} · ${item.materialNombre ?? 'Material'}`
                        : 'Sin material de catálogo'}
                      {item.pendientePiezas != null
                        ? ` · ${formatearNumero(item.pendientePiezas, 0)} pendientes`
                        : ''}
                      {item.hechoPiezas != null
                        ? ` · ${formatearNumero(item.hechoPiezas, 0)} acumuladas`
                        : ''}
                    </p>
                  </div>
                  {item.primeraPiezaPendiente ? (
                    primeraAprobada
                      ? <Badge variante="exito">Primera pieza aprobada</Badge>
                      : <Badge variante="alerta">Primera pieza pendiente</Badge>
                  ) : null}
                  {item.materialCliente ? <Badge variante="info">Material del cliente</Badge> : null}
                  {item.consumoRegistrado ? <Badge variante="exito">Consumo registrado</Badge> : null}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className={CLASE_ETIQUETA}>
                    Piezas de esta sesión
                    <Input
                      type="number"
                      min={0}
                      max={item.pendientePiezas ?? undefined}
                      step={1}
                      value={fila.piezas}
                      onChange={(evento) => actualizar(item.partidaId, { piezas: evento.target.value })}
                      data-testid={`cierre-piezas-${item.codigoItem}`}
                    />
                  </label>
                  <label className={CLASE_ETIQUETA}>
                    Minutos de esta sesión
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={fila.minutos}
                      onChange={(evento) => actualizar(item.partidaId, { minutos: evento.target.value })}
                      placeholder="Obligatorio"
                      data-testid={`cierre-minutos-${item.codigoItem}`}
                    />
                  </label>
                  <div className="grid gap-1 text-xs font-medium text-texto-secundario">
                    Total acumulado
                    <span className="flex min-h-9 items-center text-sm font-semibold text-texto-primario">
                      {formatearNumero((item.hechoPiezas ?? 0) + (Number(fila.piezas) || 0), 0)} piezas
                    </span>
                  </div>
                </div>

                {item.requiereConsumo ? (
                  <div className="grid gap-3 rounded-md border border-borde bg-superficie-2/30 p-2 sm:grid-cols-3">
                    <label className={CLASE_ETIQUETA}>
                      Material usado
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={fila.usado}
                        onChange={(evento) => actualizar(item.partidaId, { usado: evento.target.value })}
                        data-testid={`cierre-usado-${item.codigoItem}`}
                      />
                    </label>
                    <label className={CLASE_ETIQUETA}>
                      Merma
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={fila.merma}
                        onChange={(evento) => actualizar(item.partidaId, { merma: evento.target.value })}
                        data-testid={`cierre-merma-${item.codigoItem}`}
                      />
                    </label>
                    <label className={CLASE_ETIQUETA}>
                      Motivo del consumo
                      <Input
                        maxLength={200}
                        value={fila.motivo}
                        onChange={(evento) => actualizar(item.partidaId, { motivo: evento.target.value })}
                        placeholder="Para qué se usó"
                        data-testid={`cierre-motivo-${item.codigoItem}`}
                      />
                    </label>
                  </div>
                ) : null}

                {item.primeraPiezaPendiente && !primeraAprobada ? (
                  <div className="grid gap-2 rounded-md border border-advertencia/40 bg-advertencia-suave/40 p-2">
                    <p className="text-xs text-advertencia-texto">
                      Aprueba la primera pieza de este ítem dentro del cierre; no hace falta abrir su ficha.
                    </p>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                      <label className={CLASE_ETIQUETA}>
                        Observaciones (opcional)
                        <Input
                          maxLength={1000}
                          value={observacionesPrimera[item.partidaId] ?? ''}
                          onChange={(evento) => setObservacionesPrimera((actual) => ({
                            ...actual,
                            [item.partidaId]: evento.target.value,
                          }))}
                          placeholder="Medidas y acabado conforme al plano"
                        />
                      </label>
                      <Button
                        type="button"
                        variante="contorno"
                        disabled={procesandoPrimera === item.partidaId}
                        onClick={() => void registrarPrimeraPieza(item)}
                        data-testid={`aprobar-primera-${item.codigoItem}`}
                      >
                        {procesandoPrimera === item.partidaId ? 'Registrando…' : 'Aprobar primera pieza'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>

        <section className="grid gap-2 rounded-lg border border-borde p-3" aria-label="Pausas del lote">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
            Pausas del lote
          </h3>
          {(lote.pausas ?? []).length === 0 ? (
            <p className="text-sm text-texto-secundario">Este lote no tiene pausas registradas.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {(lote.pausas ?? []).map((pausa) => (
                <li key={pausa.sesionId} className="flex flex-wrap gap-x-3">
                  <span className="font-medium">
                    {pausa.motivo ?? 'Pausa'}
                  </span>
                  <span className="text-texto-secundario">
                    {etiquetaFechaHora(pausa.fechaInicio)}
                    {pausa.fechaFin ? ` a ${etiquetaFechaHora(pausa.fechaFin)}` : ''}
                  </span>
                  {pausa.nota ? <span className="text-texto-secundario">· {pausa.nota}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={CLASE_ETIQUETA}>
            Nota general del cierre (opcional)
            <Textarea
              maxLength={1000}
              value={notas}
              onChange={(evento) => setNotas(evento.target.value)}
              placeholder="Observaciones del lote"
            />
          </label>
          {sesionPausadaPorJornada ? (
            <div className="grid gap-1 rounded-lg border border-advertencia/50 bg-advertencia-suave/40 p-3 text-xs text-advertencia-texto">
              <span className="font-semibold">Hora de fin de la jornada</span>
              <span>
                {finJornada
                  ? `El cierre usará el corte registrado: ${etiquetaFechaHora(finJornada.toISOString())}.`
                  : 'El cierre usará el corte registrado por la pausa automática.'}
                {' '}No necesitas capturar la hora.
              </span>
            </div>
          ) : (
            <label className={CLASE_ETIQUETA}>
              Hora real de fin (opcional)
              <Input
                type="time"
                value={horaFin}
                onChange={(evento) => setHoraFin(evento.target.value)}
                data-testid="hora-fin-cierre-lote"
              />
              <span className="text-xs font-normal text-texto-tenue">
                Déjala vacía si terminaste ahora. Solo si el lote terminó antes y la
                sesión quedó abierta; se interpreta en hora del taller (Tijuana).
              </span>
            </label>
          )}
        </div>

        {motivoAbierto ? (
          <section
            aria-label="Motivo de las horas excedidas"
            className="grid gap-3 rounded-lg border border-advertencia/60 bg-advertencia-suave p-3"
            data-testid="motivo-exceso-lote"
          >
            <div>
              <p className="text-sm font-semibold text-advertencia-texto">
                La jornada se cumplió antes de cerrar el lote
              </p>
              <p className="text-xs text-texto-secundario">
                Indica por qué la sesión siguió abierta al terminar la jornada. El motivo
                queda en la trazabilidad del lote.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={CLASE_ETIQUETA}>
                Motivo
                <select
                  className="min-h-9 rounded-md border border-borde bg-superficie px-2 text-sm text-texto-primario"
                  value={opcionMotivo}
                  onChange={(evento) => {
                    setOpcionMotivo(evento.target.value as 'OLVIDE_CERRAR' | 'OTRO');
                    setErrorMotivo(null);
                  }}
                  data-testid="motivo-exceso-opcion"
                >
                  <option value="OLVIDE_CERRAR">Olvidé cerrar la sesión</option>
                  <option value="OTRO">Otro motivo</option>
                </select>
              </label>
              {opcionMotivo === 'OTRO' ? (
                <label className={CLASE_ETIQUETA}>
                  Detalle (mínimo 10 caracteres)
                  <Input
                    maxLength={270}
                    value={detalleMotivo}
                    onChange={(evento) => setDetalleMotivo(evento.target.value)}
                    placeholder="Explica qué pasó"
                    data-testid="motivo-exceso-detalle"
                  />
                </label>
              ) : null}
            </div>
            {errorMotivo ? (
              <p role="alert" className="text-sm text-peligro-texto">{errorMotivo}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button variante="contorno" type="button" onClick={() => setMotivoAbierto(false)}>
                Volver al formulario
              </Button>
              <Button type="button" onClick={confirmarMotivo} data-testid="confirmar-motivo-exceso">
                Confirmar motivo y finalizar
              </Button>
            </div>
          </section>
        ) : null}

        {mensaje ? (
          <p
            role={mensaje.tipo === 'error' ? 'alert' : 'status'}
            className={mensaje.tipo === 'error' ? 'text-sm text-peligro-texto' : 'text-sm text-exito-texto'}
          >
            {mensaje.texto}
          </p>
        ) : null}

        <DialogFooter className="flex flex-wrap gap-2">
          <Button type="button" variante="contorno" disabled={procesando} onClick={onCerrar}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={procesando || !sesion}
            onClick={() => void finalizar()}
            data-testid="confirmar-cierre-lote"
          >
            {procesando
              ? 'Cerrando lote…'
              : sesionPausadaPorJornada
                ? 'Actualizar avance y finalizar'
                : 'Finalizar lote'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
