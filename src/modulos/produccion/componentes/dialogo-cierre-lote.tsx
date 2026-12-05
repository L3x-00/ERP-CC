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
import { calcularHorasSesion, fechaHoraLocalTallerAIso } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';
import type { CorridaItem, LoteTablero } from '@/modulos/produccion/tipos/indice';
import {
  ahoraHoraInputNegocio,
  analizarFinSesionEnPlanta,
  fechaLocalEnZona,
  horaEnZona,
  resolverHoraLocalEnFechaPlanta,
  textoDesgloseJornada,
  valorDatetimeLocalPlanta,
  valorFinPrellenadoSesion,
  ZONA_HORARIA_PLANTA,
  zonaHorariaDispositivo,
  zonasEquivalentes,
} from '@/modulos/produccion/utilidades/horas-extra';
import {
  excedeUmbralCierreEstimado,
  horaFinSugerida,
  requiereAprobacionExcesoEstimado,
} from '@/modulos/produccion/utilidades/cierre-estimado';
import { etiquetaFechaHoraNegocio, tiempoAcumuladoLegible } from '@/modulos/produccion/utilidades/formato-operador';

import { CampoDecimal } from './campo-decimal';
import { CampoEntero } from './campo-entero';
import { ContadorSesionVivo } from './contador-sesion-vivo';
import { DialogoErrorCierre, type DatosErrorCierre } from './dialogo-error-cierre';

interface PropsDialogoCierreLote {
  lote: LoteTablero | null;
  onCerrar: () => void;
  /** Se invoca solo cuando el servidor confirmó el cierre. */
  onCerrado?: (mensaje: string) => void;
  /** El operador cierra su sesión; el administrador la cierra en su nombre. */
  modo?: 'operador' | 'supervisor';
  /** Zona del operador; por defecto se detecta con el dispositivo. */
  zonaOperador?: string;
}

type FilaItem = {
  piezas: string;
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
  return { piezas: '0', usado: '0', merma: '0' };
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
      return 'El tiempo del día supera la jornada. Corrige la hora real de fin del lote; el lote sigue editable.';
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
  horaFinLote: string,
  corte: string | null,
): string {
  if (opcion === 'OTRO') return detalle.trim();
  if (horaFinLote) return `Hora real de fin del lote: ${horaFinLote}`.slice(0, 270);
  if (corte) return `Pausa automática por jornada; corte ${corte}`;
  return 'Se olvidó cerrar la sesión';
}

/** Texto legible de una fecha y hora del taller, aunque todavía no sea válida. */
function textoFechaHoraPlanta(fecha: string, hora: string): string {
  try {
    const instante = new Date(fechaHoraLocalTallerAIso(`${fecha}T${hora.slice(0, 5)}`));
    if (!Number.isNaN(instante.getTime())) return etiquetaFechaHoraNegocio(instante.toISOString());
  } catch {
    // Formato incompleto: se muestra el valor tal cual.
  }
  return `${fecha} ${hora}`.trim();
}

/** Minutos netos (sin comida) que el servidor aceptará para repartir en el lote. */
function minutosNetosSesion(inicio: Date, fin: Date): number {
  if (!Number.isFinite(inicio.getTime()) || !Number.isFinite(fin.getTime()) || fin < inicio) {
    return 0;
  }
  return Math.max(0, Math.floor(calcularHorasSesion(inicio, fin).horasNetas * 60));
}

/**
 * Pesos del reparto. Se usa una sola unidad para todo el lote: si todos los
 * ítems tienen estimado, se reparte por horas; si falta alguno, se reparte por
 * piezas pendientes; si tampoco hay piezas, en partes iguales. Mezclar horas y
 * piezas en el mismo reparto daría porcentajes absurdos.
 */
function pesosRepartoLote(items: readonly CorridaItem[]): number[] {
  const estimados = items.map((item) => Number(item.horasEstimadas ?? 0));
  if (estimados.every((valor) => Number.isFinite(valor) && valor > 0)) return estimados;

  const piezas = items.map((item) => Math.max(
    Number(item.pendientePiezas ?? item.cantidad ?? 0),
    0,
  ));
  if (piezas.every((valor) => Number.isFinite(valor) && valor > 0)) return piezas;

  return items.map(() => 1);
}

