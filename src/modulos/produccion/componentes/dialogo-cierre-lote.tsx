'use client';

import { useEffect, useRef, useState } from 'react';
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
import { cerrarSesionSupervisorAccion } from '@/modulos/produccion/acciones/cerrar-sesion-supervisor';
import { registrarInspeccionAccion } from '@/modulos/produccion/acciones/registrar-inspeccion';
import { calcularHorasSesion } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';
import type { CorridaItem, LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  ahoraHoraInputNegocio,
  resolverHoraFinSesion,
} from '@/modulos/produccion/utilidades/horas-extra';
import {
  excedeUmbralCierreEstimado,
  horaFinSugerida,
  requiereAprobacionExcesoEstimado,
} from '@/modulos/produccion/utilidades/cierre-estimado';
import { etiquetaFechaHoraNegocio, tiempoAcumuladoLegible } from '@/modulos/produccion/utilidades/formato-operador';

import { ContadorSesionVivo } from './contador-sesion-vivo';

interface PropsDialogoCierreLote {
  lote: LoteTablero | null;
  onCerrar: () => void;
  /** Se invoca solo cuando el servidor confirmó el cierre. */
  onCerrado?: (mensaje: string) => void;
  /** El operador cierra su sesión; el administrador la cierra en su nombre. */
  modo?: 'operador' | 'supervisor';
}

type FilaItem = {
  piezas: string;
  /** Hora real de término del ítem en formato `HH:mm` del taller. */
  horaFin: string;
  usado: string;
  merma: string;
};

type Mensaje = { tipo: 'ok' | 'error'; texto: string; codigo?: string };

type MotivoExceso = {
  motivoExceso: 'OLVIDE_CERRAR' | 'OTRO';
  detalleExceso: string;
};

const CLASE_ETIQUETA = 'grid gap-1 text-xs font-medium text-texto-secundario';

function filaInicial(): FilaItem {
  return { piezas: '0', horaFin: '', usado: '0', merma: '0' };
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
      return 'La hora real de un ítem no deja minutos de trabajo. Revisa el orden de las horas.';
    case 'minutos_exceden_sesion':
      return 'La suma de minutos supera el tiempo real de la sesión hasta la última hora declarada.';
    case 'primera_pieza_pendiente':
      return 'Falta aprobar la primera pieza de uno de los ítems del lote.';
    case 'item_en_otro_recurso':
      return 'Un ítem del lote tiene una operación programada en otro equipo. Créale un lote aparte.';
    case 'horas_extra_sin_autorizacion':
      return 'El tiempo del día supera la jornada. Puedes usar el corte de jornada o corregir la hora real de cada ítem; el lote sigue editable.';
    case 'hora_fin_requerida':
      return 'El tiempo del lote supera el estimado en más de 1 h. Indica la hora real de conclusión.';
    case 'motivo_exceso_requerido':
      return 'El tiempo declarado supera el estimado del lote. Indica el motivo antes de cerrar.';
    case 'aprobacion_supervisor_requerida':
      return 'El tiempo declarado supera el doble del estimado. La solicitud de aprobación quedó enviada; el lote sigue abierto hasta que un supervisor la apruebe.';
    case 'sesion_no_activa':
      return 'La sesión del lote ya no está activa. Actualiza el tablero.';
    case 'items_incompletos':
      return 'El formulario no incluye todos los ítems del lote. Actualiza el tablero.';
    default:
      return texto;
  }
}

/**
 * Detalle que acompaña al motivo del exceso. Siempre se envía: el servidor
 * registra el motivo solo cuando llegan motivo y detalle juntos.
 */
function detalleExcesoAutomatico(
  opcion: 'OLVIDE_CERRAR' | 'OTRO',
  detalle: string,
  horasPorItem: string,
  corte: string | null,
): string {
  if (opcion === 'OTRO') return detalle.trim();
  if (horasPorItem) return `Hora real declarada por ítem: ${horasPorItem}`.slice(0, 270);
  if (corte) return `Pausa automática por jornada; corte ${corte}`;
  return 'Se olvidó cerrar la sesión';
}