/**
 * Reparte los minutos netos del lote sin usar horas de fin por ítem. Reserva
 * un minuto por ítem y reparte el resto por peso con el método del mayor
 * residuo: la suma coincide exactamente con la sesión y nadie recibe cero.
 */
export function repartirMinutosLote(
  items: readonly CorridaItem[],
  totalMinutos: number,
): Record<string, number> | null {
  const total = Math.floor(totalMinutos);
  if (!Number.isFinite(total) || items.length === 0 || total < items.length) return null;

  const pesos = pesosRepartoLote(items);
  const sumaPesos = pesos.reduce((suma, peso) => suma + peso, 0);
  const restante = total - items.length;
  const exactos = pesos.map((peso) => (sumaPesos > 0 ? restante * peso / sumaPesos : 0));
  const minutos = exactos.map((valor) => 1 + Math.floor(valor));

  let porRepartir = total - minutos.reduce((suma, valor) => suma + valor, 0);
  const orden = exactos
    .map((valor, indice) => ({ indice, residuo: valor - Math.floor(valor) }))
    .sort((primero, segundo) => (
      segundo.residuo - primero.residuo || primero.indice - segundo.indice
    ));
  for (let vuelta = 0; porRepartir > 0; vuelta += 1) {
    minutos[orden[vuelta % orden.length]!.indice] += 1;
    porRepartir -= 1;
  }

  return Object.fromEntries(items.map((item, indice) => [item.partidaId, minutos[indice]!]));
}

/**
 * Cierre del lote en un solo formulario: piezas, fecha y hora reales de fin,
 * primera pieza y consumo por ítem; pausas del lote como historial de solo
 * lectura.
 */