/** Minutos netos (sin comida) que el servidor aceptará para repartir en el lote. */
function minutosNetosSesion(inicio: Date, fin: Date): number {
  if (!Number.isFinite(inicio.getTime()) || !Number.isFinite(fin.getTime()) || fin < inicio) {
    return 0;
  }
  return Math.max(0, Math.floor(calcularHorasSesion(inicio, fin).horasNetas * 60));
}

/**
 * Prellena la hora real de cada ítem. El lote se trabajó en una sola corrida, así
 * que el fin de cada ítem es el inicio más el estimado acumulado. La ventana por
 * defecto es `min(estimado, transcurrido)`: una pausa por jornada ya no reparte
 * las 8 h entre ítems de minutos. `ventanaMinutos` permite usar explícitamente el
 * corte de jornada o el tiempo declarado en el campo único.
 */
function horasFinIniciales(
  lote: LoteTablero,
  ahora: Date,
  ventanaMinutos?: number,
): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const item of lote.items) resultado[item.partidaId] = '';

  const sesion = lote.sesion;
  if (!sesion || lote.items.length === 0) return resultado;
  const inicio = new Date(sesion.fechaInicio);
  if (Number.isNaN(inicio.getTime())) return resultado;

  const pausada = sesion.pendienteActualizacionAvance === true;
  const corte = sesion.fechaFin ? new Date(sesion.fechaFin) : null;
  const techo = pausada && corte && !Number.isNaN(corte.getTime())
    ? corte
    : new Date(ahora.getTime() - 120_000);
  const inicioMs = inicio.getTime();
  const techoMs = Math.max(inicioMs, techo.getTime());
  const transcurrido = techoMs - inicioMs;

  const pesos = lote.items.map((item) => Math.max(item.horasEstimadas ?? 0, 0));
  const suma = pesos.reduce((total, peso) => total + peso, 0);
  // El estimado del lote es `limiteHoras`; los pesos por ítem solo reparten ese
  // total. Si el lote no tiene estimado, la ventana cae al tiempo transcurrido.
  const limite = Math.max(lote.limiteHoras ?? 0, 0);
  const estimadoHoras = limite > 0
    ? limite
    : suma;
  const estimadoMs = estimadoHoras * 3_600_000;
  const solicitado = ventanaMinutos === undefined
    ? Math.min(estimadoMs > 0 ? estimadoMs : transcurrido, transcurrido)
    : Math.min(ventanaMinutos * 60_000, transcurrido);
  const ventana = Math.max(0, solicitado);
  if (ventana <= 0) return resultado;

  let acumulado = 0;
  lote.items.forEach((item, indice) => {
    const fraccion = suma > 0 ? pesos[indice]! / suma : 1 / lote.items.length;
    acumulado += fraccion;
    const finMs = inicioMs + Math.min(acumulado, 1) * ventana;
    if (finMs <= inicioMs) return;
    // Truncar, no redondear: un corte con segundos (11:26:30) no debe proponer
    // un fin posterior al corte ni disparar horas extra por 30 segundos.
    const truncado = Math.floor(finMs / 60_000) * 60_000;
    resultado[item.partidaId] = ahoraHoraInputNegocio(new Date(truncado));
  });
  return resultado;
}

/**
 * Cierre del lote en un solo formulario: piezas, hora real de término, primera
 * pieza y consumo por ítem; pausas del lote como historial de solo lectura.
 */
export function DialogoCierreLote({
  lote,
  onCerrar,
  onCerrado,
  modo = 'operador',
}: PropsDialogoCierreLote) {
  const [filas, setFilas] = useState<Record<string, FilaItem>>({});
  const [motivoConsumo, setMotivoConsumo] = useState('');
  const [notas, setNotas] = useState('');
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
  const panelMotivoRef = useRef<HTMLElement | null>(null);
  // Cierre por estimado: campo único de fin del lote, oculto hasta que el tiempo
  // neto supera el estimado en más de 1 h o el operador lo abre a voluntad.
  const [horaFinLoteVisible, setHoraFinLoteVisible] = useState(false);
  const [horaFinLoteValor, setHoraFinLoteValor] = useState('');
  const [horaFinLoteTocada, setHoraFinLoteTocada] = useState(false);
  const [ajustarPorItem, setAjustarPorItem] = useState(false);

  // Al abrir otro lote se reinicia la captura. Patrón de React para derivar
  // estado de una prop sin un efecto que provoque renders en cascada.
  if (lote && lote.id !== loteIdVisto) {
    setLoteIdVisto(lote.id);
    const inicio = horasFinIniciales(lote, new Date());
    const siguiente: Record<string, FilaItem> = {};
    for (const item of lote.items) {
      siguiente[item.partidaId] = { ...filaInicial(), horaFin: inicio[item.partidaId] ?? '' };
    }
    setFilas(siguiente);
    setMotivoConsumo('');
    setPrimeraPiezaAprobada({});
    setObservacionesPrimera({});
    setNotas('');
    setMensaje(null);
    setMotivoAbierto(false);
    setOpcionMotivo('OLVIDE_CERRAR');
    setDetalleMotivo('');
    setErrorMotivo(null);
    setHoraFinLoteVisible(false);
    setHoraFinLoteValor('');
    setHoraFinLoteTocada(false);
    setAjustarPorItem(false);
  } else if (!lote && loteIdVisto !== null) {
    // Al cerrarse, olvida el lote para que reabrirlo vuelva a iniciar limpio.
    setLoteIdVisto(null);
  }

  const sesionPausadaPorJornada = lote?.sesion?.pendienteActualizacionAvance === true;
  const finJornada = lote?.sesion?.fechaFin ? new Date(lote.sesion.fechaFin) : null;

  useEffect(() => {
    if (!lote?.sesion) return;
    const intervalo = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(intervalo);
  }, [lote?.sesion]);

  // El panel de motivo se abre junto al pie, pero si el operador estaba
  // desplazado hacia arriba se trae a la vista en lugar de quedar oculto.
  useEffect(() => {
    if (!motivoAbierto) return;
    panelMotivoRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [motivoAbierto]);

  if (!lote) {
    return (
      <Dialog open={false} onOpenChange={() => onCerrar()}>
        <DialogContent />
      </Dialog>
    );
  }

  const sesion = lote.sesion;
  const items = lote.items;
  const limiteHoras = lote.limiteHoras ?? 0;
  const principal = items.find((item) => item.partidaId === sesion?.partidaId) ?? items[0];
  const piezasHechas = items.reduce((total, item) => total + (item.hechoPiezas ?? 0), 0);
  const avance = lote.cantidadPlanificada > 0
    ? Math.min(100, Math.round(piezasHechas / lote.cantidadPlanificada * 100))
    : 0;
  const requiereMotivoConsumo = items.some((item) => (
    item.requiereConsumo && Number(filas[item.partidaId]?.piezas ?? '0') > 0
  ));

  // Hora del taller una sola vez para todo el diálogo. El corte y los campos
  // se comparan en el mismo instante que calcula el servidor.
  const corteTexto = finJornada ? etiquetaFechaHoraNegocio(finJornada.toISOString()) : null;
  const ultimoDeclarado = items.reduce<Date | null>((mayor, item) => {
    const valor = filas[item.partidaId]?.horaFin ?? '';
    const resuelta = resolverHoraFinSesion(valor, sesion?.fechaInicio ?? '', new Date(ahora));
    if (!resuelta) return mayor;
    return !mayor || resuelta.instante.getTime() > mayor.getTime() ? resuelta.instante : mayor;
  }, null);
  const finAntesDelCorte = Boolean(
    sesionPausadaPorJornada && finJornada && ultimoDeclarado
    && ultimoDeclarado.getTime() < finJornada.getTime() - 60_000,
  );
  const finDespuesDelCorte = Boolean(
    sesionPausadaPorJornada && finJornada && ultimoDeclarado
    && ultimoDeclarado.getTime() > finJornada.getTime() + 60_000,
  );
  // Cierre por estimado del lote: medida neta y campo único.
  const inicioSesion = sesion ? new Date(sesion.fechaInicio) : null;
  const techoTranscurrido = sesionPausadaPorJornada && finJornada
    && !Number.isNaN(finJornada.getTime())
    ? finJornada
    : new Date(ahora - 120_000);
  const minutosTranscurridos = inicioSesion && !Number.isNaN(inicioSesion.getTime())
    ? minutosNetosSesion(inicioSesion, techoTranscurrido)
    : 0;
  const excedeEstimadoTranscurrido = excedeUmbralCierreEstimado(
    limiteHoras,
    minutosTranscurridos / 60,
  );
  const horaFinLoteSugerida = sesion
    ? ahoraHoraInputNegocio(horaFinSugerida(sesion.fechaInicio, limiteHoras))
    : '';
  const horaFinLoteEfectiva = horaFinLoteTocada ? horaFinLoteValor : horaFinLoteSugerida;
  const horaFinLoteResuelta = sesion && horaFinLoteEfectiva
    ? resolverHoraFinSesion(horaFinLoteEfectiva, sesion.fechaInicio, new Date(ahora))
    : null;
  const minutosDeclarados = inicioSesion && horaFinLoteResuelta
    ? minutosNetosSesion(inicioSesion, horaFinLoteResuelta.instante)
    : minutosTranscurridos;
  const campoHoraFinLoteVisible = excedeEstimadoTranscurrido || horaFinLoteVisible;
  const motivoDeclaradoRequerido = campoHoraFinLoteVisible
    && excedeUmbralCierreEstimado(limiteHoras, minutosDeclarados / 60);
  const aprobacionDeclaradaRequerida = campoHoraFinLoteVisible
    && requiereAprobacionExcesoEstimado(limiteHoras, minutosDeclarados / 60);
  const horasPorItemTexto = items
    .map((item) => {
      const valor = filas[item.partidaId]?.horaFin?.trim() ?? '';
      return valor ? `${item.codigoItem} ${valor}` : '';
    })
    .filter((valor) => valor !== '')
    .join(', ');

  function actualizar(partidaId: string, cambio: Partial<FilaItem>): void {
    setFilas((actual) => ({
      ...actual,
      [partidaId]: { ...(actual[partidaId] ?? filaInicial()), ...cambio },
    }));
  }

  /** Reparte el fin de cada ítem en proporción a su estimado para una ventana. */
  function repartirFines(minutos: number): void {
    if (!lote) return;
    const horas = horasFinIniciales(lote, new Date(), minutos);
    setFilas((actual) => {
      const siguiente: Record<string, FilaItem> = {};
      for (const item of lote.items) {
        siguiente[item.partidaId] = {
          ...(actual[item.partidaId] ?? filaInicial()),
          horaFin: horas[item.partidaId] ?? '',
        };
      }
      return siguiente;
    });
  }

  /** Abre el campo único con la hora actual del taller. */
  function corregirHoraLote(): void {
    setHoraFinLoteValor(ahoraHoraInputNegocio(new Date()));
    setHoraFinLoteTocada(true);
    setHoraFinLoteVisible(true);
    setMensaje(null);
  }

  /**
   * Respaldo del cierre: vuelve a la hora actual del taller y reparte los fines
   * por ítem. Se lee el reloj en el clic, no el último render de 30 s.
   */
  function usarHoraAhoraLote(): void {
    setHoraFinLoteVisible(true);
    cambiarHoraFinLote(ahoraHoraInputNegocio(new Date()));
  }

  /** Cambia la hora del lote y recalcula los fines por ítem. */
  function cambiarHoraFinLote(valor: string): void {
    setHoraFinLoteValor(valor);
    setHoraFinLoteTocada(true);
    setMensaje(null);
    if (!sesion || !inicioSesion) return;
    const resuelta = resolverHoraFinSesion(valor, sesion.fechaInicio, new Date());
    if (resuelta) repartirFines(minutosNetosSesion(inicioSesion, resuelta.instante));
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

    // El reloj se lee en el clic: el último render puede tener hasta 30 s de
    // antigüedad y rechazar una hora que ya es válida.
    const ahoraCierre = new Date();
    const horaFinLoteResueltaCierre = horaFinLoteEfectiva
      ? resolverHoraFinSesion(horaFinLoteEfectiva, sesion.fechaInicio, ahoraCierre)
      : null;
    if (campoHoraFinLoteVisible && !horaFinLoteResueltaCierre) {
      setMensaje({
        tipo: 'error',
        texto: 'La hora real del lote debe estar entre el inicio de la sesión y la hora actual del taller.',
      });
      return;
    }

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

    if (requiereMotivoConsumo && motivoConsumo.trim().length < 3) {
      setMensaje({
        tipo: 'error',
        texto: 'Indica el motivo del consumo de material del lote (mínimo 3 caracteres).',
      });
      return;
    }

    // Piezas y consumo por ítem: se validan antes de resolver las horas.
    const consumoPorItem = new Map<string, {
      materialId: string | null;
      cantidadUsada: number;
      cantidadScrap: number;
      motivo: string;
    }>();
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
        consumoPorItem.set(item.partidaId, {
          materialId: item.catalogoMaterialId ?? null,
          cantidadUsada: usado,
          cantidadScrap: merma,
          motivo: motivoConsumo.trim(),
        });
      }
    }

    // Hora real de término por ítem: cada ítem cierra su tramo.
    const conHoras = [];
    for (const item of items) {
      const fila = filas[item.partidaId] ?? filaInicial();
      if (fila.horaFin.trim() === '') {
        setMensaje({
          tipo: 'error',
          texto: `Indica la hora real de término de ${item.codigoItem}.`,
        });
        return;
      }
      const resuelta = resolverHoraFinSesion(fila.horaFin, sesion.fechaInicio, ahoraCierre);
      if (!resuelta) {
        setMensaje({
          tipo: 'error',
          texto: `La hora real de ${item.codigoItem} debe estar entre el inicio de la sesión (${etiquetaFechaHoraNegocio(sesion.fechaInicio)}) y la hora actual del taller.`,
        });
        return;
      }
      conHoras.push({ item, fila, ...resuelta });
    }
    conHoras.sort((a, b) => a.instante.getTime() - b.instante.getTime());
    for (let indice = 1; indice < conHoras.length; indice += 1) {
      if (conHoras[indice]!.instante.getTime() <= conHoras[indice - 1]!.instante.getTime()) {
        setMensaje({
          tipo: 'error',
          texto: `La hora real de ${conHoras[indice]!.item.codigoItem} debe ser posterior a la del ítem anterior.`,
        });
        return;
      }
    }

    const inicioSesion = new Date(sesion.fechaInicio);
    let minutosAcumulados = 0;
    const itemsIntegrados = [];
    for (const registro of conHoras) {
      const acumulado = minutosNetosSesion(inicioSesion, registro.instante);
      const minutos = acumulado - minutosAcumulados;
      if (minutos <= 0) {
        setMensaje({
          tipo: 'error',
          texto: `La hora real de ${registro.item.codigoItem} no deja minutos de trabajo. Revisa el orden de las horas.`,
        });
        return;
      }
      minutosAcumulados = acumulado;
      const piezas = Number(registro.fila.piezas);
      const consumo = consumoPorItem.get(registro.item.partidaId);
      itemsIntegrados.push({
        partidaId: registro.item.partidaId,
        piezas,
        minutos,
        ...(consumo ? { consumo } : {}),
      });
    }
    const ultimo = conHoras[conHoras.length - 1]!;
    const totalMinutos = minutosAcumulados;

    // Declarar un fin anterior al corte reduce las horas del día. No se bloquea:
    // la nota en vivo de la cabecera lo explica y el cierre sigue adelante.
    const estimadoMinutos = limiteHoras * 60;
    const excedeEstimado = estimadoMinutos > 0 && totalMinutos > estimadoMinutos + 60;
    const motivoRequerido = sesionPausadaPorJornada
      ? excedeEstimado || finDespuesDelCorte
      : excedeEstimado;

    // En la pausa por jornada el motivo va en el formulario y se envía en el
    // mismo clic. En un cierre normal que supera el estimado se conserva el
    // panel para que el operador elija el motivo.
    if (!sesionPausadaPorJornada && motivoRequerido && !motivoExceso) {
      setErrorMotivo(null);
      setMotivoAbierto(true);
      return;
    }
    if (sesionPausadaPorJornada && motivoRequerido && !motivoExceso
      && opcionMotivo === 'OTRO' && detalleMotivo.trim().length < 10) {
      setErrorMotivo('Escribe al menos 10 caracteres para explicar la demora.');
      return;
    }
    const motivoParaEnviar: MotivoExceso | undefined = motivoExceso
      ?? (motivoRequerido
        ? {
          motivoExceso: opcionMotivo,
          detalleExceso: detalleExcesoAutomatico(
            opcionMotivo,
            detalleMotivo,
            horasPorItemTexto,
            corteTexto,
          ),
        }
        : (campoHoraFinLoteVisible || sesionPausadaPorJornada
          ? {
            motivoExceso: 'OLVIDE_CERRAR' as const,
            detalleExceso: detalleExcesoAutomatico(
              'OLVIDE_CERRAR',
              '',
              horasPorItemTexto,
              corteTexto,
            ),
          }
          : undefined));
    setErrorMotivo(null);

    setProcesando(true);
    try {
      const payload = {
        sesionId: sesion.sesionId,
        piezasProducidas: Number(filas[principal.partidaId]?.piezas ?? '0'),
        estadoDestino: 'finalizada' as const,
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        horaFin: ultimo.valor,
        ...(motivoParaEnviar ?? {}),
        itemsIntegrados,
      };
      const respuesta = modo === 'supervisor'
        ? await cerrarSesionSupervisorAccion(payload)
        : await cerrarSesionOperadorAccion(payload);
      if (!respuesta.exito) {
        setMensaje({
          tipo: 'error',
          texto: mensajeDeError(respuesta.codigo, respuesta.error),
          ...(respuesta.codigo ? { codigo: respuesta.codigo } : {}),
        });
        return;
      }
      onCerrado?.(modo === 'supervisor'
        ? 'Lote cerrado por administración. Cada ítem quedó con su avance y consumo.'
        : 'Lote finalizado. Cada ítem quedó con su avance y consumo.');
      onCerrar();
    } finally {
      setProcesando(false);
    }
  }

  /** C31: confirma el motivo del exceso de tiempo y reintenta el cierre. */
  function confirmarMotivo(): void {
    const texto = detalleMotivo.trim();
    if (opcionMotivo === 'OTRO' && texto.length < 10) {
      setErrorMotivo('Escribe al menos 10 caracteres para explicar la demora.');
      return;
    }
    setErrorMotivo(null);
    setMotivoAbierto(false);
    void finalizar({
      motivoExceso: opcionMotivo,
      detalleExceso: detalleExcesoAutomatico(
        opcionMotivo,
        texto,
        horasPorItemTexto,
        sesion?.fechaFin ? etiquetaFechaHoraNegocio(sesion.fechaFin) : null,
      ),
    });
  }

  /** Reaplica el prellenado repartiendo todo el tiempo hasta el corte. */
  function usarCorteJornada(): void {
    if (!lote || !sesion) return;
    const inicio = new Date(sesion.fechaInicio);
    const corte = finJornada && !Number.isNaN(finJornada.getTime())
      ? finJornada
      : new Date(ahora);
    const minutos = Number.isNaN(inicio.getTime())
      ? undefined
      : minutosNetosSesion(inicio, corte);
    const horas = horasFinIniciales(lote, new Date(), minutos);
    setFilas((actual) => {
      const siguiente: Record<string, FilaItem> = {};
      for (const item of lote.items) {
        siguiente[item.partidaId] = {
          ...(actual[item.partidaId] ?? filaInicial()),
          horaFin: horas[item.partidaId] ?? '',
        };
      }
      return siguiente;
    });
    setHoraFinLoteTocada(false);
    setHoraFinLoteValor('');
    setMensaje(null);
  }

  return (
    <Dialog open={lote !== null} onOpenChange={(abierto) => { if (!abierto && !procesando) onCerrar(); }}>
      <DialogContent
        className="max-h-[90vh] max-w-4xl overflow-y-auto"
        data-testid="dialogo-cierre-lote"
      >
        <DialogHeader>
          <DialogTitle>
            {modo === 'supervisor' ? 'Cierre administrativo' : 'Finalizar lote'} {lote.codigo}
          </DialogTitle>
          <DialogDescription>
            {lote.folioOrden} · {lote.clienteNombre} · {lote.procesoNombre}
          </DialogDescription>
        </DialogHeader>

        <section className="grid gap-2 rounded-lg border border-borde bg-superficie-2/40 p-3 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span>
              Inicio: <strong>{sesion ? etiquetaFechaHoraNegocio(sesion.fechaInicio) : 'sin sesión'}</strong>
            </span>
            {sesion?.operadorNombre ? <span>Operador: <strong>{sesion.operadorNombre}</strong></span> : null}
            <span>Estimado: <strong>{formatearNumero(limiteHoras, 2)} h</strong></span>
            <span>
              Transcurrido: <strong>{tiempoAcumuladoLegible(minutosTranscurridos / 60)}</strong>
            </span>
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
                {corteTexto ? ` · corte ${corteTexto}` : ''}
              </span>
            ) : sesion ? (
              <ContadorSesionVivo
                fechaInicio={sesion.fechaInicio}
                limiteHoras={lote.limiteHoras ?? 0}
                testId="contador-cierre-lote"
              />
            ) : null}
          </div>
          <p className="text-xs text-texto-secundario">
            Todas las horas de este formulario son la hora del taller (Tijuana).
          </p>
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

        {sesion ? (
          <section
            className="grid gap-3 rounded-lg border border-borde p-3"
            data-testid="cierre-estimado-lote"
          >
            <p className="text-sm font-semibold" data-testid="resumen-cierre-estimado-lote">
              Inicio {ahoraHoraInputNegocio(new Date(sesion.fechaInicio))}
              {' · '}Estimado {formatearNumero(limiteHoras, 2)} h
              {' · '}Transcurrido {tiempoAcumuladoLegible(minutosTranscurridos / 60)}
            </p>
            {campoHoraFinLoteVisible ? (
              <div className="grid gap-2">
                <label className={CLASE_ETIQUETA}>
                  Hora real de conclusión del lote (taller)
                  <Input
                    id="hora-fin-lote"
                    type="time"
                    value={horaFinLoteEfectiva}
                    onChange={(evento) => cambiarHoraFinLote(evento.target.value)}
                    data-testid="hora-fin-lote"
                  />
                  <span className="text-xs font-normal text-texto-tenue">
                    Inicio {ahoraHoraInputNegocio(new Date(sesion.fechaInicio))}
                    {' → '}Estimado {horaFinLoteSugerida}
                    {' → '}Ahora {ahoraHoraInputNegocio(new Date(ahora))}. Los ítems se reparten
                    en proporción a su estimado; ajusta las horas por ítem si necesitas precisión.
                  </span>
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-texto-secundario">
                    Si el lote terminó ahora, usa la hora actual y reparte los ítems sobre el
                    tiempo transcurrido.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      tamano="sm"
                      variante="secundario"
                      onClick={usarHoraAhoraLote}
                      data-testid="usar-hora-ahora-lote"
                    >
                      Usar ahora
                    </Button>
                    <Button
                      type="button"
                      tamano="sm"
                      variante="primario"
                      onClick={() => setAjustarPorItem((valor) => !valor)}
                      data-testid="ajustar-hora-item"
                    >
                      {ajustarPorItem ? 'Ocultar horas por ítem' : 'Ajustar hora por ítem'}
                    </Button>
                  </div>
                </div>
                {motivoDeclaradoRequerido && !sesionPausadaPorJornada ? (
                  <p className="text-xs text-texto-secundario">
                    El tiempo declarado supera el estimado en más de 1 h: al finalizar se pedirá
                    el motivo del exceso.
                  </p>
                ) : null}
                {aprobacionDeclaradaRequerida ? (
                  <p className="text-xs font-semibold text-advertencia-texto">
                    El tiempo declarado supera el doble del estimado. Al cerrar se enviará una
                    solicitud de aprobación y el lote seguirá abierto hasta que un supervisor la
                    apruebe.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-texto-secundario">
                  El cierre normal usa el estimado del lote. Si terminó antes y se olvidó cerrar,
                  corrige la hora real para no cargar tiempo de más.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    tamano="sm"
                    variante="secundario"
                    onClick={corregirHoraLote}
                    data-testid="corregir-hora-lote"
                  >
                    Corregir hora real
                  </Button>
                  <Button
                    type="button"
                    tamano="sm"
                    variante="primario"
                    onClick={() => setAjustarPorItem((valor) => !valor)}
                    data-testid="ajustar-hora-item"
                  >
                    {ajustarPorItem ? 'Ocultar horas por ítem' : 'Ajustar hora por ítem'}
                  </Button>
                </div>
              </div>
            )}
          </section>
        ) : null}

        {!sesion ? (
          <p role="alert" className="rounded-md border border-advertencia/40 bg-advertencia-suave p-3 text-sm text-advertencia-texto">
            El lote no tiene una sesión activa. Actualiza el tablero.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
            Ítems del lote
          </h3>
          {modo === 'supervisor' ? <Badge variante="info">Cierre administrativo</Badge> : null}
        </div>
        <p className="text-xs text-texto-secundario">
          El lote se trabajó en una sola corrida. Indica la hora real en que terminó cada
          ítem, en orden; los minutos se calculan con esa secuencia.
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
                  {ajustarPorItem ? (
                    <label className={CLASE_ETIQUETA}>
                      Hora real de fin (taller)
                      <Input
                        type="time"
                        value={fila.horaFin}
                        onChange={(evento) => actualizar(item.partidaId, { horaFin: evento.target.value })}
                        data-testid={`cierre-fin-${item.codigoItem}`}
                      />
                    </label>
                  ) : null}
                  <div className="grid gap-1 text-xs font-medium text-texto-secundario">
                    Total acumulado
                    <span className="flex min-h-9 items-center text-sm font-semibold text-texto-primario">
                      {formatearNumero((item.hechoPiezas ?? 0) + (Number(fila.piezas) || 0), 0)} piezas
                    </span>
                  </div>
                </div>

                {item.requiereConsumo ? (
                  <div className="grid gap-3 rounded-md border border-borde bg-superficie-2/30 p-2 sm:grid-cols-2">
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

        {requiereMotivoConsumo ? (
          <label className={CLASE_ETIQUETA}>
            Motivo del consumo de material del lote
            <Input
              maxLength={200}
              value={motivoConsumo}
              onChange={(evento) => setMotivoConsumo(evento.target.value)}
              placeholder="Para qué se usó el material en este lote"
              data-testid="cierre-motivo-lote"
            />
          </label>
        ) : null}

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
                    {etiquetaFechaHoraNegocio(pausa.fechaInicio)}
                    {pausa.fechaFin ? ` a ${etiquetaFechaHoraNegocio(pausa.fechaFin)}` : ''}
                  </span>
                  {pausa.nota ? <span className="text-texto-secundario">· {pausa.nota}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid gap-3">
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
            <section
              className="grid gap-2 rounded-lg border border-borde bg-superficie-2/40 p-3"
              aria-label="Motivo del exceso de jornada"
              data-testid="motivo-exceso-inline"
            >
              <p className="text-sm font-semibold text-texto-primario">
                Motivo del exceso de jornada
              </p>
              <p className="text-xs text-texto-secundario">
                Si el lote terminó después del corte, el tiempo real se registra y queda
                justificado con este motivo. Si terminó antes, corrige su hora real.
              </p>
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
                    <option value="OLVIDE_CERRAR">El lote siguió después del corte</option>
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
            </section>
          ) : null}

          {finAntesDelCorte || finDespuesDelCorte ? (
            <p className="text-xs text-texto-secundario" data-testid="nota-fin-corte">
              {finAntesDelCorte
                ? `El último ítem termina antes del corte (${corteTexto}). Se registrará el tiempo real declarado.`
                : `El último ítem termina después del corte (${corteTexto}). El tiempo posterior se registrará como horas extra justificadas.`}
            </p>
          ) : null}
        </div>

        {motivoAbierto && !sesionPausadaPorJornada ? (
          <section
            ref={panelMotivoRef}
            aria-label="Motivo de las horas excedidas"
            className="grid gap-3 rounded-lg border border-advertencia/60 bg-advertencia-suave p-3"
            data-testid="motivo-exceso-lote"
          >
            <div>
              <p className="text-sm font-semibold text-advertencia-texto">
                El tiempo real supera el estimado del lote
              </p>
              <p className="text-xs text-texto-secundario">
                Indica por qué la sesión siguió abierta más allá del tiempo previsto. El motivo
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

        {mensaje?.codigo === 'horas_extra_sin_autorizacion' && sesionPausadaPorJornada ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variante="contorno"
              onClick={usarCorteJornada}
              data-testid="usar-corte-jornada"
            >
              Usar el corte de jornada
            </Button>
            <span className="text-xs text-texto-secundario">
              Reparte el fin de todos los ítems hasta el corte. El tiempo posterior deja de contarse.
            </span>
          </div>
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
              : modo === 'supervisor'
                ? 'Cerrar lote (supervisor)'
                : sesionPausadaPorJornada
                  ? 'Actualizar avance y finalizar'
                  : 'Finalizar lote'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