export function DialogoCierreLote({
  lote,
  onCerrar,
  onCerrado,
  modo = 'operador',
  zonaOperador,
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
  // Cierre por estimado: un solo campo de fin del lote. Mientras no se toque,
  // su valor se deriva del reloj y del estimado; si el operador lo edita, se
  // conserva su corrección.
  const [horaFinLoteValor, setHoraFinLoteValor] = useState('');
  const [horaFinLoteTocada, setHoraFinLoteTocada] = useState(false);
  // C32: la fecha del fin se captura aparte. Un lote que terminó antes de
  // medianoche no debe cerrarse con la fecha de hoy.
  const [fechaFinLoteValor, setFechaFinLoteValor] = useState('');
  const [fechaFinLoteTocada, setFechaFinLoteTocada] = useState(false);
  // Operador en otra zona: captura su hora local y la convertimos a Tijuana.
  const [horaLocalValor, setHoraLocalValor] = useState('');
  const [avisoHora, setAvisoHora] = useState<DatosErrorCierre | null>(null);

  // Al abrir otro lote se reinicia la captura. Patrón de React para derivar
  // estado de una prop sin un efecto que provoque renders en cascada.
  if (lote && lote.id !== loteIdVisto) {
    setLoteIdVisto(lote.id);
    const siguiente: Record<string, FilaItem> = {};
    for (const item of lote.items) siguiente[item.partidaId] = filaInicial();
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
    setHoraFinLoteValor('');
    setHoraFinLoteTocada(false);
    setFechaFinLoteValor('');
    setFechaFinLoteTocada(false);
    setHoraLocalValor('');
    setAvisoHora(null);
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

  // Hora del taller una sola vez para todo el diálogo. El corte y el campo
  // único se comparan en el mismo instante que calcula el servidor.
  const corteTexto = finJornada ? etiquetaFechaHoraNegocio(finJornada.toISOString()) : null;
  const inicioSesion = sesion ? new Date(sesion.fechaInicio) : null;
  const techoTranscurrido = sesionPausadaPorJornada && finJornada
    && !Number.isNaN(finJornada.getTime())
    ? finJornada
    : new Date(ahora - 120_000);
  const minutosTranscurridos = inicioSesion && !Number.isNaN(inicioSesion.getTime())
    ? minutosNetosSesion(inicioSesion, techoTranscurrido)
    : 0;
  const valorFinSugerido = sesion
    ? valorFinPrellenadoSesion(sesion.fechaInicio, new Date(ahora), limiteHoras, finJornada)
    : '';
  const fechaFinSugerida = valorFinSugerido.slice(0, 10);
  const horaFinSugeridaValor = valorFinSugerido.slice(11, 16);
  const horaFinEstimada = sesion
    ? ahoraHoraInputNegocio(horaFinSugerida(sesion.fechaInicio, limiteHoras))
    : '';
  const horaActualTaller = ahoraHoraInputNegocio(new Date(ahora));
  const zonaDelOperador = zonaOperador ?? zonaHorariaDispositivo();
  const esZonaRemota = !zonasEquivalentes(zonaDelOperador, ZONA_HORARIA_PLANTA);
  const horaLocalActual = horaEnZona(new Date(ahora), zonaDelOperador);
  const fechaFinLoteEfectiva = fechaFinLoteTocada ? fechaFinLoteValor : fechaFinSugerida;
  const horaFinLoteEfectiva = horaFinLoteTocada ? horaFinLoteValor : horaFinSugeridaValor;
  const fechaInicioPlanta = sesion ? fechaLocalEnZona(new Date(sesion.fechaInicio), ZONA_HORARIA_PLANTA) : '';
  const fechaHoyPlanta = fechaLocalEnZona(new Date(ahora), ZONA_HORARIA_PLANTA);
  const conversionHoraLocal = esZonaRemota && sesion && horaLocalValor && fechaFinLoteEfectiva
    ? resolverHoraLocalEnFechaPlanta(
      horaLocalValor,
      fechaFinLoteEfectiva,
      sesion.fechaInicio,
      zonaDelOperador,
      new Date(ahora),
    )
    : null;
  // Si el operador escribió una hora local que no cae en la sesión, no debe
  // cerrar con la hora de la planta que quedó prellenada: primero corrige.
  const horaLocalInvalida = esZonaRemota
    && horaLocalValor.trim() !== ''
    && conversionHoraLocal === null;
  const horasLoteCerradas = lote.horasLoteDia ?? 0;
  const horasSesionDesglose = Math.round((
    sesion?.estadoSesion === 'activa'
      ? horasLoteCerradas + minutosTranscurridos / 60
      : Math.max(horasLoteCerradas, sesion?.horasNetas ?? 0)
  ) * 100) / 100;
  const desgloseJornada = sesion && lote.jornadaHoras != null && lote.jornadaHoras > 0
    ? {
      jornadaHoras: lote.jornadaHoras,
      horasPrevias: lote.horasPreviasDia ?? 0,
      horasSesion: horasSesionDesglose,
    }
    : null;
  const analisisFinLote = sesion && fechaFinLoteEfectiva && horaFinLoteEfectiva
    ? analizarFinSesionEnPlanta(
      fechaFinLoteEfectiva,
      horaFinLoteEfectiva,
      sesion.fechaInicio,
      new Date(ahora),
    )
    : null;
  const horaFinLoteResuelta = analisisFinLote && analisisFinLote.ok
    ? { valor: analisisFinLote.valor, instante: analisisFinLote.instante }
    : null;
  const minutosDeclarados = inicioSesion && horaFinLoteResuelta
    ? minutosNetosSesion(inicioSesion, horaFinLoteResuelta.instante)
    : 0;
  const motivoDeclaradoRequerido = excedeUmbralCierreEstimado(
    limiteHoras,
    minutosDeclarados / 60,
  );
  const aprobacionDeclaradaRequerida = requiereAprobacionExcesoEstimado(
    limiteHoras,
    minutosDeclarados / 60,
  );
  const repartoMinutos = inicioSesion && horaFinLoteResuelta
    ? repartirMinutosLote(items, minutosDeclarados)
    : null;
  const finAntesDelCorte = Boolean(
    sesionPausadaPorJornada && finJornada && horaFinLoteResuelta
    && horaFinLoteResuelta.instante.getTime() < finJornada.getTime() - 60_000,
  );
  const finDespuesDelCorte = Boolean(
    sesionPausadaPorJornada && finJornada && horaFinLoteResuelta
    && horaFinLoteResuelta.instante.getTime() > finJornada.getTime() + 60_000,
  );

  function actualizar(partidaId: string, cambio: Partial<FilaItem>): void {
    setFilas((actual) => ({
      ...actual,
      [partidaId]: { ...(actual[partidaId] ?? filaInicial()), ...cambio },
    }));
  }

  /** Corrige la hora real del lote; el reparto por ítem se deriva de ella. */
  function cambiarHoraFinLote(valor: string): void {
    setHoraFinLoteValor(valor);
    setHoraFinLoteTocada(true);
    setMensaje(null);
  }

  /** C32: corrige el día del fin sin mover la hora ya capturada. */
  function cambiarFechaFinLote(valor: string): void {
    setFechaFinLoteValor(valor);
    setFechaFinLoteTocada(true);
    setMensaje(null);
  }

  /**
   * El operador escribe su hora local y la guardamos convertida a Tijuana.
   * Si la conversión no cae dentro de la sesión, no pisa la hora de la planta:
   * el aviso de zona explica qué corregir.
   */
  function cambiarHoraLocal(valor: string): void {
    setHoraLocalValor(valor);
    setMensaje(null);
    if (!sesion || !valor) return;
    const conversion = resolverHoraLocalEnFechaPlanta(
      valor,
      fechaFinLoteEfectiva,
      sesion.fechaInicio,
      zonaDelOperador,
      new Date(),
    );
    if (!conversion) return;
    setFechaFinLoteValor(conversion.valorPlanta.slice(0, 10));
    setFechaFinLoteTocada(true);
    setHoraFinLoteValor(conversion.horaPlanta);
    setHoraFinLoteTocada(true);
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

  async function finalizar(
    motivoExceso?: MotivoExceso,
    finOverride?: { fecha: string; hora: string },
  ): Promise<void> {
    if (!sesion || !principal) return;
    setMensaje(null);

    if (horaLocalInvalida) {
      setMensaje({
        tipo: 'error',
        texto: 'La hora local que capturaste no queda dentro de la sesión. Corrige «Tu hora local de fin» o escribe la hora de la planta.',
      });
      return;
    }

    // El reloj se lee en el clic: el último render puede tener hasta 30 s de
    // antigüedad. Si el operador no tocó los campos, el prellenado se recalcula
    // aquí para que el cierre use la hora actual y no una lectura vieja.
    const ahoraCierre = new Date();
    const valorSugeridoCierre = valorFinPrellenadoSesion(
      sesion.fechaInicio,
      ahoraCierre,
      limiteHoras,
      finJornada,
    );
    const fechaFinLoteCierre = finOverride?.fecha
      ?? (fechaFinLoteTocada ? fechaFinLoteValor : valorSugeridoCierre.slice(0, 10));
    const horaFinLoteCierre = finOverride?.hora
      ?? (horaFinLoteTocada ? horaFinLoteValor : valorSugeridoCierre.slice(11, 16));
    if (!fechaFinLoteCierre || horaFinLoteCierre.trim() === '') {
      setMensaje({
        tipo: 'error',
        texto: 'Indica la hora real de fin del lote y su fecha.',
      });
      return;
    }
    const analisisCierre = analizarFinSesionEnPlanta(
      fechaFinLoteCierre,
      horaFinLoteCierre,
      sesion.fechaInicio,
      ahoraCierre,
    );
    if (!analisisCierre.ok) {
      // Si la hora no es válida en Tijuana pero sí en la zona del operador,
      // ofrecemos la conversión en el minimodal en lugar de un error seco.
      const conversion = esZonaRemota && analisisCierre.motivo !== 'anterior_inicio'
        ? resolverHoraLocalEnFechaPlanta(
          horaFinLoteCierre,
          fechaFinLoteCierre,
          sesion.fechaInicio,
          zonaDelOperador,
          ahoraCierre,
        )
        : null;
      if (conversion && conversion.horaPlanta !== horaFinLoteCierre) {
        const fechaConversion = conversion.valorPlanta.slice(0, 10);
        setAvisoHora({
          titulo: 'La hora no coincide con la planta',
          mensaje: `Detectamos que estás en ${zonaDelOperador}. Tu hora ingresada (${horaFinLoteCierre}) equivale a ${conversion.horaPlanta} en la planta (Tijuana) del ${fechaConversion}.`,
          etiquetaCerrar: 'Corregir manualmente',
          acciones: [
            {
              etiqueta: `Usar ${conversion.horaPlanta}`,
              alElegir: () => {
                setFechaFinLoteValor(fechaConversion);
                setFechaFinLoteTocada(true);
                setHoraFinLoteValor(conversion.horaPlanta);
                setHoraFinLoteTocada(true);
                setHoraLocalValor(horaFinLoteCierre);
                void finalizar(undefined, {
                  fecha: fechaConversion,
                  hora: conversion.horaPlanta,
                });
              },
            },
            {
              etiqueta: 'Usar la hora actual del taller',
              alElegir: () => {
                const valor = valorDatetimeLocalPlanta(new Date());
                setFechaFinLoteValor(valor.slice(0, 10));
                setFechaFinLoteTocada(true);
                setHoraFinLoteValor(valor.slice(11, 16));
                setHoraFinLoteTocada(true);
                void finalizar(undefined, {
                  fecha: valor.slice(0, 10),
                  hora: valor.slice(11, 16),
                });
              },
            },
          ],
        });
        return;
      }
      const inicioTexto = etiquetaFechaHoraNegocio(sesion.fechaInicio);
      const finTexto = textoFechaHoraPlanta(fechaFinLoteCierre, horaFinLoteCierre);
      if (analisisCierre.motivo === 'anterior_inicio') {
        setAvisoHora({
          titulo: 'La fecha de fin es anterior al inicio',
          mensaje: `El fin declarado (${finTexto}) es anterior al inicio de la sesión (${inicioTexto}). No se puede cerrar una sesión antes de que empiece: corrige la fecha y la hora o pide a supervisión que revise el inicio registrado.`,
          etiquetaCerrar: 'Corregir fecha y hora',
          acciones: [
            ...(sesionPausadaPorJornada && finJornada
              ? [{
                etiqueta: `Usar el corte (${etiquetaFechaHoraNegocio(finJornada.toISOString())})`,
                alElegir: () => {
                  const valor = valorDatetimeLocalPlanta(finJornada);
                  setFechaFinLoteValor(valor.slice(0, 10));
                  setFechaFinLoteTocada(true);
                  setHoraFinLoteValor(valor.slice(11, 16));
                  setHoraFinLoteTocada(true);
                  void finalizar(undefined, {
                    fecha: valor.slice(0, 10),
                    hora: valor.slice(11, 16),
                  });
                },
              }]
              : []),
            {
              etiqueta: 'Usar la hora actual del taller',
              alElegir: () => {
                const valor = valorDatetimeLocalPlanta(new Date());
                setFechaFinLoteValor(valor.slice(0, 10));
                setFechaFinLoteTocada(true);
                setHoraFinLoteValor(valor.slice(11, 16));
                setHoraFinLoteTocada(true);
                void finalizar(undefined, {
                  fecha: valor.slice(0, 10),
                  hora: valor.slice(11, 16),
                });
              },
            },
          ],
        });
        return;
      }
      if (analisisCierre.motivo === 'futuro') {
        setAvisoHora({
          titulo: 'La fecha de fin está en el futuro',
          mensaje: `El fin declarado (${finTexto}) todavía no ocurre; la hora del taller es ${etiquetaFechaHoraNegocio(ahoraCierre.toISOString())}. Corrige la fecha y la hora.`,
          etiquetaCerrar: 'Corregir fecha y hora',
          acciones: [{
            etiqueta: 'Usar la hora actual del taller',
            alElegir: () => {
              const valor = valorDatetimeLocalPlanta(new Date());
              setFechaFinLoteValor(valor.slice(0, 10));
              setFechaFinLoteTocada(true);
              setHoraFinLoteValor(valor.slice(11, 16));
              setHoraFinLoteTocada(true);
              void finalizar(undefined, {
                fecha: valor.slice(0, 10),
                hora: valor.slice(11, 16),
              });
            },
          }],
        });
        return;
      }
      setMensaje({
        tipo: 'error',
        texto: 'La fecha y la hora reales de fin del lote deben estar entre el inicio de la sesión y la hora actual del taller.',
      });
      return;
    }
    const horaFinLoteResueltaCierre = analisisCierre;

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

    // Piezas y consumo por ítem: se validan antes de calcular los minutos.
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

    // Un solo fin de lote: el tiempo neto se reparte entre los ítems.
    const inicioSesionCierre = new Date(sesion.fechaInicio);
    const totalMinutos = minutosNetosSesion(
      inicioSesionCierre,
      horaFinLoteResueltaCierre.instante,
    );
    if (totalMinutos <= 0) {
      setMensaje({
        tipo: 'error',
        texto: 'La hora real de fin del lote no deja minutos de trabajo. Revisa la hora capturada.',
      });
      return;
    }
    const minutosPorItem = repartirMinutosLote(items, totalMinutos);
    if (!minutosPorItem) {
      setMensaje({
        tipo: 'error',
        texto: 'El tiempo declarado no alcanza para asignar al menos un minuto a cada ítem. Revisa la hora de fin.',
      });
      return;
    }
    const itemsIntegrados = items.map((item) => {
      const piezas = Number(filas[item.partidaId]?.piezas ?? '0');
      const consumo = consumoPorItem.get(item.partidaId);
      return {
        partidaId: item.partidaId,
        piezas,
        minutos: minutosPorItem[item.partidaId]!,
        ...(consumo ? { consumo } : {}),
      };
    });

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
            `${fechaFinLoteCierre} ${horaFinLoteCierre}`,
            corteTexto,
          ),
        }
        : undefined);
    setErrorMotivo(null);

    setProcesando(true);
    try {
      const payload = {
        sesionId: sesion.sesionId,
        piezasProducidas: Number(filas[principal.partidaId]?.piezas ?? '0'),
        estadoDestino: 'finalizada' as const,
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        horaFin: horaFinLoteResueltaCierre.valor,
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
        horaFinLoteEfectiva,
        sesion?.fechaFin ? etiquetaFechaHoraNegocio(sesion.fechaFin) : null,
      ),
    });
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
            {sesion && sesionPausadaPorJornada ? (
              <span>
                Transcurrido: <strong>{tiempoAcumuladoLegible(minutosTranscurridos / 60)}</strong>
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
          {desgloseJornada ? (
            <p className="text-sm font-medium text-texto-primario" data-testid="desglose-jornada-cierre">
              {textoDesgloseJornada(desgloseJornada)}
            </p>
          ) : null}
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
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={CLASE_ETIQUETA}>
                Fecha real de fin (Tijuana)
                <Input
                  id="fecha-fin-lote"
                  type="date"
                  value={fechaFinLoteEfectiva}
                  min={fechaInicioPlanta || undefined}
                  max={fechaHoyPlanta || undefined}
                  onChange={(evento) => cambiarFechaFinLote(evento.target.value)}
                  data-testid="fecha-fin-lote"
                />
              </label>
              <label className={CLASE_ETIQUETA}>
                Hora real de fin del lote
                <Input
                  id="hora-fin-lote"
                  type="time"
                  value={horaFinLoteEfectiva}
                  onChange={(evento) => cambiarHoraFinLote(evento.target.value)}
                  data-testid="hora-fin-lote"
                />
              </label>
            </div>
            <span className="text-xs font-normal text-texto-tenue">
              {horaFinLoteResuelta
                ? `Fin declarado: ${etiquetaFechaHoraNegocio(horaFinLoteResuelta.instante.toISOString())}. `
                : ''}
              Inicio {etiquetaFechaHoraNegocio(sesion.fechaInicio)}
              {' → '}Estimado {horaFinEstimada}
              {' → '}Ahora {horaActualTaller}. Corrige la fecha y la hora si la sesión terminó
              en un día anterior o después del corte de jornada.
            </span>
            {esZonaRemota ? (
              <div
                className="grid gap-2 rounded-md border border-borde bg-superficie-2/60 p-2"
                data-testid="hora-zona-remota"
              >
                <p className="text-xs text-texto-secundario">
                  Tu hora local es <strong>{horaLocalActual}</strong> ({zonaDelOperador}).
                  Ingresa la hora de fin en horario de Tijuana o captura tu hora local y la
                  convertimos.
                </p>
                <label className={CLASE_ETIQUETA}>
                  Tu hora local de fin
                  <Input
                    type="time"
                    value={horaLocalValor}
                    onChange={(evento) => cambiarHoraLocal(evento.target.value)}
                    data-testid="hora-fin-lote-local"
                  />
                  <span className="text-xs font-normal text-texto-tenue">
                    {horaLocalValor && conversionHoraLocal
                      ? `En Tijuana serían las ${conversionHoraLocal.horaPlanta} del ${conversionHoraLocal.valorPlanta.slice(0, 10)}.`
                      : horaLocalValor
                        ? 'Esa hora no queda dentro de la sesión ni de la fecha elegida. Revisa la hora local.'
                        : 'Se convierte a la hora y fecha de la planta al capturarla.'}
                  </span>
                </label>
              </div>
            ) : null}
            {motivoDeclaradoRequerido && !sesionPausadaPorJornada ? (
              <p className="text-xs text-texto-secundario">
                El tiempo declarado supera el estimado en más de 1 h: al finalizar se pedirá
                el motivo del exceso.
              </p>
            ) : null}
            {aprobacionDeclaradaRequerida ? (
              <p className="text-xs font-semibold text-advertencia-texto">
                El tiempo declarado supera el doble del estimado. Revisa que la fecha y la hora
                de fin sean las reales. Al cerrar se enviará una solicitud de aprobación y el
                lote seguirá abierto hasta que un supervisor la apruebe.
              </p>
            ) : null}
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
          El lote se trabajó en una sola corrida. El tiempo del lote se reparte en proporción
          a las horas estimadas; si falta el estimado, por piezas pendientes.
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
                    <CampoEntero
                      valor={fila.piezas}
                      max={item.pendientePiezas ?? undefined}
                      onValorCambiar={(valor) => actualizar(item.partidaId, { piezas: valor })}
                      data-testid={`cierre-piezas-${item.codigoItem}`}
                    />
                  </label>
                  <div className="grid gap-1 text-xs font-medium text-texto-secundario">
                    Tiempo asignado
                    <span
                      className="flex min-h-9 items-center text-sm font-semibold text-texto-primario"
                      data-testid={`cierre-tiempo-${item.codigoItem}`}
                    >
                      {repartoMinutos?.[item.partidaId] != null
                        ? tiempoAcumuladoLegible(repartoMinutos[item.partidaId]! / 60)
                        : '—'}
                    </span>
                  </div>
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
                      <CampoDecimal
                        valor={fila.usado}
                        onValorCambiar={(valor) => actualizar(item.partidaId, { usado: valor })}
                        data-testid={`cierre-usado-${item.codigoItem}`}
                      />
                    </label>
                    <label className={CLASE_ETIQUETA}>
                      Merma
                      <CampoDecimal
                        valor={fila.merma}
                        onValorCambiar={(valor) => actualizar(item.partidaId, { merma: valor })}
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

        {(lote.pausas ?? []).length > 0 ? (
          <section className="grid gap-2 rounded-lg border border-borde p-3" aria-label="Pausas del lote">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-secundario">
              Pausas del lote
            </h3>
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
          </section>
        ) : null}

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
                ? `El lote termina antes del corte (${corteTexto}). Se registrará el tiempo real declarado.`
                : `El lote termina después del corte (${corteTexto}). El tiempo posterior se registrará como horas extra justificadas.`}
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

        <DialogoErrorCierre
          error={avisoHora}
          descripcion="Tu hora no coincide con el reloj de la planta. Elige cómo continuar."
          testId="error-hora-zona"
          onCerrar={() => setAvisoHora(null)}
        />
      </DialogContent>
    </Dialog>
  );
}
