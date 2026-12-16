'use client';

import { nombreVisibleProceso } from '../utilidades/procesos';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Badge } from '@/compartido/componentes/ui/badge';
import { Button } from '@/compartido/componentes/ui/button';
import { Input, Select, Textarea } from '@/compartido/componentes/ui/input';
import { CLASE_CAMPO_FALTANTE } from '@/modulos/rfq/utilidades/faltantes';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/compartido/componentes/ui/dialog';
import { BarraProgreso } from '@/compartido/componentes/diseno/barra-progreso';
import { cn } from '@/compartido/utilidades/cn';
import { etiquetaEstado } from '@/compartido/utilidades/estados';
import { detalleMaterial, etiquetaMaterial } from '@/compartido/utilidades/material-etiqueta';
import { formatearFecha, formatearHora, formatearNumero } from '@/compartido/utilidades/formatear';
import type { MotivoPausaCatalogo } from '@/modulos/produccion/servicios/consultas-b6-servicio';
import type { CierreSesionRegistrado } from '@/modulos/produccion/servicios/sesiones-servicio';
import type { ProcesoEspacioOperador, EstadoSesionTrabajo } from '@/modulos/produccion/tipos/indice';
import { ETIQUETAS_COLUMNA, etiquetaMotivoPausa, mensajeProcesoNoInicia, referenciaEsLote, siguientePasoRuteo } from '@/modulos/produccion/tipos/indice';
import {
  AYUDA_HORAS_EXTRA,
  HORAS_JORNADA_PREDETERMINADA,
  ahoraHoraInputNegocio,
  ameritaCorreccionHoraReal,
  analizarFinSesionEnPlanta,
  esCorreccionHoraReal,
  excedeUmbralCierreEstimado,
  ayudaLimitePiezas,
  etiquetaEstadoOrden,
  etiquetaEstadoPlaneacion,
  fechaLocalEnZona,
  horaFinSugerida,
  horasNetasEntre,
  horasTranscurridasSesion,
  maximoPiezasProceso,
  requiereAprobacionExcesoEstimado,
  resolverHoraFinSesion,
  textoDesgloseJornada,
  validarCantidadPiezas,
  valorDatetimeLocalPlanta,
  ZONA_HORARIA_PLANTA,
} from '@/modulos/produccion/utilidades/indice';
import {
  fechaInicioSugerida,
  turnoInicioSugerido,
} from '@/modulos/produccion/utilidades/mi-panel-operador';
import { etiquetaPiezasProceso, verboProceso } from '@/modulos/produccion/utilidades/procesos';
import type { SugerenciaCorrida } from '@/modulos/produccion/utilidades/agrupacion-corridas';
import {
  mensajeMotivoConsumoPiezas,
  piezasUsadasEfectivas,
  validarConsumoPiezasCierre,
} from '@/modulos/produccion/utilidades/consumo-piezas';
import { DialogoErrorCierre, type DatosErrorCierre } from '@/modulos/produccion/componentes/dialogo-error-cierre';
import { DialogoMotivoExceso } from '@/modulos/produccion/componentes/dialogo-motivo-exceso';
import { ContadorSesionVivo } from '@/modulos/produccion/componentes/contador-sesion-vivo';
import { registrarInspeccionAccion } from '@/modulos/produccion/acciones/registrar-inspeccion';
import { registrarRetrabajoAccion } from '@/modulos/produccion/acciones/registrar-retrabajo';
import { registrarConsumoPiezasAccion } from '@/modulos/produccion/acciones/registrar-consumo-piezas';
import {
  obtenerMaterialClienteOrdenAccion,
  registrarConsumoMaterialClienteAccion,
} from '@/modulos/produccion/acciones/material-cliente';
import {
  obtenerItemsCorridaAccion,
} from '@/modulos/produccion/acciones/corrida-integrada';
import type {
  CausaRetrabajo,
  ItemCorrida,
  ItemIntegrado,
  MaterialClientePartida,
} from '@/modulos/produccion/tipos/indice';
import { solicitarHorasExtraAccion } from '@/modulos/produccion/acciones/solicitar-horas-extra';
import { justificarHorasExtraAccion } from '@/modulos/produccion/acciones/justificar-horas-extra';
import { pausarSesionJornadaAccion } from '@/modulos/produccion/acciones/pausar-sesion-jornada';
import { CampoEntero } from '@/modulos/produccion/componentes/campo-entero';
import { CampoDecimal } from '@/modulos/produccion/componentes/campo-decimal';
import { obtenerUrlArchivoPisoAccion } from '@/modulos/ordenes/acciones/obtener-url-archivo-piso';
import {
  turnosDelDia,
  ventanaTurno,
} from '@/modulos/planeacion/utilidades/horario-laboral';
import {
  avisoHorasComida,
  duracionLegible,
  etiquetaDiaLargo,
  etiquetaFechaHoraNegocio,
  horasBloquePausa,
  horasInicialesAvance,
  horasLegibles,
  interpretarTiempoAvance,
  mascaraTiempoAvance,
  normalizarTiempoAvance,
  tamanoLegible,
  textoTiempoAvance,
  textoCompromiso,
  tiempoAcumuladoLegible,
  turnoLegible,
} from '@/modulos/produccion/utilidades/formato-operador';
import { mensajeAvisoSupervision } from '@/modulos/produccion/utilidades/mensajes-reclamo-recurso';
import { describirErrorProduccion } from '@/modulos/produccion/utilidades/mensajes-error-produccion';
import {
  resumirConsumosMateriales,
  type ConsumoMaterialVisible,
} from '@/modulos/produccion/utilidades/consumo-material-operador';
import type { MaterialPiso } from '@/modulos/ordenes/componentes/control-piso-panel';

export type ResultadoOperacion =
  | { exito: true; datos?: CierreSesionRegistrado; estadoSesion?: EstadoSesionTrabajo }
  | { exito: false; error: string; codigo?: string };

/**
 * El tiempo real del bloque se captura en un solo campo `h:mm`. Se trunca a
 * minutos completos para no ofrecer un valor mayor a la duración del bloque.
 */

interface ResumenCierreSesion {
  material: MaterialPiso;
  cantidadUsada: number;
  cantidadMerma: number;
  notas: string | null;
  resultado: CierreSesionRegistrado;
}

export interface AccionesDetalleProceso {
  reclamar: (proceso: ProcesoEspacioOperador, fecha: string, turno: string) => Promise<ResultadoOperacion>;
  mover: (proceso: ProcesoEspacioOperador, fecha: string, turno: string) => Promise<ResultadoOperacion>;
  liberar: (proceso: ProcesoEspacioOperador) => Promise<ResultadoOperacion>;
  iniciar: (proceso: ProcesoEspacioOperador, fecha: string, turno: string) => void;
  reanudar: (proceso: ProcesoEspacioOperador) => Promise<ResultadoOperacion>;
  /** C15: cierra una pausa que no se retomará, sin producir piezas. */
  cerrarPausa: (proceso: ProcesoEspacioOperador) => Promise<ResultadoOperacion>;
  /** C20: corrige piezas y hora real de una pausa automática por jornada. */
  actualizarAvance: (proceso: ProcesoEspacioOperador, datos: {
    sesionId: string;
    piezasProducidas: number;
    horasReales: number;
    notas?: string;
    materialId?: string | null;
    cantidadUsada?: number;
    cantidadScrap?: number;
    motivoConsumo?: string | null;
  }) => Promise<ResultadoOperacion>;
  cerrar: (proceso: ProcesoEspacioOperador, datos: {
    sesionId: string;
    piezasProducidas: number;
    estadoDestino: 'pausada' | 'finalizada';
    motivoPausa?: string;
    notas?: string;
    /** C27: hora real de conclusión cuando el operador olvidó cerrar. */
    horaFin?: string;
    /** Sin captura manual, el servidor sella su propia hora de cierre. */
    usarHoraServidor?: boolean;
    /** Motivo del exceso sobre el estimado, capturado en el modal o el cierre. */
    motivoExceso?: 'OLVIDE_CERRAR' | 'OTRO';
    detalleExceso?: string;
    consumo?: {
      materialId: string;
      cantidadUsada: number;
      cantidadScrap: number;
      motivo: string;
    };
    itemsIntegrados?: ItemIntegrado[];
  }) => Promise<ResultadoOperacion>;
}

export interface PropsDetalleProceso {
  proceso: ProcesoEspacioOperador | null;
  hoy: string;
  soloLectura: boolean;
  procesando: boolean;
  motivosPausa: MotivoPausaCatalogo[];
  acciones: AccionesDetalleProceso;
  materiales: MaterialPiso[];
  consumos: ConsumoMaterialVisible[];
  /** Sugerencia de este ítem para agruparlo en un lote con otros. */
  sugerenciaLote?: SugerenciaCorrida | null;
  /** Obs. 2026-12-01: motivo visible cuando la regla de lote impide agrupar. */
  motivoSinLote?: string | null;
  /** Proceso real del siguiente paso del ruteo, para avisar si no puede iniciarse. */
  procesoSiguiente?: ProcesoEspacioOperador | null;
  /** Abre la ficha del siguiente paso para que el operador vea su estado. */
  onAbrirSiguiente?: () => void;
  onCrearLote?: (sugerencia: SugerenciaCorrida) => void | Promise<void>;
  creandoLote?: boolean;
  /** El ítem pertenece a un lote: se opera desde la ficha del lote, una sola vez. */
  onIniciarCorridaLote?: () => void;
  /** Equipo/área ocupada: reemplaza la acción de inicio en la ficha. */
  mensajeEquipoOcupado?: string | null;
  /** Revalida la ocupación cuando el operador cambia día o turno. */
  onValidarOcupacion?: (fecha: string, turno: string) => Promise<string | null>;
  /** Inicia la siguiente operación pendiente del mismo ítem (por id de meta). */
  onIniciarSiguiente?: (metaProcesoId: string, fecha: string, turno: string) => void;
  onCerrar: () => void;
  /** C15: refresca el tablero cuando la pausa automática cierra la jornada. */
  onPausaAutomatica?: () => void;

  presentacion?: 'dialogo' | 'integrado';
}

const CLASE_ETIQUETA = 'grid gap-1 text-sm font-medium text-texto-secundario';

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-texto-tenue">{etiqueta}</dt>
      <dd className="break-words text-sm font-medium text-texto-primario">{valor}</dd>
    </div>
  );
}

/**
 * C21: pausa corregible más reciente. Nunca debe caer en una sesión activa:
 * al reanudar, la pausa anterior queda como historial y la sesión activa es la
 * más reciente; corregir el avance sobre ella falla con `sesion_no_pausada`.
 */
function pausaCorregible(
  proceso: ProcesoEspacioOperador | null,
): ProcesoEspacioOperador['sesiones'][number] | null {
  if (!proceso) return null;
  return [...proceso.sesiones]
    .filter((sesion) => sesion.estadoSesion === 'pausada'
      && !sesion.sesionInvalida
      && !sesion.recursoLiberado)
    .sort((primera, segunda) => segunda.fechaInicio.localeCompare(primera.fechaInicio)
      || segunda.id.localeCompare(primera.id))[0] ?? null;
}

/** C10: ficha completa de la operación con las acciones que permite su estado. */
function nombreMotivoPausa(
  codigo: string | null | undefined,
  motivos: readonly { codigo: string; nombre: string }[],
): string | null {
  if (!codigo) return null;
  return motivos.find((motivo) => motivo.codigo === codigo)?.nombre
    ?? etiquetaMotivoPausa(codigo)
    ?? codigo;
}

export function DetalleProcesoOperador({
  proceso,
  hoy,
  soloLectura,
  procesando,
  motivosPausa,
  acciones,
  materiales,
  consumos,
  sugerenciaLote = null,
  motivoSinLote = null,
  procesoSiguiente = null,
  onAbrirSiguiente,
  onCrearLote,
  creandoLote = false,
  onIniciarCorridaLote,
  mensajeEquipoOcupado = null,
  onValidarOcupacion,
  onIniciarSiguiente,
  onCerrar,
  onPausaAutomatica,
  presentacion = 'dialogo',
}: PropsDetalleProceso) {
  // Un proceso reclamado por otro operador se consulta, pero no se opera: solo
  // quien lo reclamó puede actualizar avance, iniciar, reanudar o cerrar. El
  // aviso nombra al reclamante para que el operador sepa a quién pedirlo.
  const procesoAjeno = proceso !== null && proceso.reclamo !== null && !proceso.reclamadoPorMi;
  const soloDetalle = soloLectura || procesoAjeno;
  // Obs. 2026-11-30: el día y turno los programó Administración; se
  // autocompletan con la reserva/programación más reciente, nunca con una
  // fecha vencida. Reprogramar sigue usando su campo aparte y vacío.
  const [fecha, setFecha] = useState(() => (
    proceso ? fechaInicioSugerida(proceso, hoy) : hoy
  ));
  const [fechaMovimiento, setFechaMovimiento] = useState('');
  const [turno, setTurno] = useState<string>(() => (
    proceso ? turnoInicioSugerido(proceso) : 'matutino'
  ));
  const [avisoLocal, setAvisoLocal] = useState<{
    mensaje: string | null;
    propEnValidacion: string | null;
  } | null>(null);
  const [fechaValidada, setFechaValidada] = useState('');
  const [turnoValidada, setTurnoValidada] = useState('');
  const idValidacionRef = useRef(0);
  // El aviso del servidor siempre es de hoy/matutino. Si el operador validó en
  // ese mismo contexto, un cambio del servidor reemplaza al aviso local; si
  // eligió otra fecha/turno, su validación sigue mandando.
  const mismoContextoServidor = fechaValidada === hoy && turnoValidada === 'matutino';
  const avisoLocalVigente = avisoLocal !== null
    && (!mismoContextoServidor || avisoLocal.propEnValidacion === mensajeEquipoOcupado)
    ? avisoLocal.mensaje
    : null;
  const mensajeOcupadoEfectivo = avisoLocalVigente ?? mensajeEquipoOcupado;
  // Solo en trabajo independiente: si la operación terminó, el paso siguiente
  // del ruteo es el que debe arrancarse, no repetir la operación concluida.
  const siguientePendiente = proceso ? siguientePasoRuteo(proceso) : null;
  // Obs. 2026-12-01: el paso siguiente puede estar reservado por otro operador o
  // con una sesión en marcha; el aviso reemplaza al botón y ofrece salidas.
  const avisoSiguiente = procesoSiguiente ? mensajeProcesoNoInicia(procesoSiguiente) : null;
  function revalidarOcupacion(fechaValor: string, turnoValor: string): void {
    if (!onValidarOcupacion || proceso === null || fechaValor === '') return;
    const id = ++idValidacionRef.current;
    setFechaValidada(fechaValor);
    setTurnoValidada(turnoValor);
    void onValidarOcupacion(fechaValor, turnoValor).then((mensaje) => {
      // Descartar respuestas que llegaron fuera de orden tras un cambio rápido
      // de fecha/turno.
      if (id === idValidacionRef.current) {
        setAvisoLocal({ mensaje, propEnValidacion: mensajeEquipoOcupado });
      }
    });
  }
  const [piezas, setPiezas] = useState('0');
  // El material de la orden viene preseleccionado: el operador no debe elegirlo
  // entre todo el catálogo. Solo cambia si la partida no declara material.
  const [materialId, setMaterialId] = useState(() => {
    const delProceso = proceso?.material;
    if (delProceso && materiales.some((material) => material.id === delProceso.id)) {
      return delProceso.id;
    }
    return materiales.length === 1 ? materiales[0].id : '';
  });
  const [cierreAbierto, setCierreAbierto] = useState(false);
  // Cierre por estimado: el inicio es un dato del taller y no se edita. El campo
  // de hora real solo aparece cuando el tiempo neto supera el estimado en más de
  // 1 h; el enlace «¿Olvidaste cerrar antes?» aparece a partir de la mitad del
  // estimado y solo si el operador editó la hora se envía una corrección.
  const [horaFinVisible, setHoraFinVisible] = useState(false);
  const [horaFinValor, setHoraFinValor] = useState('');
  const [horaFinTocada, setHoraFinTocada] = useState(false);
  // La fecha del fin se infiere de la hora: el día de inicio o el siguiente.
  // El operador solo teclea la hora; el sistema resuelve el cruce de medianoche.
  // Para sesiones iniciadas antes de ayer la hora sola sería ambigua, así que
  // ahí sí se muestra un campo de fecha.
  const [fechaFinValor, setFechaFinValor] = useState('');
  // `horaFinEditada` distingue «abrió el campo» de «cambió la hora». Abrir y
  // dejar la hora actual es un cierre normal, no un olvido de cierre.
  const [horaFinEditada, setHoraFinEditada] = useState(false);
  const [opcionDemora, setOpcionDemora] = useState<'OLVIDE_CERRAR' | 'OTRO'>('OLVIDE_CERRAR');
  const [detalleDemora, setDetalleDemora] = useState('');
  const [motivoModalAbierto, setMotivoModalAbierto] = useState(false);
  const [motivoExcesoConfirmado, setMotivoExcesoConfirmado] = useState(false);
  const enviandoRef = useRef(false);
  const [errorCierreEstimado, setErrorCierreEstimado] = useState<string | null>(null);
  const materialElegido = materiales.find((material) => material.id === materialId) ?? null;
  const [cantidadUsada, setCantidadUsada] = useState('0');
  const [cantidadMerma, setCantidadMerma] = useState('0');
  // B7: el consumo real exige motivo y el setup se identifica sin duplicar costo.
  const [motivoConsumo, setMotivoConsumo] = useState('');
  const [estadoDestino, setEstadoDestino] = useState<'pausada' | 'finalizada'>('finalizada');
  const [motivoPausa, setMotivoPausa] = useState('');
  const [notas, setNotas] = useState('');
  // C20/C21: corrección de la pausa (piezas, horas y notas). Se prefija con la
  // pausa corregible más reciente (nunca la sesión activa) para no restar
  // producción ni enviar la corrección a la sesión equivocada.
  // C31/A14: solo una pausa que aún necesita avance abre el formulario. Una
  // pausa manual con piezas declaradas se continúa, no se vuelve a declarar.
  const sesionesPausadasValidas = (proceso?.sesiones ?? []).filter(
    (sesion) => sesion.estadoSesion === 'pausada'
      && !sesion.sesionInvalida
      && !sesion.recursoLiberado,
  );
  // C31/A20: una pausa declarada no abre el formulario por el simple hecho de
  // existir. Solo se abre cuando falta avance, o cuando la operación completa
  // todavía necesita asentar consumo de material (C30). Corregir una pausa ya
  // declarada es una acción explícita del operador.
  const avanceConConsumoPendiente = proceso !== null
    && typeof proceso.piezasDisponibles !== 'number'
    && materiales.length > 0
    && !consumos.some((consumo) => consumo.partidaId === proceso.partidaId)
    && proceso.procesoCompleto === true;
  const sesionesParaAvance = sesionesPausadasValidas
    .filter((sesion) => sesion.pendienteActualizacionAvance
      || sesion.piezasProducidas === 0
      || avanceConConsumoPendiente)
    // La pausa más reciente es la que el operador acaba de vivir.
    .sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio)
      || b.id.localeCompare(a.id));
  const sesionAvanceInicial = sesionesParaAvance[0] ?? pausaCorregible(proceso);
  const [avancePiezas, setAvancePiezas] = useState(
    () => (sesionAvanceInicial ? String(sesionAvanceInicial.piezasProducidas) : '0'),
  );
  const [avanceTiempo, setAvanceTiempo] = useState(
    () => (sesionAvanceInicial ? textoTiempoAvance(horasInicialesAvance(sesionAvanceInicial)) : '0:00'),
  );
  const [avanceNotas, setAvanceNotas] = useState('');
  // C21: corrección de cualquier sesión pausada y consumo opcional.
  const [sesionCorreccionId, setSesionCorreccionId] = useState<string | null>(
    () => sesionAvanceInicial?.id ?? null,
  );
  const [avanceMaterialId, setAvanceMaterialId] = useState('');
  const [registrarMaterial, setRegistrarMaterial] = useState(false);
  const [avanceUsada, setAvanceUsada] = useState('0');
  const [avanceScrap, setAvanceScrap] = useState('0');
  const [avanceMotivoConsumo, setAvanceMotivoConsumo] = useState('');
  // El formulario de avance se cierra en cuanto el servidor confirma el guardado.
  const [avanceGuardado, setAvanceGuardado] = useState(false);
  // A20: corregir una pausa declarada es intencional; no reabre el formulario
  // automáticamente al volver a entrar en la ficha.
  const [corregirAvanceManual, setCorregirAvanceManual] = useState(false);
  // C30: la operación quedó completa pero la sesión sigue pausada porque falta
  // asentar el consumo de materia prima. El formulario se repliega a un único
  // bloque con el consumo, sin repetir piezas ni horas.
  const [consumoPendienteAvance, setConsumoPendienteAvance] = useState(false);
  const [errorAvance, setErrorAvance] = useState<DatosErrorCierre | null>(null);
  const [sesionAnteriorAbierta, setSesionAnteriorAbierta] = useState(false);
  const [mensaje, setMensaje] = useState<ResultadoOperacion | null>(null);
  // C17: el cierre fallido se muestra en un diálogo modal para que el operador
  // lo vea aunque el formulario esté muy abajo; guarda el motivo exacto.
  const [errorCierre, setErrorCierre] = useState<DatosErrorCierre | null>(null);
  const [resumenCierre, setResumenCierre] = useState<ResumenCierreSesion | null>(null);
  const [archivoAbriendo, setArchivoAbriendo] = useState<string | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [primeraPiezaAbierta, setPrimeraPiezaAbierta] = useState(false);
  // C3: la aprobación se registra para el ítem elegido, no siempre para el
  // ítem principal de la sesión.
  const [itemPrimeraPieza, setItemPrimeraPieza] = useState('');
  const [reintentarCierreTrasPrimeraPieza, setReintentarCierreTrasPrimeraPieza] = useState(false);
  const [resultadoPrimeraPieza, setResultadoPrimeraPieza] = useState<'APROBADA' | 'RECHAZADA'>('APROBADA');
  const [observacionesPrimeraPieza, setObservacionesPrimeraPieza] = useState('');
  const [corridaAvance, setCorridaAvance] = useState<string | null>(null);
  const [procesandoPrimeraPieza, setProcesandoPrimeraPieza] = useState(false);
  const [registrarInspeccionCierre, setRegistrarInspeccionCierre] = useState(false);
  const [resultadoInspeccionCierre, setResultadoInspeccionCierre] = useState<'APROBADA' | 'RECHAZADA'>('APROBADA');
  const [recuperablesCierre, setRecuperablesCierre] = useState('0');
  const [scrapCierre, setScrapCierre] = useState('0');
  const [observacionesCierre, setObservacionesCierre] = useState('');
  const [mensajeInspeccionCierre, setMensajeInspeccionCierre] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);
  const [registrarRetrabajo, setRegistrarRetrabajo] = useState(false);
  const [retrabajoMaterialId, setRetrabajoMaterialId] = useState('');
  const [retrabajoUsado, setRetrabajoUsado] = useState('0');
  const [retrabajoMerma, setRetrabajoMerma] = useState('0');
  const [retrabajoMinutos, setRetrabajoMinutos] = useState('');
  const [retrabajoCausa, setRetrabajoCausa] = useState<CausaRetrabajo>('operador');
  const [retrabajoMotivo, setRetrabajoMotivo] = useState('');
  const [retrabajoNotas, setRetrabajoNotas] = useState('');
  const [retrabajoResultado, setRetrabajoResultado] = useState<'PENDIENTE' | 'RECUPERADO' | 'SCRAP'>('PENDIENTE');
  const [retrabajoRegistrado, setRetrabajoRegistrado] = useState(false);
  const solicitudRetrabajo = useRef<string | null>(null);
  const [mensajeRetrabajo, setMensajeRetrabajo] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);
  const [materialCliente, setMaterialCliente] = useState<MaterialClientePartida[]>([]);
  const [consumoCliente, setConsumoCliente] = useState(false);
  const [consumoClienteMaterialId, setConsumoClienteMaterialId] = useState('');
  const [consumoClienteUsado, setConsumoClienteUsado] = useState('0');
  const [consumoClienteMerma, setConsumoClienteMerma] = useState('0');
  const [consumoClienteRegistrado, setConsumoClienteRegistrado] = useState(false);
  const solicitudConsumoCliente = useRef<string | null>(null);
  const [mensajeConsumoCliente, setMensajeConsumoCliente] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);
  const [mensajeConsumoPiezas, setMensajeConsumoPiezas] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);
  const [itemsCorrida, setItemsCorrida] = useState<ItemCorrida[]>([]);
  // Reloj vivo: la ficha puede quedar abierta horas (se abre para iniciar la
  // sesión y se cierra al terminarla). Si el instante se congela al montar,
  // cualquier hora real posterior se rechaza como futura.
  const [ahoraAviso, setAhoraAviso] = useState(() => new Date());
  const [mensajePrimeraPieza, setMensajePrimeraPieza] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);
  // C15: salida para el cierre bloqueado por horas extra.
  const [justificacionAbierta, setJustificacionAbierta] = useState(false);
  const [motivoJustificacion, setMotivoJustificacion] = useState('');
  const [procesandoJustificacion, setProcesandoJustificacion] = useState(false);
  const [mensajeJustificacion, setMensajeJustificacion] = useState<
    { tipo: 'ok' | 'error'; texto: string } | null
  >(null);

  // Reloj del cierre: refresca la guía y el prellenado cada 30 s. El envío
  // vuelve a leer la hora en el clic para no depender del último render.
  useEffect(() => {
    const intervalo = window.setInterval(() => setAhoraAviso(new Date()), 30_000);
    return () => window.clearInterval(intervalo);
  }, []);

  useEffect(() => {
    const ordenId = proceso?.ordenId;
    if (!ordenId) return;
    let vigente = true;
    void obtenerMaterialClienteOrdenAccion({ ordenId }).then((respuesta) => {
      if (!vigente || !respuesta.exito) return;
      const datos = respuesta.datos ?? [];
      setMaterialCliente(datos);
      const primero = datos.find((material) => material.partidaId === proceso?.partidaId);
      if (primero) setConsumoClienteMaterialId(primero.materialId);
    });
    return () => {
      vigente = false;
    };
  }, [proceso?.ordenId, proceso?.partidaId]);

  useEffect(() => {
    const corridaId = proceso?.sesionActiva?.corridaId;
    if (!corridaId) return;
    let vigente = true;
    void obtenerItemsCorridaAccion({ corridaId }).then((respuesta) => {
      if (!vigente || !respuesta.exito) return;
      const items = respuesta.datos ?? [];
      setItemsCorrida(items);
    });
    return () => {
      vigente = false;
    };
  }, [proceso?.sesionActiva?.corridaId]);

  // Punto 11: el resumen de cierre es informativo; se cierra solo para que el
  // operador siga con el siguiente proceso. Si alguna operación posterior al
  // cierre falló, el modal permanece abierto hasta que se lea el aviso.
  useEffect(() => {
    if (!resumenCierre) return;
    const hayError = mensajeInspeccionCierre?.tipo === 'error'
      || mensajeRetrabajo?.tipo === 'error'
      || mensajeConsumoCliente?.tipo === 'error';
    if (hayError) return;
    const temporizador = window.setTimeout(() => setResumenCierre(null), 10000);
    return () => window.clearTimeout(temporizador);
  }, [resumenCierre, mensajeInspeccionCierre, mensajeRetrabajo, mensajeConsumoCliente]);

  // C27: al cumplirse la jornada acumulada del día, el servidor pausa la
  // sesión. El cliente ya no mide el reloj bruto contra 8 h: esa comparación
  // era la que dejaba correr el proceso sin que la pausa se disparara.
  useEffect(() => {
    const sesion = proceso?.sesionActiva;
    if (!sesion || soloDetalle) return;
    let cancelado = false;
    let falloAvisado = false;
    const revisar = async () => {
      // No interrumpir una captura de cierre en curso.
      if (cierreAbierto) return;
      const respuesta = await pausarSesionJornadaAccion({ sesionId: sesion.id });
      if (cancelado) return;
      if (!respuesta.exito) {
        if (!falloAvisado) {
          falloAvisado = true;
          setMensaje({
            exito: false,
            codigo: 'pausa_automatica_error',
            error: `No se pudo verificar la jornada del turno: ${respuesta.error}`,
          });
        }
        return;
      }
      falloAvisado = false;
      if ((respuesta.datos?.sesionesPausadas ?? 0) === 0) return;
      const desglose = respuesta.datos?.desglose;
      setMensaje({
        exito: false,
        codigo: 'pausa_automatica_jornada',
        error: 'Se cumplió la jornada acumulada del día: la sesión se pausó automáticamente.'
          + (desglose ? ` ${textoDesgloseJornada(desglose)}` : '')
          + ' Actualiza el avance y la hora real, o justifica horas extra si debes terminarla hoy.',
      });
      onPausaAutomatica?.();
    };
    void revisar();
    const temporizador = window.setInterval(() => void revisar(), 60_000);
    return () => {
      cancelado = true;
      window.clearInterval(temporizador);
    };
  }, [proceso?.sesionActiva, soloDetalle, cierreAbierto, onPausaAutomatica]);

  if (!proceso) return null;

  const consumosDePartida = resumirConsumosMateriales(consumos).filter(
    (consumo) => consumo.partidaId === proceso.partidaId,
  );

  const motivoSeleccionado = motivosPausa.find((motivo) => motivo.codigo === motivoPausa)
    ?? motivosPausa[0]
    ?? null;
  // Obs. cliente: el operador ya no reclama; la reserva la crea la acción de inicio.
  const puedeReclamar = false;
  const puedeMover = !soloDetalle && proceso.reclamadoPorMi === true
    && proceso.sesionActiva === null
    && proceso.programacion?.estadoPlaneacion !== 'en_proceso'
    && proceso.programacion?.estadoPlaneacion !== 'bloqueada';
  const puedeLiberar = !soloDetalle && proceso.reclamadoPorMi === true
    && proceso.sesionActiva === null
    && proceso.programacion?.estadoPlaneacion !== 'en_proceso'
    && proceso.programacion?.estadoPlaneacion !== 'bloqueada';
  const abrirHoja = proceso.estadoOrden === 'en_proceso'
    && (proceso.reclamadoPorMi || (soloLectura && proceso.sesionActiva !== null));
  const horasSesion = proceso.sesionActiva
    ? horasTranscurridasSesion(proceso.sesionActiva.fechaInicio, ahoraAviso)
    : 0;
  // Cierre por estimado: la medida es el tiempo neto (sin comida), igual que el
  // servidor. El reloj `horasSesion` se conserva para el contador visible.
  const horasNetasTranscurridas = proceso.sesionActiva
    ? horasNetasEntre(proceso.sesionActiva.fechaInicio, ahoraAviso)
    : 0;
  const excedeEstimado = proceso.sesionActiva !== null
    && excedeUmbralCierreEstimado(proceso.horasEstimadas, horasNetasTranscurridas);
  // Prellenado guiado por el inicio: inicio + estimado, en hora del taller.
  const horaFinSugeridaTexto = proceso.sesionActiva
    ? ahoraHoraInputNegocio(horaFinSugerida(
      proceso.sesionActiva.fechaInicio,
      proceso.horasEstimadas,
    ))
    : '';
  const horaFinEfectiva = horaFinTocada ? horaFinValor : ahoraHoraInputNegocio(ahoraAviso);
  const fechaHoyTaller = valorDatetimeLocalPlanta(ahoraAviso).slice(0, 10);
  const fechaAyerTaller = fechaLocalEnZona(
    new Date(ahoraAviso.getTime() - 24 * 3_600_000),
    ZONA_HORARIA_PLANTA,
  );
  const fechaInicioTaller = proceso.sesionActiva
    ? fechaLocalEnZona(new Date(proceso.sesionActiva.fechaInicio), ZONA_HORARIA_PLANTA)
    : null;
  // La hora sola resuelve el día de inicio y el siguiente. Si la sesión empezó
  // antes de ayer, el cierre necesita la fecha explícita para no registrar el
  // fin en el día equivocado.
  const requiereFechaFin = Boolean(
    fechaInicioTaller && fechaInicioTaller !== fechaHoyTaller && fechaInicioTaller !== fechaAyerTaller,
  );
  const fechaFinEfectiva = fechaFinValor || fechaHoyTaller;
  const analisisFin = requiereFechaFin && proceso.sesionActiva && horaFinEfectiva
    ? analizarFinSesionEnPlanta(
      fechaFinEfectiva,
      horaFinEfectiva,
      proceso.sesionActiva.fechaInicio,
      ahoraAviso,
    )
    : null;
  const horaFinResuelta = proceso.sesionActiva && horaFinEfectiva
    ? (requiereFechaFin
      ? (analisisFin?.ok ? { valor: analisisFin.valor, instante: analisisFin.instante } : null)
      : resolverHoraFinSesion(
        horaFinEfectiva,
        proceso.sesionActiva.fechaInicio,
        ahoraAviso,
      ))
    : null;
  // El día se deriva de la hora: se muestra para que el cruce de medianoche no
  // sea silencioso.
  const fechaFinResueltaTexto = horaFinResuelta
    ? `${horaFinResuelta.valor.slice(8, 10)}/${horaFinResuelta.valor.slice(5, 7)} `
      + horaFinResuelta.valor.slice(11, 16)
    : null;
  const campoHoraFinVisible = excedeEstimado || horaFinVisible;
  // El enlace de corrección solo se ofrece cuando el cierre ya lleva al menos
  // la mitad del estimado. Un cierre recién iniciado ya registra su tiempo real.
  const correccionHoraRealDisponible = !campoHoraFinVisible
    && ameritaCorreccionHoraReal(proceso.horasEstimadas, horasNetasTranscurridas);
  const horasDeclaradas = proceso.sesionActiva
    ? (horaFinResuelta
      ? horasNetasEntre(proceso.sesionActiva.fechaInicio, horaFinResuelta.instante)
      : horasNetasTranscurridas)
    : 0;
  const motivoExcesoRequerido = campoHoraFinVisible
    && excedeUmbralCierreEstimado(proceso.horasEstimadas, horasDeclaradas);
  const aprobacionExcesoRequerida = campoHoraFinVisible
    && requiereAprobacionExcesoEstimado(proceso.horasEstimadas, horasDeclaradas);
  // C27: horas netas ya registradas en las sesiones de esta operación. La
  // sesión en marcha se sumará cuando el servidor la cierre.
  const horasNetasOperacion = proceso.sesiones.reduce(
    (total, sesion) => total
      + (sesion.estadoSesion === 'activa' ? 0 : sesion.horasNetas),
    0,
  );
  const etiquetaPiezas = etiquetaPiezasProceso(proceso.procesoNombre, proceso.areaMacro);
  const maximoPiezas = maximoPiezasProceso({
    metaProcesoId: proceso.metaProcesoId,
    pendientePiezas: proceso.pendientePiezas,
    piezasDisponibles: proceso.piezasDisponibles,
    cantidadSolicitada: proceso.cantidadSolicitada,
    cantidadProducida: proceso.cantidadProducida,
  });
  const errorHorasExtra = mensaje !== null
    && !mensaje.exito
    && mensaje.codigo === 'horas_extra_sin_autorizacion';
  // C17: la primera operación consume materia prima; las posteriores consumen
  // las piezas que liberó el proceso anterior.
  const esProcesoPosterior = typeof proceso.piezasDisponibles === 'number';
  // El consumo de materia prima solo puede valorizarse con un costo confirmado.
  // Avisar antes evita que el operador descubra el bloqueo al intentar cerrar.
  const materialSinCosto = estadoDestino === 'finalizada'
    && !esProcesoPosterior
    && materialElegido?.costoVigente === null;
  const piezasDisponibles = typeof proceso.piezasDisponibles === 'number'
    ? proceso.piezasDisponibles
    : 0;
  const nombreProcesoPrevio = proceso.procesoPrevioNombre ?? 'el proceso anterior';
  const piezasCapturadasVista = Number(piezas);
  const usadaVista = piezasUsadasEfectivas(
    Number(cantidadUsada),
    piezasCapturadasVista,
    esProcesoPosterior,
  );
  const consumoAutomatico = esProcesoPosterior
    && estadoDestino === 'finalizada'
    && Number(cantidadUsada) === 0
    && Number.isInteger(piezasCapturadasVista)
    && piezasCapturadasVista > 0;
  const primeraPiezaPendiente = proceso.sesionActiva?.primeraPiezaPendiente === true;
  const partidasPrimeraPiezaPendientes = proceso.sesionActiva?.primeraPiezaPendientePartidas ?? [];
  const codigosPrimeraPiezaPendientes = partidasPrimeraPiezaPendientes.map((partidaId) =>
    itemsCorrida.find((item) => item.partidaId === partidaId)?.codigoPieza ?? (partidaId === proceso?.partidaId ? proceso.codigoPieza : 'Otra partida'));
  const opcionesPrimeraPieza = itemsCorrida.length > 0
    ? itemsCorrida
    : [{ partidaId: proceso.partidaId, codigoPieza: proceso.codigoPieza }];
  function abrirPrimeraPieza(): void {
    setCorridaAvance(null);
    setItemPrimeraPieza(partidasPrimeraPiezaPendientes[0] ?? proceso?.partidaId ?? '');
    setPrimeraPiezaAbierta(true);
  }
  // C15: la pausa (manual o automática) deja motivo, operador, corte y horas
  // netas. Se muestran juntos para que el operador sepa qué retomar.
  const sesionPausada = proceso.columna === 'pausada'
    && proceso.ultimaSesion?.estadoSesion === 'pausada'
    && !proceso.ultimaSesion.recursoLiberado
    ? proceso.ultimaSesion
    : null;
  // C29: la pausa se puede cerrar aunque no haya piezas para reanudar; de otro
  // modo la operación quedaría atrapada esperando al proceso anterior.
  const esperaPlaneacion = sesionPausada?.motivoPausa === 'PAUSA_ADMIN';
  const puedeCerrarPausa = sesionPausada !== null
    && !esperaPlaneacion
    && !proceso.pendienteActualizacionAvance
    && !proceso.procesoCompleto;
  // C31/A16: se explica junto a las horas registradas, no solo dentro del
  // formulario, porque una pausa manual declarada ya no abre ese formulario.
  const avisoComidaPausa = sesionPausada ? avisoHorasComida(sesionPausada) : null;
  const sinPiezasParaReanudar = sesionPausada !== null
    && !esperaPlaneacion
    && !proceso.pendienteActualizacionAvance
    && !proceso.procesoCompleto
    && proceso.piezasDisponibles === 0;
  const haySesionPausada = proceso.ultimaSesion?.estadoSesion === 'pausada'
    && !proceso.ultimaSesion.sesionInvalida && !proceso.ultimaSesion.recursoLiberado;
  // C30: una operación que queda completa en este mismo avance ya no puede
  // "dejar el consumo para el cierre": el cierre requiere el consumo y la
  // sesión quedaría pausada. En la primera operación se pide aquí mismo.
  const sesionAvanceActual = sesionesParaAvance.find(
    (item) => item.id === sesionCorreccionId,
  ) ?? sesionAvanceInicial ?? null;
  // El tiempo real declarado pertenece al bloque de pausa seleccionado, no al
  // proceso completo. El servidor lo limita a la duración real del bloque;
  // mostrar el máximo evita que el operador caiga en el error una y otra vez.
  const maximoHorasBloque = sesionAvanceActual
    ? horasBloquePausa(sesionAvanceActual)
    : null;
  const avanceCompletaOperacion = proceso.metaPiezas > 0
    && proceso.hechoPiezas
      + ((Number(avancePiezas) || 0) - (sesionAvanceActual?.piezasProducidas ?? 0))
      >= proceso.metaPiezas;
  const materialClientePartida = materialCliente.filter(
    (material) => material.partidaId === proceso.partidaId,
  );
  // Empresa pone el material → consumo y merma obligatorios; material del
  // cliente → opcional (se descuenta de su saldo, no del inventario propio).
  const materialEsDelCliente = materialClientePartida.length > 0;
  const requiereConsumoEnAvance = !esProcesoPosterior
    && !materialEsDelCliente
    && !!proceso.material
    && materiales.length > 0
    // Si la partida ya registró consumo, el servidor no lo vuelve a exigir.
    && consumosDePartida.length === 0
    && (proceso.procesoCompleto || avanceCompletaOperacion);
  // Si el consumo es obligatorio para cerrar, se usa el material del ítem sin
  // obligar al operador a elegirlo otra vez.
  const materialConsumoAvanceId = registrarMaterial || requiereConsumoEnAvance || consumoPendienteAvance
    ? avanceMaterialId || materialId
    : '';
  const consumoMaterialObligatorio = !materialEsDelCliente
    && !esProcesoPosterior
    && materialId !== '';
  const consumoPendiente = consumoMaterialObligatorio
    && ((Number(cantidadUsada) || 0) + (Number(cantidadMerma) || 0)) <= 0;
  const errorPrimeraPieza = mensaje !== null
    && !mensaje.exito
    && mensaje.codigo === 'primera_pieza_pendiente';

  async function reclamar(): Promise<void> {
    const resultado = await acciones.reclamar(proceso!, fecha, turno);
    setMensaje(resultado);
  }

  async function mover(): Promise<void> {
    if (!proceso || fechaMovimiento === '') {
      setMensaje({ exito: false, error: 'Indica la fecha de reprogramación.' });
      return;
    }
    const resultado = await acciones.mover(proceso!, fechaMovimiento, turno);
    setMensaje(resultado);
  }

  async function liberar(): Promise<void> {
    const resultado = await acciones.liberar(proceso!);
    setMensaje(resultado);
  }

  async function reanudar(): Promise<void> {
    const resultado = await acciones.reanudar(proceso!);
    setMensaje(resultado);
  }

  async function cerrarPausa(): Promise<void> {
    if (sesionPausada && sesionPausada.piezasProducidas > 0 && consumoMaterialObligatorio && consumosDePartida.length === 0) {
      setSesionCorreccionId(sesionPausada.id);
      setAvancePiezas(String(sesionPausada.piezasProducidas));
      fijarHorasAvance(horasInicialesAvance(sesionPausada));
      setCorregirAvanceManual(true);
      setRegistrarMaterial(true);
      setAvanceGuardado(false);
      setMensaje({ exito: false, error: 'Registra el material usado y guarda el avance. Después podrás cerrar la pausa sin agregar piezas.' });
      return;
    }
    const resultado = await acciones.cerrarPausa(proceso!);
    setMensaje(resultado);
  }

  /** Mantiene el campo único sincronizado al ajustar o cambiar de bloque. */
  function fijarHorasAvance(horas: number): void {
    setAvanceTiempo(textoTiempoAvance(horas));
  }

  /** C21: declara piezas y tiempo real de cualquier sesión pausada. */
  async function actualizarAvance(): Promise<void> {
    const sesionId = sesionCorreccionId ?? pausaCorregible(proceso)?.id;
    if (!proceso || !sesionId) return;
    const sesionActual = proceso.sesiones.find((item) => item.id === sesionId);
    if (avanceCompletaOperacion && (proceso.sesionActiva || esperaPlaneacion)) {
      setErrorAvance(esperaPlaneacion ? {
        titulo: 'Falta la aprobación de Planeación',
        mensaje: 'Puedes guardar un avance parcial. Para terminar la operación, solicita la aprobación de la pausa.',
      } : {
        titulo: 'Todavía hay una sesión en curso',
        mensaje: 'Cierra la sesión en curso antes de completar la operación desde una pausa anterior.',
      });
      return;
    }
    const piezasDeclaradas = Number(avancePiezas) || 0;
    // El tiempo real es del bloque pausado, no del proceso completo. Se valida
    // aquí con el mismo límite del servidor para no gastar el viaje ni caer en
    // un bucle de «ajustar y volver a fallar».
    const tiempoDeclarado = interpretarTiempoAvance(avanceTiempo);
    if (!tiempoDeclarado) {
      setErrorAvance({
        titulo: 'Tiempo real inválido',
        mensaje: 'Escribe el tiempo real de este bloque como horas:minutos (por ejemplo, 1:30).',
      });
      return;
    }
    const horasDeclaradas = (tiempoDeclarado.horas * 60 + tiempoDeclarado.minutos) / 60;
    const maximoBloque = sesionActual ? horasBloquePausa(sesionActual) : null;
    if (maximoBloque !== null && horasDeclaradas > maximoBloque) {
      mostrarErrorAvance({
        error: 'El tiempo real no puede ser mayor al que duró el bloque de pausa',
        codigo: 'horas_reales_exceden_sesion',
      });
      return;
    }
    // ¿Este avance deja la operación completa? El servidor solo mantiene la
    // pausa cuando falta el consumo de material; en ese caso el formulario debe
    // seguir visible para asentarlo. Un avance parcial sí cierra el formulario.
    const hechoEsperado = proceso.hechoPiezas
      + (piezasDeclaradas - (sesionActual?.piezasProducidas ?? 0));
    const operacionCompleta = proceso.metaPiezas > 0 && hechoEsperado >= proceso.metaPiezas;
    const materialConsumo = materialConsumoAvanceId;
    const usadaConsumo = Number(avanceUsada) || 0;
    const scrapConsumo = Number(avanceScrap) || 0;
    // Sin cantidades no hay consumo que registrar: no se envía material_id para
    // no finalizar la sesión dejando el consumo sin asentar.
    const registrarConsumo = materialConsumo !== ''
      && !esProcesoPosterior
      && usadaConsumo + scrapConsumo > 0;
    if ((registrarMaterial || requiereConsumoEnAvance) && !esProcesoPosterior && !materialConsumo) {
      setErrorAvance({ titulo: 'Falta el material', mensaje: 'Selecciona el material que usaste en esta partida.' });
      return;
    }
    if (registrarMaterial && !registrarConsumo && !requiereConsumoEnAvance && !esProcesoPosterior) {
      setErrorAvance({ titulo: 'Falta la cantidad', mensaje: 'Indica cuánto material usaste o la merma. Si vas a registrarlo después, elige «No, dejarlo para el cierre».' });
      return;
    }
    if (requiereConsumoEnAvance && !registrarConsumo) {
      setErrorAvance({
        titulo: 'Falta el consumo de material',
        mensaje: 'La operación queda completa con este avance. Indica cuánto material usaste (o la merma) para poder cerrar la pausa.',
      });
      return;
    }
    const resultado = await acciones.actualizarAvance(proceso, {
      sesionId,
      piezasProducidas: piezasDeclaradas,
      horasReales: horasDeclaradas,
      ...(avanceNotas.trim() ? { notas: avanceNotas.trim() } : {}),
      ...(registrarConsumo
        ? {
            materialId: materialConsumo,
            cantidadUsada: usadaConsumo,
            cantidadScrap: scrapConsumo,
            motivoConsumo: avanceMotivoConsumo.trim() || 'Consumo al actualizar avance',
          }
        : {}),
    });
    if (!resultado.exito) {
      mostrarErrorAvance(resultado);
      return;
    }
    // C30: solo la falta de consumo de materia prima deja la operación completa
    // en pausa. Ese caso no es un error: se repliega el formulario a un único
    // bloque para registrar el consumo y cerrar. El aviso genérico de éxito sobra.
    setMensaje(null);
    const estadoFinal = resultado.estadoSesion ?? resultado.datos?.estadoSesion;
    const faltaConsumo = estadoFinal === 'pausada' && operacionCompleta;
    setConsumoPendienteAvance(faltaConsumo);
    setAvanceGuardado(!faltaConsumo);
    setCorregirAvanceManual(false);
    if (faltaConsumo) {
      setRegistrarMaterial(true);
      return;
    }
    setAvancePiezas('0');
    fijarHorasAvance(0);
    setAvanceMaterialId('');
    setRegistrarMaterial(false);
  }

  /** C30: campos de consumo de materia prima, compartidos por el formulario
   *  de avance y por el bloque que cierra la pausa con consumo pendiente. */
  function camposConsumoAvance() {
    const materialIdActual = materialConsumoAvanceId;
    return (
      <div className="grid gap-2 rounded-md border border-borde bg-superficie p-2">
        <label className={CLASE_ETIQUETA}>
          Material consumido
          <Select
            value={materialIdActual}
            onChange={(evento) => setAvanceMaterialId(evento.target.value)}
            data-testid="avance-material"
          >
            {!materialIdActual && <option value="">Selecciona el material usado</option>}
            {materiales.map((material) => (
              <option key={material.id} value={material.id}>{material.nombre}</option>
            ))}
          </Select>
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={CLASE_ETIQUETA}>
            Cantidad usada
            <Input
              value={avanceUsada}
              onChange={(evento) => setAvanceUsada(evento.target.value)}
              inputMode="decimal"
              data-testid="avance-material-usada"
            />
          </label>
          <label className={CLASE_ETIQUETA}>
            Merma
            <Input
              value={avanceScrap}
              onChange={(evento) => setAvanceScrap(evento.target.value)}
              inputMode="decimal"
              data-testid="avance-material-merma"
            />
          </label>
        </div>
        <label className={CLASE_ETIQUETA}>
          Motivo del consumo
          <Input
            value={avanceMotivoConsumo}
            onChange={(evento) => setAvanceMotivoConsumo(evento.target.value)}
            data-testid="avance-material-motivo"
          />
        </label>
      </div>
    );
  }

  /** Errores de avance con salidas accionables, no callejones sin salida. */
  function mostrarErrorAvance(resultado: { error: string; codigo?: string }): void {
    const sesionIdElegida = sesionCorreccionId ?? pausaCorregible(proceso)?.id ?? null;
    const sesion = proceso?.sesiones.find((item) => item.id === sesionIdElegida)
      ?? pausaCorregible(proceso);
    // Se trunca a minutos completos: un máximo redondeado hacia arriba supera
    // la duración real y el reintento vuelve a fallar (bucle de O-1126_09).
    const maximo = sesion ? horasBloquePausa(sesion) : null;
    const tiempoDeclarado = interpretarTiempoAvance(avanceTiempo);
    const horasDeclaradas = tiempoDeclarado
      ? (tiempoDeclarado.horas * 60 + tiempoDeclarado.minutos) / 60
      : 0;
    const acciones: DatosErrorCierre['acciones'] = [];
    let mensaje = resultado.error;
    if (resultado.codigo === 'primera_pieza_pendiente') {
      const corridaId = sesion?.corridaId;
      mensaje = corridaId
        ? 'Revisa la primera pieza de esta partida. Si la apruebas, vuelve a guardar el avance. Tus datos se conservarán.'
        : 'Pide al responsable de calidad que revise la primera pieza de esta partida antes de guardar el avance.';
      if (corridaId) acciones.push({
        etiqueta: 'Revisar primera pieza',
        alElegir: () => {
          setCorridaAvance(corridaId);
          setReintentarCierreTrasPrimeraPieza(false);
          setItemPrimeraPieza(proceso?.partidaId ?? '');
          setMensajePrimeraPieza(null);
          setPrimeraPiezaAbierta(true);
        },
      });
      if (sesion?.piezasProducidas === 0) acciones.push({
        etiqueta: 'Solo hice preparación, sin piezas',
        alElegir: () => setAvancePiezas('0'),
      });
    }
    if (resultado.codigo === 'horas_reales_exceden_sesion') {
      const otrasPausas = (proceso?.sesiones ?? []).filter(
        (item) => item.estadoSesion === 'pausada'
          && !item.sesionInvalida
          && !item.recursoLiberado
          && item.id !== sesion?.id,
      );
      const alternativa = otrasPausas.find(
        (item) => (horasBloquePausa(item) ?? 0) >= horasDeclaradas,
      );
      if (maximo !== null) {
        const duracion = duracionLegible(maximo);
        mensaje = `Este bloque de pausa duró ${duracion}. El tiempo real que declares no puede ser mayor a esa duración.`
          + (otrasPausas.length > 0
            ? ' Si trabajaste más tiempo, cambia en «Sesión a actualizar» al bloque donde estuvo ese tiempo.'
            : ' Si seguiste trabajando después de la pausa, continúa la sesión para que el reloj cuente ese tiempo.');
        acciones.push({
          etiqueta: `Ajustar a ${duracion}`,
          alElegir: () => fijarHorasAvance(maximo),
        });
      }
      if (alternativa) {
        acciones.push({
          etiqueta: `Usar el bloque del ${etiquetaFechaHoraNegocio(alternativa.fechaInicio)}`,
          alElegir: () => {
            setSesionCorreccionId(alternativa.id);
            setAvancePiezas(String(alternativa.piezasProducidas));
            fijarHorasAvance(horasInicialesAvance(alternativa));
          },
        });
      }
    }
    if (resultado.codigo === 'horas_a_restar_exceden_sesion') {
      if (maximo !== null) {
        acciones.push({
          etiqueta: `Ajustar a ${duracionLegible(maximo)}`,
          alElegir: () => fijarHorasAvance(maximo),
        });
      }
    }
    if (resultado.codigo === 'sesion_antigua_pendiente') {
      const antigua = [...(proceso?.sesiones ?? [])]
        .filter((item) => item.estadoSesion === 'pausada' && item.pendienteActualizacionAvance && !item.sesionInvalida)
        .sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio))[0];
      if (antigua) {
        acciones.push({
          etiqueta: 'Ir a la sesión más antigua',
          alElegir: () => setSesionCorreccionId(antigua.id),
        });
      }
    }
    if (resultado.codigo === 'consumo_material_requerido') {
      acciones.push({
        etiqueta: 'Registrar consumo aquí',
        alElegir: () => setRegistrarMaterial(true),
      });
      acciones.push({
        etiqueta: 'Dejarlo para el cierre',
        alElegir: () => setRegistrarMaterial(false),
      });
    }
    if (resultado.codigo === 'cantidad_excede_meta_proceso' || resultado.codigo === 'cantidad_producida_excede_solicitada') {
      acciones.push({
        etiqueta: 'Ajustar piezas al máximo permitido',
        alElegir: () => setAvancePiezas(String(maximoPiezas)),
      });
    }
    if (resultado.codigo === 'actualizacion_avance_invalida') {
      acciones.push({
        etiqueta: 'Poner horas en cero',
        alElegir: () => fijarHorasAvance(0),
      });
    }
    if (resultado.codigo === 'sesion_no_pausada' || resultado.codigo === 'orden_no_reanudable') {
      acciones.push({
        etiqueta: 'Cerrar ficha y actualizar tablero',
        alElegir: () => onCerrar(),
      });
    }
    setErrorAvance({
      titulo: 'No se pudo actualizar el avance',
      mensaje,
      acciones,
    });
  }

  /** Muestra el fallo del cierre en el diálogo modal y en el aviso inline. */
  function fallarCierre(resultado: {
    exito?: boolean;
    error: string;
    codigo?: string;
    titulo?: string;
    etiquetaCerrar?: string;
    accion?: DatosErrorCierre['accion'];
  }): void {
    setMensaje({
      exito: false,
      error: resultado.error,
      ...(resultado.codigo ? { codigo: resultado.codigo } : {}),
    });
    setErrorCierre({
      titulo: resultado.titulo ?? 'No se pudo cerrar la sesión',
      mensaje: resultado.error,
      ...(resultado.etiquetaCerrar ? { etiquetaCerrar: resultado.etiquetaCerrar } : {}),
      ...(resultado.accion ? { accion: resultado.accion } : {}),
    });
  }

  /** Hora del taller para «Ahora» en la guía visual del cierre. */
  function horaActualTaller(): string {
    return ahoraHoraInputNegocio(new Date());
  }

  /** Abre el campo de hora real cuando el operador sabe que terminó antes. */
  function corregirHoraReal(): void {
    setHoraFinValor(horaActualTaller());
    setHoraFinTocada(true);
    setHoraFinEditada(false);
    setHoraFinVisible(true);
    setErrorCierreEstimado(null);
  }

  /**
   * Vuelve al cierre automático: el campo muestra el reloj vivo y, al
   * confirmar, PostgreSQL registra su propio now(). Sin relojes congelados ni
   * horas que el operador tenga que teclear.
   */
  function usarHoraAhora(): void {
    setHoraFinValor('');
    setHoraFinTocada(false);
    setHoraFinEditada(false);
    setHoraFinVisible(true);
    setErrorCierreEstimado(null);
  }

  async function ejecutarCierre(confirmarMotivo = false): Promise<void> {
    if (!proceso?.sesionActiva) return;
    if (enviandoRef.current) return;
    setErrorCierre(null);
    const piezasCapturadas = Number(piezas);
    if (!Number.isInteger(piezasCapturadas) || piezasCapturadas < 0) {
      fallarCierre({ exito: false, error: 'Las piezas producidas deben ser un número entero' });
      return;
    }
    // Obs. cliente 2026-11-14: la orden no puede fabricar más de lo solicitado
    // ni más de lo que el proceso anterior dejó disponible.
    const errorLimitePiezas = validarCantidadPiezas(
      piezasCapturadas,
      maximoPiezas,
      etiquetaPiezas.toLowerCase(),
    );
    if (errorLimitePiezas) {
      fallarCierre({
        error: errorLimitePiezas,
        accion: {
          etiqueta: 'Usar el máximo disponible (' + maximoPiezas + ')',
          alElegir: () => { setPiezas(String(maximoPiezas)); setMensaje(null); },
        },
      });
      return;
    }
    // Cierre por estimado: el servidor es la autoridad final. La hora se lee
    // otra vez en el clic; el render puede tener hasta 30 s de antigüedad.
    const ahoraCierre = new Date();
    const inicioSesionCierre = proceso.sesionActiva.fechaInicio;
    // La fecha del fin se resuelve desde la hora capturada: día de inicio o el
    // siguiente (cruce de medianoche). Solo una sesión iniciada antes de ayer
    // necesita fecha explícita. Sin edición manual no se manda hora: el servidor
    // sella su now(). Abrir el campo y dejarlo en la hora actual no es una
    // corrección.
    const fechaHoyCierre = valorDatetimeLocalPlanta(ahoraCierre).slice(0, 10);
    const fechaAyerCierre = fechaLocalEnZona(
      new Date(ahoraCierre.getTime() - 24 * 3_600_000),
      ZONA_HORARIA_PLANTA,
    );
    const fechaInicioCierre = fechaLocalEnZona(new Date(inicioSesionCierre), ZONA_HORARIA_PLANTA);
    const requiereFechaCierre = fechaInicioCierre !== fechaHoyCierre
      && fechaInicioCierre !== fechaAyerCierre;
    const fechaFinCierre = fechaFinValor || fechaHoyCierre;
    const analisisCierre = estadoDestino === 'finalizada'
      && campoHoraFinVisible
      && horaFinEditada
      && requiereFechaCierre
      ? analizarFinSesionEnPlanta(
        fechaFinCierre,
        horaFinEfectiva,
        inicioSesionCierre,
        ahoraCierre,
      )
      : null;
    const horaResueltaCierre = estadoDestino === 'finalizada'
      && campoHoraFinVisible
      && horaFinEditada
      ? (requiereFechaCierre
        ? (analisisCierre?.ok
          ? { valor: analisisCierre.valor, instante: analisisCierre.instante }
          : null)
        : resolverHoraFinSesion(horaFinEfectiva, inicioSesionCierre, ahoraCierre))
      : null;
    const usarHoraServidor = estadoDestino === 'finalizada'
      && campoHoraFinVisible
      && !horaFinEditada;
    const horasDeclaradasCierre = estadoDestino === 'finalizada'
      ? horasNetasEntre(inicioSesionCierre, horaResueltaCierre?.instante ?? ahoraCierre)
      : 0;
    const motivoRequeridoCierre = estadoDestino === 'finalizada'
      && excedeUmbralCierreEstimado(proceso.horasEstimadas, horasDeclaradasCierre);
    const incluirHoraFin = estadoDestino === 'finalizada'
      && campoHoraFinVisible
      && horaFinEditada
      && horaResueltaCierre !== null;

    if (estadoDestino === 'finalizada' && horaFinEditada && !horaResueltaCierre) {
      const finTexto = `${fechaFinCierre} ${horaFinEfectiva}`;
      const mensajeHora = requiereFechaCierre && analisisCierre && !analisisCierre.ok
        && analisisCierre.motivo === 'anterior_inicio'
        ? `El fin declarado (${finTexto}) es anterior al inicio de la sesión. La fecha y hora reales deben estar entre el inicio de la sesión y la hora actual del taller.`
        : requiereFechaCierre && analisisCierre && !analisisCierre.ok
          && analisisCierre.motivo === 'futuro'
          ? `El fin declarado (${finTexto}) está en el futuro. La fecha y hora reales deben estar entre el inicio de la sesión y la hora actual del taller.`
          : `La hora real (${horaFinEfectiva}) debe estar entre el inicio de la sesión `
            + 'y la hora actual del taller. Si la operación terminó ayer, escribe la hora en que terminó.';
      setErrorCierreEstimado(mensajeHora);
      fallarCierre({
        exito: false,
        titulo: 'Revisa la hora real de conclusión',
        error: mensajeHora,
        etiquetaCerrar: 'Volver a revisar',
        accion: {
          etiqueta: 'Corregir hora',
          alElegir: () => {
            window.requestAnimationFrame(() => {
              document.getElementById('hora-fin-cierre')?.focus();
            });
          },
        },
      });
      return;
    }
    // La razón se pide en cuanto el tiempo declarado supera el estimado, sin
    // esperar al margen de 1 h que gobierna el campo de hora. Si el servidor ya
    // la exige (más de estimado + 1 h) el motivo vive en el formulario; si no,
    // se abre un modal para no saturar el cierre normal.
    const incluyeMotivoExceso = estadoDestino === 'finalizada'
      && (motivoRequeridoCierre || motivoExcesoConfirmado || confirmarMotivo);
    if (estadoDestino === 'finalizada'
      && !motivoRequeridoCierre
      && !motivoExcesoConfirmado
      && !confirmarMotivo
      && horasDeclaradasCierre > proceso.horasEstimadas) {
      setMotivoModalAbierto(true);
      return;
    }
    if (incluyeMotivoExceso
      && opcionDemora === 'OTRO'
      && detalleDemora.trim().length < 10) {
      setErrorCierreEstimado('Escribe al menos 10 caracteres para explicar la demora.');
      fallarCierre({
        exito: false,
        titulo: 'Falta el motivo del exceso de tiempo',
        error: 'Escribe al menos 10 caracteres para explicar la demora.',
        etiquetaCerrar: 'Volver a revisar',
      });
      return;
    }
    const usada = Number(cantidadUsada);
    const merma = Number(cantidadMerma);
    const materialSeleccionado = materiales.find((material) => material.id === materialId) ?? null;
    const consumoValido = Boolean(materialSeleccionado)
      && Number.isFinite(usada)
      && Number.isFinite(merma)
      && usada >= 0
      && merma >= 0
      && usada + merma > 0;

    // B7: el servidor decide si la ruta exige consumo (AUD-02). Si se captura
    // consumo, el motivo es obligatorio; sin consumo no se exige material.
    const incluirConsumo = !esProcesoPosterior
      && estadoDestino === 'finalizada'
      && consumoValido;
    const incluirConsumoPiezas = esProcesoPosterior && estadoDestino === 'finalizada';
    // C17: si el operador no captura «Usado», se asume 1:1 con lo producido.
    const usadaConsumoPiezas = piezasUsadasEfectivas(usada, piezasCapturadas, esProcesoPosterior);
    if (incluirConsumo && motivoConsumo.trim().length < 3) {
      fallarCierre({
        exito: false,
        titulo: 'Falta el motivo del consumo',
        error: 'Escribe por qué consumiste ese material. Necesitamos al menos 3 caracteres.',
        etiquetaCerrar: 'Volver a revisar',
      });
      return;
    }
    if (incluirConsumoPiezas) {
      const fallo = validarConsumoPiezasCierre({
        usada: usadaConsumoPiezas,
        merma,
        producidas: piezasCapturadas,
        disponibles: piezasDisponibles,
        procesoPrevio: nombreProcesoPrevio,
        procesoActual: proceso.procesoNombre,
      });
      if (fallo) {
        fallarCierre({
          exito: false,
          titulo: fallo.titulo,
          error: fallo.mensaje,
          etiquetaCerrar: 'Volver a revisar',
          ...(fallo.sugerirUsarProducidas
            ? {
                accion: {
                  etiqueta: `Usar ${formatearNumero(piezasCapturadas, 0)} piezas de ${nombreProcesoPrevio}`,
                  alElegir: () => {
                    setCantidadUsada(String(piezasCapturadas));
                    setMensaje(null);
                  },
                },
              }
            : {}),
        });
        return;
      }
      const totalPiezas = usadaConsumoPiezas + merma;
      if (totalPiezas > 0 && motivoConsumo.trim().length < 3) {
        fallarCierre({
          exito: false,
          titulo: 'Falta el motivo del consumo',
          error: mensajeMotivoConsumoPiezas(nombreProcesoPrevio, totalPiezas),
          etiquetaCerrar: 'Volver a revisar',
        });
        return;
      }
    }
    if (estadoDestino === 'finalizada' && registrarRetrabajo && !retrabajoRegistrado) {
      const rUsado = Number(retrabajoUsado);
      const rMerma = Number(retrabajoMerma);
      const rMinutos = Number(retrabajoMinutos);
      if (!Number.isFinite(rUsado) || !Number.isFinite(rMerma) || rUsado < 0 || rMerma < 0
        || rUsado + rMerma <= 0 || !Number.isFinite(rMinutos) || rMinutos <= 0
        || (!retrabajoMaterialId && !materialId)
        || retrabajoMotivo.trim().length < 3) {
        fallarCierre({
          exito: false,
          error: 'Completa el retrabajo: material usado o merma, tiempo y motivo.',
        });
        return;
      }
    }

    if (estadoDestino === 'finalizada' && consumoCliente && !consumoClienteRegistrado) {
      const material = materialClientePartida.find(
        (actual) => actual.materialId === consumoClienteMaterialId,
      );
      const usado = Number(consumoClienteUsado);
      const merma = Number(consumoClienteMerma);
      if (!material || !Number.isFinite(usado) || !Number.isFinite(merma)
        || usado < 0 || merma < 0 || usado + merma <= 0) {
        fallarCierre({ exito: false, error: 'Indica el consumo del material del cliente.' });
        return;
      }
      if (usado + merma > material.saldo) {
        fallarCierre({
          exito: false,
          error: `El material del cliente no alcanza: saldo ${material.saldo} ${material.unidadBase}. Pausa por falta de material o corrige la cantidad.`,
        });
        return;
      }
    }
    if (estadoDestino === 'finalizada' && registrarInspeccionCierre) {
      const recuperables = Number(recuperablesCierre);
      const scrap = Number(scrapCierre);
      if (!Number.isFinite(recuperables) || !Number.isFinite(scrap)
        || recuperables < 0 || scrap < 0) {
        fallarCierre({ exito: false, error: 'Las piezas recuperables y el scrap deben ser cantidades válidas.' });
        return;
      }
      if (resultadoInspeccionCierre === 'APROBADA' && recuperables + scrap > 0) {
        fallarCierre({
          exito: false,
          error: 'Si la inspección es aprobada, no puedes marcar piezas recuperables ni scrap.',
        });
        return;
      }
      if (resultadoInspeccionCierre === 'RECHAZADA'
        && (recuperables + scrap <= 0 || recuperables + scrap > piezasCapturadas)) {
        fallarCierre({
          exito: false,
          error: 'Indica cuántas piezas son recuperables o scrap (sin superar las producidas).',
        });
        return;
      }
    }
    const piezasPrincipal = Number(piezas);
    // Si el operador declaró una hora, se envía; si no, el cierre viaja sin
    // hora y el servidor usa su now() en el momento del clic.
    const horaTextoDeclarada = horaResueltaCierre?.valor
      ?? ahoraHoraInputNegocio(ahoraCierre);
    // Si la hora declarada deja el tiempo dentro del umbral, no se pregunta:
    // se registra el olvido de cierre para dejar rastro de la corrección. Solo
    // cuenta si el operador escribió una hora anterior al cierre; abrir el
    // campo y dejarlo en la hora actual no etiqueta la sesión como olvidada.
    const corrigeHoraReal = estadoDestino === 'finalizada'
      && campoHoraFinVisible
      && horaFinEditada
      && horaResueltaCierre !== null
      && esCorreccionHoraReal(horaResueltaCierre.instante, ahoraCierre);
    const excesoPayload = incluyeMotivoExceso
      ? {
          motivoExceso: opcionDemora,
          detalleExceso: opcionDemora === 'OTRO'
            ? detalleDemora.trim()
            : `Hora real declarada: ${horaTextoDeclarada}`,
        }
      : corrigeHoraReal
        ? {
            motivoExceso: 'OLVIDE_CERRAR' as const,
            detalleExceso: `Hora real corregida: ${horaTextoDeclarada}`,
          }
        : null;

    enviandoRef.current = true;
    let resultado: Awaited<ReturnType<typeof acciones.cerrar>>;
    try {
      resultado = await acciones.cerrar(proceso, {
        sesionId: proceso.sesionActiva.id,
        piezasProducidas: piezasPrincipal,
        estadoDestino,
        ...(estadoDestino === 'pausada' && motivoSeleccionado ? { motivoPausa: motivoSeleccionado.codigo } : {}),
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        ...(incluirHoraFin && horaResueltaCierre ? { horaFin: horaResueltaCierre.valor } : {}),
        ...(usarHoraServidor ? { usarHoraServidor: true } : {}),
        ...(excesoPayload ?? {}),
        ...(incluirConsumo
          ? {
              consumo: {
                materialId,
                cantidadUsada: usada,
                cantidadScrap: merma,
                motivo: motivoConsumo.trim(),
              },
            }
          : {}),
      });
    } finally {
      enviandoRef.current = false;
    }
    setMotivoModalAbierto(false);
    setMensaje(resultado);
    if (!resultado.exito) {
      // C15: el exceso de jornada ya no crea una solicitud a ciegas. El panel
      // muestra dos salidas: justificar el exceso o pedir aprobación.
      // El fallo se muestra además en el diálogo fijo, salvo que tenga su
      // propio diálogo de resolución (primera pieza).
      if (resultado.codigo === 'costo_material_no_configurado') {
        // El costo es una regla de negocio del servidor: no se inventa ni se
        // omite. La salida es pausar la sesión y avisar, sin perder la captura.
        const nombreMaterial = materialSeleccionado?.nombre ?? 'seleccionado';
        setErrorCierre({
          titulo: 'Falta el costo confirmado del material',
          mensaje: `${resultado.error} (${nombreMaterial}). No se puede finalizar sin valorizar el consumo. Pide a administración que registre el costo en Materiales y costos o pausa la sesión mientras tanto.`,
          acciones: [{
            etiqueta: 'Pausar sesión y avisar',
            alElegir: () => {
              setEstadoDestino('pausada');
              const motivoMaterial = motivosPausa.find((motivo) => motivo.codigo === 'MATERIAL');
              if (motivoMaterial) setMotivoPausa(motivoMaterial.codigo);
              const aviso = `Falta costo confirmado de ${nombreMaterial}`;
              setNotas((previo) => (previo.trim() ? `${previo.trim()} · ${aviso}` : aviso));
              setMensaje({
                exito: false,
                error: `${aviso}. La sesión quedó lista para pausar: revisa los datos y confirma.`,
              });
            },
          }],
        });
      } else if (resultado.codigo === 'consumo_material_requerido') {
        setErrorCierre({
          titulo: 'Falta registrar el consumo',
          mensaje: resultado.error,
          acciones: [{
            etiqueta: 'Registrar consumo aquí',
            alElegir: () => {
              setMensaje({ exito: false, error: 'Selecciona el material e indica la cantidad que usaste y la merma.' });
              requestAnimationFrame(() => {
                document.querySelector<HTMLElement>('[data-testid="material-cierre"]')?.focus();
              });
            },
          }],
        });
      } else if (resultado.codigo === 'motivo_exceso_requerido') {
        // El servidor calcula las horas netas con su propio reloj; si discrepa
        // del cliente, el motivo no está en el formulario. Se reabre el modal
        // para que el operador pueda capturarlo y reenviar.
        setHoraFinVisible(true);
        setErrorCierreEstimado(resultado.error);
        setMotivoExcesoConfirmado(false);
        setMotivoModalAbierto(true);
      } else if (
        resultado.codigo === 'hora_fin_requerida'
        || resultado.codigo === 'aprobacion_supervisor_requerida'
      ) {
        setHoraFinVisible(true);
        setErrorCierreEstimado(resultado.error);
        setErrorCierre({
          titulo: resultado.codigo === 'aprobacion_supervisor_requerida'
            ? 'Cierre pendiente de aprobación'
            : 'Revisa el cierre fuera de estimado',
          mensaje: resultado.error,
          etiquetaCerrar: 'Volver a revisar',
          acciones: [{
            etiqueta: 'Revisar datos',
            alElegir: () => {
              setMensaje(null);
              window.requestAnimationFrame(() => {
                document.getElementById('hora-fin-cierre')?.focus();
              });
            },
          }],
        });
      } else if (resultado.codigo !== 'primera_pieza_pendiente') {
        const guia = describirErrorProduccion(resultado.codigo ?? 'desconocido', fecha);
        setErrorCierre({
          titulo: guia.accion,
          mensaje: resultado.error,
          etiquetaCerrar: 'Volver a revisar',
          acciones: [{
            etiqueta: guia.accion,
            alElegir: () => {
              setMensaje(null);
              if (guia.campo) {
                window.requestAnimationFrame(() => {
                  document.querySelector<HTMLElement>(`[data-testid="${guia.campo}"]`)?.focus();
                });
              }
            },
          }],
        });
      }
      setMensajeJustificacion(null);
      return;
    }
    if (resultado.exito) {
      setHoraFinVisible(false);
      setHoraFinValor('');
      setHoraFinTocada(false);
      setHoraFinEditada(false);
      setFechaFinValor('');
      setDetalleDemora('');
      setMotivoExcesoConfirmado(false);
      setMotivoModalAbierto(false);
      setErrorCierreEstimado(null);
      setNotas('');
      setMotivoConsumo('');
      // Punto 11: el cierre ya se registró; el formulario se repliega solo para
      // no dejar al operador con la captura abierta y el botón "Cerrar" a mano.
      setCierreAbierto(false);
      // C17: el consumo de piezas del proceso anterior se registra después del
      // cierre para actualizar el inventario de piezas disponibles. Sin piezas
      // consumidas no hay nada que registrar (ni motivo que exigir).
      if (incluirConsumoPiezas && usadaConsumoPiezas + merma > 0) {
        const consumoPiezas = await registrarConsumoPiezasAccion({
          sesionId: proceso.sesionActiva.id,
          cantidadUsada: usadaConsumoPiezas,
          cantidadMerma: merma,
          motivo: motivoConsumo.trim(),
        });
        setMensajeConsumoPiezas(
          consumoPiezas.exito
            ? {
                tipo: 'ok',
                texto: [
                  `Piezas consumidas: ${formatearNumero(usadaConsumoPiezas, 0)}`,
                  ...(merma > 0 ? [`merma: ${formatearNumero(merma, 0)}`] : []),
                ].join(' · ') + '.',
              }
            : {
                texto: `La sesión cerró, pero el consumo de piezas falló: ${consumoPiezas.error}`,
                tipo: 'error',
              },
        );
        if (!consumoPiezas.exito) {
          setErrorCierre({
            titulo: 'La sesión cerró, pero faltó registrar el consumo de piezas',
            mensaje: `${consumoPiezas.error} Corrige el consumo desde la ficha para no descontar de más del proceso anterior.`,
          });
        }
      }
      if (incluirConsumo && materialSeleccionado && resultado.datos) {
        setResumenCierre({
          material: materialSeleccionado,
          cantidadUsada: usada,
          cantidadMerma: merma,
          notas: notas.trim() || null,
          resultado: resultado.datos,
        });
      }
      // El operador cierra el proceso y, si lo decide, deja la inspección de
      // cierre en el mismo paso; el panel de administración solo la consulta.
      if (estadoDestino === 'finalizada' && registrarInspeccionCierre) {
        const recuperables = Number(recuperablesCierre) || 0;
        const scrap = Number(scrapCierre) || 0;
        const piezasInspeccion = piezasPrincipal;
        const inspeccion = await registrarInspeccionAccion({
          ordenId: proceso.ordenId,
          corridaId: proceso.sesionActiva?.corridaId ?? null,
          partidaId: proceso.partidaId,
          codigoItem: proceso.codigoPieza,
          tipo: 'CIERRE',
          resultado: resultadoInspeccionCierre,
          cantidadInspeccionada: piezasInspeccion,
          cantidadOk: Math.max(piezasInspeccion - recuperables - scrap, 0),
          cantidadNok: recuperables + scrap,
          cantidadRetrabajo: recuperables,
          cantidadScrap: scrap,
          sesionId: proceso.sesionActiva.id,
          ...(observacionesCierre.trim() ? { observaciones: observacionesCierre.trim() } : {}),
        });
        setMensajeInspeccionCierre(
          inspeccion.exito
            ? { tipo: 'ok', texto: 'Inspección de cierre registrada.' }
            : { tipo: 'error', texto: `La sesión cerró, pero la inspección falló: ${inspeccion.error}` },
        );
      }

      // C13.2: el retrabajo se registra al cerrar. Si falla, la sesión ya cerró
      // y el mensaje lo indica; no se repite si el formulario se reenvía.
      if (registrarRetrabajo && !retrabajoRegistrado) {
        if (!solicitudRetrabajo.current) solicitudRetrabajo.current = crypto.randomUUID();
        const retrabajo = await registrarRetrabajoAccion({
          sesionId: proceso.sesionActiva.id,
          materialId: retrabajoMaterialId || materialId,
          cantidadUsada: Number(retrabajoUsado),
          cantidadScrap: Number(retrabajoMerma),
          minutos: Number(retrabajoMinutos),
          causa: retrabajoCausa,
          motivo: retrabajoMotivo.trim(),
          resultado: retrabajoResultado,
          solicitudId: solicitudRetrabajo.current,
          ...(retrabajoNotas.trim() ? { notas: retrabajoNotas.trim() } : {}),
        });
        setMensajeRetrabajo(
          retrabajo.exito
            ? { tipo: 'ok', texto: 'Retrabajo registrado con su material y tiempo.' }
            : { tipo: 'error', texto: `La sesión cerró, pero el retrabajo falló: ${retrabajo.error}` },
        );
        if (retrabajo.exito) {
          setRetrabajoRegistrado(true);
          solicitudRetrabajo.current = null;
        }
      }

      // C13.3: descuenta el material del cliente (sin inventario ni costo).
      if (consumoCliente && !consumoClienteRegistrado) {
        if (!solicitudConsumoCliente.current) solicitudConsumoCliente.current = crypto.randomUUID();
        const consumo = await registrarConsumoMaterialClienteAccion({
          sesionId: proceso.sesionActiva.id,
          materialId: consumoClienteMaterialId,
          cantidadUsada: Number(consumoClienteUsado),
          cantidadScrap: Number(consumoClienteMerma),
          solicitudId: solicitudConsumoCliente.current,
        });
        setMensajeConsumoCliente(
          consumo.exito
            ? {
                tipo: 'ok',
                texto: `Material del cliente registrado. Saldo: ${formatearNumero(consumo.datos?.saldo ?? 0, 3)}.`,
              }
            : {
                tipo: 'error',
                texto: `La sesión cerró, pero el consumo del cliente falló: ${consumo.error}`,
              },
        );
        if (consumo.exito) {
          setConsumoClienteRegistrado(true);
          solicitudConsumoCliente.current = null;
        }
      }
    }
  }

  async function justificarHorasExtra(): Promise<void> {
    if (!proceso?.sesionActiva || procesandoJustificacion) return;
    if (motivoJustificacion.trim().length < 10) {
      setMensajeJustificacion({
        tipo: 'error',
        texto: 'Escribe una justificación de al menos 10 caracteres.',
      });
      return;
    }
    setProcesandoJustificacion(true);
    setMensajeJustificacion(null);
    try {
      const respuesta = await justificarHorasExtraAccion({
        sesionId: proceso.sesionActiva.id,
        motivo: motivoJustificacion.trim(),
      });
      if (!respuesta.exito) {
        setMensajeJustificacion({ tipo: 'error', texto: respuesta.error });
        return;
      }
      setMensajeJustificacion({
        tipo: 'ok',
        texto: 'Horas extra justificadas. Cerrando la sesión…',
      });
      setJustificacionAbierta(false);
      await ejecutarCierre();
    } catch {
      setMensajeJustificacion({
        tipo: 'error',
        texto: 'No se pudo registrar la justificación. Vuelve a intentarlo.',
      });
    } finally {
      setProcesandoJustificacion(false);
    }
  }

  async function solicitarAprobacionHorasExtra(): Promise<void> {
    if (!proceso?.sesionActiva || procesandoJustificacion) return;
    setProcesandoJustificacion(true);
    setMensajeJustificacion(null);
    try {
      const solicitud = await solicitarHorasExtraAccion({ sesionId: proceso.sesionActiva.id });
      if (!solicitud.exito) {
        setMensajeJustificacion({ tipo: 'error', texto: solicitud.error });
        return;
      }
      setMensaje({
        exito: false,
        codigo: 'horas_extra_solicitud_pendiente',
        error: `Solicitud de horas extra enviada (${formatearNumero(solicitud.datos?.horasAutorizadas ?? 0, 2)} h). Un responsable debe aprobarla antes de cerrar.`,
      });
    } catch {
      setMensajeJustificacion({
        tipo: 'error',
        texto: 'No se pudo enviar la solicitud. Vuelve a intentarlo.',
      });
    } finally {
      setProcesandoJustificacion(false);
    }
  }

  function cerrar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    void ejecutarCierre();
  }

  async function liberarPrimeraPieza(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    if (!proceso || procesandoPrimeraPieza) return;
    setProcesandoPrimeraPieza(true);
    setMensajePrimeraPieza(null);
    try {
      const aprobada = resultadoPrimeraPieza === 'APROBADA';
      const respuesta = await registrarInspeccionAccion({
        ordenId: proceso.ordenId,
        corridaId: corridaAvance ?? proceso.sesionActiva?.corridaId ?? null,
        partidaId: itemPrimeraPieza || proceso.partidaId,
        codigoItem: itemsCorrida.find((item) => item.partidaId === itemPrimeraPieza)?.codigoPieza
          ?? proceso.codigoPieza,
        tipo: 'PRIMERA_PIEZA',
        resultado: resultadoPrimeraPieza,
        cantidadInspeccionada: 1,
        cantidadOk: aprobada ? 1 : 0,
        cantidadNok: aprobada ? 0 : 1,
        cantidadRetrabajo: 0,
        ...(observacionesPrimeraPieza.trim()
          ? { observaciones: observacionesPrimeraPieza.trim() }
          : {}),
      });
      if (!respuesta.exito) {
        setMensajePrimeraPieza({ tipo: 'error', texto: respuesta.error });
        return;
      }
      setMensajePrimeraPieza({
        tipo: 'ok',
        texto: aprobada
          ? (corridaAvance ? 'Primera pieza aprobada. Vuelve a guardar el avance.'
            : 'Primera pieza liberada. Ya puedes finalizar la sesión sin salir de este proceso.')
          : 'Primera pieza rechazada. Corrige la pieza y vuelve a liberarla antes de declarar producción.',
      });
      setPrimeraPiezaAbierta(false);
      // Si veníamos del error de cierre, reintenta solo para no obligar al
      // operador a repetir el formulario que ya llenó.
      if (aprobada && reintentarCierreTrasPrimeraPieza) {
        setReintentarCierreTrasPrimeraPieza(false);
        await ejecutarCierre();
      }
    } catch {
      setMensajePrimeraPieza({
        tipo: 'error',
        texto: 'No se pudo registrar la primera pieza. Revisa la corrida y vuelve a intentarlo.',
      });
    } finally {
      setProcesandoPrimeraPieza(false);
    }
  }

  async function abrirArchivo(archivoId: string): Promise<void> {
    if (!proceso || archivoAbriendo !== null) return;
    setArchivoAbriendo(archivoId);
    setErrorArchivo(null);
    try {
      const respuesta = await obtenerUrlArchivoPisoAccion({
        ordenId: proceso.ordenId,
        archivoId,
      });
      if (!respuesta.exito) {
        setErrorArchivo(respuesta.error);
        return;
      }
      // La URL firmada dura cinco minutos y no se conserva en el estado.
      // Se abre en la pestaña actual para evitar el bloqueo de ventanas emergentes.
      if (!respuesta.datos?.url) {
        setMensaje({
          exito: false,
          error: 'No se pudo obtener el enlace de descarga del archivo.',
        });
        return;
      }

      window.location.assign(respuesta.datos.url);
    } catch {
      setErrorArchivo('No se pudo abrir el archivo. Intenta de nuevo.');
    } finally {
      setArchivoAbriendo(null);
    }
  }

  const contenido = (
    <div className="flex flex-col gap-4">
      <header className="space-y-1">
        {presentacion === 'dialogo' ? (
          <>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm text-texto-secundario">{proceso.folioOrden}</span>
              <span>{proceso.codigoPieza}</span>
              <Badge variante={proceso.urgencia === 'vencida' || proceso.urgencia === 'urgente' ? 'peligro' : proceso.urgencia === 'proxima' ? 'alerta' : 'neutro'}>
                {textoCompromiso(proceso.fechaCompromiso, hoy)}
              </Badge>
              {proceso.prioridad !== 'normal' ? (
                <Badge variante="alerta">Prioridad {proceso.prioridad}</Badge>
              ) : null}
            </DialogTitle>
            <DialogDescription>
              {proceso.clienteNombre} · {proceso.descripcion ?? 'Sin descripción de pieza'}
            </DialogDescription>
          </>
        ) : (
          <>
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-texto-primario">
              <span className="font-mono text-sm text-texto-secundario">{proceso.folioOrden}</span>
              <span>{proceso.codigoPieza}</span>
              <Badge variante={proceso.urgencia === 'vencida' || proceso.urgencia === 'urgente' ? 'peligro' : proceso.urgencia === 'proxima' ? 'alerta' : 'neutro'}>
                {textoCompromiso(proceso.fechaCompromiso, hoy)}
              </Badge>
              {proceso.prioridad !== 'normal' ? (
                <Badge variante="alerta">Prioridad {proceso.prioridad}</Badge>
              ) : null}
            </h2>
            <p className="text-sm text-texto-secundario">
              {proceso.clienteNombre} · {proceso.descripcion ?? 'Sin descripción de pieza'}
            </p>
          </>
        )}
      </header>

      {proceso.notas ? (
        <p className="rounded-md bg-superficie-2 p-3 text-sm text-texto-secundario">
          <span className="font-semibold text-texto-primario">Notas de la orden: </span>
          {proceso.notas}
        </p>
      ) : null}

      <section
        aria-label="Datos de la operación"
        className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie-2/60 p-3"
        data-testid="resumen-orden-operador"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-texto-primario">
              Esta operación: {proceso.secuencia}. {nombreVisibleProceso(proceso.procesoNombre)}
            </h3>
            <p className="text-xs text-texto-secundario">{proceso.areaNombre}</p>
          </div>
          <Badge variante={proceso.columna === 'lista' ? 'exito' : proceso.columna === 'pausada' ? 'alerta' : 'info'}>
            {ETIQUETAS_COLUMNA[proceso.columna]}
          </Badge>
        </div>

        <div>
          <p className="text-[11px] uppercase tracking-wide text-texto-tenue">Ruta de fabricación</p>
          <p className="mt-1 flex flex-wrap items-center gap-1 text-sm font-medium text-texto-primario">
            {(proceso.procesosRuteo.length > 0
              ? proceso.procesosRuteo
              : [{
                id: proceso.metaProcesoId ?? `${proceso.partidaId}:sin-proceso`,
                secuencia: proceso.secuencia,
                nombre: proceso.procesoNombre,
                hechoPiezas: proceso.hechoPiezas,
                metaPiezas: proceso.metaPiezas,
              }]
            ).map((paso, indice) => {
              const actual = paso.id === proceso.metaProcesoId
                || (proceso.metaProcesoId === null && paso.id === `${proceso.partidaId}:sin-proceso`);
              return (
                <span key={paso.id}>
                  {indice > 0 ? <span className="mx-1 text-texto-tenue">→</span> : null}
                  <span className={actual ? 'font-semibold text-acento-texto' : undefined}>
                    {indice + 1}. {paso.nombre}
                  </span>
                </span>
              );
            })}
          </p>
        </div>

        {proceso.corridaReferencia ? (
          <p
            className="rounded-md bg-superficie px-3 py-2 text-xs text-texto-secundario"
            data-testid={`corrida-operacion-${proceso.id}`}
          >
            {proceso.corridaReferencia.estado === 'COMPLETADA' ? 'Trabajado en' : 'En'}
            {' '}
            {referenciaEsLote(proceso.corridaReferencia) ? 'lote' : 'corrida'}
            {' '}
            <strong className="font-mono text-texto-primario">{proceso.corridaReferencia.codigo}</strong>
            {' · '}la pieza conserva su avance y su flujo normal.
          </p>
        ) : null}
        {proceso.piezasDisponibles !== null && proceso.piezasDisponibles > 0 ? (
          <p
            className="rounded-md bg-acento-suave px-3 py-2 text-sm text-acento-texto"
            data-testid="aviso-piezas-disponibles"
          >
            <strong className="tabular-nums">{formatearNumero(proceso.piezasDisponibles, 0)}</strong>
            {' disponibles para '}{verboProceso(proceso.procesoNombre, proceso.areaMacro)}
            {proceso.procesoPrevioNombre ? `, listas desde ${proceso.procesoPrevioNombre}` : ''}.
          </p>
        ) : null}
        {sugerenciaLote && onCrearLote && !soloDetalle ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-acento/40 bg-acento-suave p-2"
            data-testid={`sugerencia-lote-detalle-${sugerenciaLote.clave}`}
          >
            <p className="min-w-0 flex-1 text-xs text-texto-primario">{sugerenciaLote.mensaje}</p>
            <Button
              type="button"
              tamano="sm"
              disabled={creandoLote || procesando}
              onClick={() => void onCrearLote(sugerenciaLote)}
              data-testid={`crear-lote-detalle-${sugerenciaLote.clave}`}
            >
              {creandoLote ? 'Creando…' : 'Crear Lote'}
            </Button>
          </div>
        ) : null}
        {motivoSinLote && !soloDetalle && !sugerenciaLote ? (
          <p
            className="rounded-md bg-superficie px-3 py-2 text-xs text-texto-secundario"
            data-testid="motivo-sin-lote"
          >
            {motivoSinLote}
          </p>
        ) : null}
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Dato etiqueta="Estado" valor={etiquetaEstadoOrden(proceso.estadoOrden)} />
          <Dato etiqueta="Fecha entrega" valor={etiquetaDiaLargo(proceso.fechaCompromiso)} />
          <Dato
            etiqueta="Planeado"
            valor={proceso.programacion ? etiquetaDiaLargo(proceso.programacion.fecha) : 'Sin programar'}
          />
          <Dato etiqueta="Horas estimadas" valor={horasLegibles(proceso.horasEstimadas)} />
          <Dato
            etiqueta="Meta"
            valor={`${formatearNumero(proceso.hechoPiezas, 0)}/${formatearNumero(proceso.metaPiezas, 0)} ${proceso.unidadMedida}`}
          />
          <Dato etiqueta="Pendiente" valor={`${formatearNumero(proceso.pendientePiezas, 0)} ${proceso.unidadMedida}`} />
          <Dato
            etiqueta="Programación"
            valor={proceso.programacion
              ? `${turnoLegible(proceso.programacion.turno)} · ${
                [proceso.programacion.recursoCodigo, proceso.programacion.recursoNombre]
                  .filter(Boolean)
                  .join(' · ') || 'recurso'
              }`
              : 'Sin programar'}
          />
          <Dato
            etiqueta="Material"
            valor={proceso.material
              ? `${proceso.material.codigo} · ${proceso.material.nombre}`
              : 'Sin material registrado'}
          />
          <Dato
            etiqueta="Medidas"
            valor={proceso.material?.anchoMm && proceso.material.largoMm
              ? `${formatearNumero(proceso.material.anchoMm, 0)} × ${formatearNumero(proceso.material.largoMm, 0)} mm`
              : '—'}
          />
          <Dato
            etiqueta="Cantidad"
            valor={`${formatearNumero(proceso.cantidadSolicitada, 0)} ${proceso.unidadMedida}`}
          />
          {proceso.piezasDisponibles !== null && proceso.piezasDisponibles <= 0 ? (
            <Dato
              etiqueta="Piezas disponibles"
              valor={`0 ${proceso.unidadMedida}${proceso.procesoPrevioNombre ? ` · de ${proceso.procesoPrevioNombre}` : ''}`}
            />
          ) : null}
          {proceso.esExterno ? <Dato etiqueta="Externo" valor={proceso.proveedorExterno ?? 'Sí'} /> : null}
        </dl>
        {proceso.sesionActiva ? (
          <div
            className="flex flex-wrap items-center gap-2 rounded-md border border-borde bg-superficie px-3 py-2 text-sm"
            data-testid="sesion-en-curso-detalle"
          >
            <span
              className="font-medium text-texto-primario"
              data-testid="tiempo-acumulado-detalle"
            >
              Tiempo del proceso: {tiempoAcumuladoLegible(proceso.horasAcumuladas ?? 0)}
            </span>
            <span className="text-texto-tenue">Bloque actual</span>
            <ContadorSesionVivo
              fechaInicio={proceso.sesionActiva.fechaInicio}
              limiteHoras={proceso.horasEstimadas}
              testId="contador-sesion-detalle"
            />
            <span className="text-texto-secundario">
              Sesión iniciada {etiquetaFechaHoraNegocio(proceso.sesionActiva.fechaInicio)} (hora del taller)
            </span>
            <span className="text-xs text-texto-tenue">
              Si ya se superó el estimado, cierra la sesión igual: se registra el tiempo real.
            </span>
          </div>
        ) : null}
        <div className="grid gap-1">
          <p className="text-xs uppercase tracking-wide text-texto-tenue">Avance del proceso</p>
          <BarraProgreso valor={proceso.porcentaje} tono={proceso.columna === 'lista' ? 'exito' : 'acento'} mostrarPorcentaje etiqueta="Avance del proceso" />
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <section aria-label="Archivos de la orden" className="rounded-lg border border-borde p-3">
          <h3 className="mb-2 text-sm font-semibold text-texto-primario">
            Planos y archivos ({proceso.archivos.length})
          </h3>
          {proceso.archivos.length === 0 ? (
            <p className="text-sm text-texto-secundario">Sin archivos vigentes en la orden.</p>
          ) : (
            <ul className="grid max-h-40 gap-1 overflow-y-auto pr-1 text-sm">
              {proceso.archivos.map((archivo) => (
                <li key={archivo.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate" title={archivo.nombre}>{archivo.nombre}</span>
                  <span className="shrink-0 text-xs text-texto-tenue">{tamanoLegible(archivo.tamanoBytes)}</span>
                  <button
                    type="button"
                    onClick={() => void abrirArchivo(archivo.id)}
                    disabled={archivoAbriendo !== null}
                    className="shrink-0 text-xs font-semibold text-acento-texto underline-offset-2 hover:underline disabled:opacity-50"
                    aria-label={`Abrir o descargar ${archivo.nombre}`}
                  >
                    {archivoAbriendo === archivo.id ? 'Abriendo…' : 'Ver / Descargar'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {errorArchivo ? (
            <p role="alert" className="mt-2 text-xs text-peligro-texto">{errorArchivo}</p>
          ) : null}
          {abrirHoja ? (
            <Link
              href={`/produccion-piso/hoja/${proceso.ordenId}`}
              className="mt-2 inline-flex text-sm font-semibold text-acento-texto underline-offset-2 hover:underline"
              data-testid="abrir-hoja-detalle"
            >
              Abrir hoja de trabajo
            </Link>
          ) : null}
        </section>

        {proceso.comentariosOrden.length > 0 ? (
          <section aria-label="Comentarios de la orden" className="rounded-lg border border-borde p-3" data-testid="comentarios-orden-operador">
            <h3 className="mb-2 text-sm font-semibold text-texto-primario">
              Comentarios de la orden ({proceso.comentariosOrden.length})
            </h3>
            <ul className="grid max-h-48 gap-2 overflow-y-auto pr-1">
              {proceso.comentariosOrden.map((comentario) => (
                <li key={comentario.id} className="rounded-md bg-superficie-2 p-2 text-sm">
                  <p className="whitespace-pre-line break-words text-texto-primario">{comentario.contenido}</p>
                  <p className="mt-1 text-xs text-texto-tenue">
                    {comentario.autorNombre} · {formatearFecha(comentario.creadoEn)} {formatearHora(comentario.creadoEn)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

        <section aria-label="Historial de sesiones" className="rounded-lg border border-borde p-3">
          <details>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-sm font-semibold text-texto-primario marker:content-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40">
              <span>Sesiones registradas ({proceso.sesiones.length})</span>
              {proceso.sesionActiva ? <Badge variante="exito">sesión activa</Badge> : null}
            </summary>
            <div className="mt-3">
              {proceso.sesiones.length === 0 ? (
                <p className="text-sm text-texto-secundario">Aún no hay sesiones para este proceso.</p>
              ) : (
                <ul className="grid max-h-44 gap-2 overflow-y-auto pr-1 text-sm">
                  {proceso.sesiones.map((sesion) => (
                    <li key={sesion.id} className="rounded-md bg-superficie-2/60 p-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{sesion.operadorNombre}</span>
                        <Badge variante={sesion.estadoSesion === 'activa' ? 'exito' : sesion.estadoSesion === 'pausada' ? 'alerta' : 'neutro'}>
                          {etiquetaEstado(sesion.estadoSesion)}
                        </Badge>
                      </div>
                      <p className="text-xs text-texto-secundario">
                        {etiquetaFechaHoraNegocio(sesion.fechaInicio)} → {sesion.fechaFin
                          ? etiquetaFechaHoraNegocio(sesion.fechaFin)
                          : 'sin cierre'}
                        {' . '}{formatearNumero(sesion.piezasProducidas, 0)} piezas
                        {' . '}{horasLegibles(sesion.horasNetas)} netas
                      </p>
                      {sesion.motivoPausa ? (
                        <p className="text-xs text-advertencia-texto">
                          Motivo: {nombreMotivoPausa(sesion.motivoPausa, motivosPausa)}
                        </p>
                      ) : null}
                      {sesion.notas ? (
                        <p className="whitespace-pre-wrap text-xs text-texto-secundario">{sesion.notas}</p>
                      ) : null}
                      {sesion.estadoSesion === 'pausada' && (sesion.sesionInvalida || sesion.pendienteActualizacionAvance || (haySesionPausada && proceso.ultimaSesion?.id === sesion.id)) ? (
                        sesion.sesionInvalida ? (
                          <Badge variante="neutro" data-testid={`sesion-invalida-${sesion.id}`}>No válida</Badge>
                        ) : (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="text-xs text-texto-secundario">
                              {sesion.pendienteActualizacionAvance
                                ? 'Pausa automática: declara piezas y tiempo real.'
                                : 'Pausa registrada: puedes actualizar su estado.'}
                            </span>
                            {!soloDetalle ? (
                              <button
                                type="button"
                                className="text-xs text-acento-texto underline underline-offset-2"
                                onClick={() => {
                                  setSesionCorreccionId(sesion.id);
                                  setAvancePiezas(String(sesion.piezasProducidas));
                                  fijarHorasAvance(horasInicialesAvance(sesion));
                                  setCorregirAvanceManual(true);
                                }}
                                data-testid={`actualizar-estado-${sesion.id}`}
                              >
                                Actualizar estado
                              </button>
                            ) : null}
                          </div>
                        )
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </section>

        <section aria-label="Consumo acumulado de materiales de la partida" className="rounded-lg border border-borde p-3">
          <details>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-sm font-semibold text-texto-primario marker:content-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40">
              <span>Consumo acumulado de materiales ({consumosDePartida.length})</span>
            </summary>
            <div className="mt-3">
              <p className="text-xs text-texto-secundario">
                Cantidades registradas para toda la partida, no exclusivamente para este proceso.
              </p>
              {consumosDePartida.length === 0 ? (
                <p className="mt-2 text-sm text-texto-secundario">
                  Todavía no se registraron consumos para esta partida.
                </p>
              ) : (
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {consumosDePartida.map((consumo) => {
                    const material = materiales.find((item) => item.id === consumo.materialId);
                    const unidad = material?.unidadBase ?? '';
                    return (
                      <div
                        key={`${consumo.partidaId}-${consumo.materialId}`}
                        className="rounded-md bg-superficie-2/60 p-2"
                      >
                        <dt className="text-xs text-texto-secundario">
                          {material
                            ? `${material.codigo} · ${material.nombre}`
                            : `Material ${consumo.materialId}`}
                        </dt>
                        <dd className="mt-1 text-sm tabular-nums text-texto-primario">
                          Usado: {formatearNumero(consumo.cantidadUsada, 3)} {unidad}
                          {' · '}Merma: {formatearNumero(consumo.cantidadScrap, 3)} {unidad}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
            </div>
          </details>
        </section>

        {proceso.avisoSupervision ? (
          <p
            role="status"
            data-testid={`aviso-supervision-${proceso.id}`}
            className="rounded-md bg-acento-suave p-3 text-sm text-acento-texto"
          >
            {mensajeAvisoSupervision(proceso.avisoSupervision)}
          </p>
        ) : null}

        {proceso.ultimaSesion?.motivoExceso ? (
          <p
            role="status"
            data-testid="aviso-motivo-demora"
            className="rounded-md bg-superficie-2 p-3 text-xs text-texto-secundario"
          >
            Demora registrada: {proceso.ultimaSesion.motivoExceso === 'OLVIDE_CERRAR'
              ? 'olvidó cerrar la sesión'
              : proceso.ultimaSesion.motivoExcesoDetalle}.
            {' '}{proceso.ultimaSesion.motivoExcesoDetalle ?? ''}
          </p>
        ) : null}

        {procesoAjeno ? (
          <p
            role="status"
            data-testid="aviso-proceso-tomado"
            className="rounded-md bg-advertencia-suave p-3 text-sm text-advertencia-texto"
          >
            Este proceso lo tiene {proceso.nombreReclamante ?? 'otro operador'}. Puedes consultar
            los detalles, pero solo quien lo reclamó puede registrar avance, iniciar, reanudar o
            cerrar.
          </p>
        ) : soloLectura ? (
          <p className="rounded-md bg-advertencia-suave p-3 text-sm text-advertencia-texto">
            Vista de solo lectura: no puedes reclamar, iniciar ni cerrar procesos.
          </p>
        ) : null}

        {mensaje && mensaje.exito ? (
          <p role="status" className="text-sm text-exito-texto">
            Acción registrada. Actualizando el tablero…
          </p>
        ) : null}

        {mensaje && !mensaje.exito
          && mensaje.codigo !== 'primera_pieza_pendiente'
          && mensaje.codigo !== 'horas_extra_sin_autorizacion' ? (
          <p role="alert" className="text-sm text-peligro-texto">
            {mensaje.error}
          </p>
        ) : null}

        {mensajeConsumoPiezas ? (
          <p
            role={mensajeConsumoPiezas.tipo === 'error' ? 'alert' : 'status'}
            className={mensajeConsumoPiezas.tipo === 'error'
              ? 'text-sm text-peligro-texto'
              : 'text-sm text-exito-texto'}
          >
            {mensajeConsumoPiezas.texto}
          </p>
        ) : null}

        {errorHorasExtra ? (
          <section
            aria-label="Horas extra por justificar"
            data-testid="horas-extra-cierre"
            className="grid gap-3 rounded-lg border border-advertencia/60 bg-advertencia-suave p-3"
          >
            <div>
              <p className="text-sm font-semibold text-advertencia-texto">
                El día ya acumuló más de la jornada
              </p>
              <p className="text-xs text-texto-secundario">
                La jornada son {HORAS_JORNADA_PREDETERMINADA} h netas y suma todas tus sesiones de
                hoy (la comida de 12 a 13 no se cuenta). Si el trabajo fue real, escribe el motivo y
                el cierre continúa solo. Si terminaste antes y la sesión quedó abierta por olvido,
                corrige la hora real.
              </p>
            </div>
            {mensajeJustificacion ? (
              <p
                role={mensajeJustificacion.tipo === 'error' ? 'alert' : 'status'}
                className={mensajeJustificacion.tipo === 'error'
                  ? 'text-sm text-peligro-texto'
                  : 'text-sm text-exito-texto'}
              >
                {mensajeJustificacion.texto}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                tamano="sm"
                variante="primario"
                disabled={procesandoJustificacion}
                onClick={() => setJustificacionAbierta((valor) => !valor)}
                data-testid="justificar-horas-extra"
              >
                Justificar horas extra
              </Button>
              <Button
                type="button"
                tamano="sm"
                variante="secundario"
                onClick={() => {
                  corregirHoraReal();
                  setCierreAbierto(true);
                  window.setTimeout(() => {
                    const campo = document.getElementById('hora-fin-cierre');
                    if (campo instanceof HTMLInputElement) {
                      campo.focus();
                      campo.scrollIntoView({ block: 'center' });
                    }
                  }, 350);
                }}
                data-testid="corregir-hora-fin"
              >
                Corregir hora real
              </Button>
              <Button
                type="button"
                tamano="sm"
                variante="contorno"
                disabled={procesandoJustificacion}
                onClick={() => void solicitarAprobacionHorasExtra()}
                data-testid="solicitar-horas-extra"
              >
                Pedir aprobación
              </Button>
            </div>
            {justificacionAbierta ? (
              <div className="grid gap-2">
                <label className={CLASE_ETIQUETA}>
                  Motivo de las horas extra
                  <Textarea
                    maxLength={270}
                    value={motivoJustificacion}
                    onChange={(evento) => setMotivoJustificacion(evento.target.value)}
                    placeholder="Explica por qué la sesión siguió abierta más allá de la jornada"
                    data-testid="motivo-justificacion-horas-extra"
                  />
                  <span className="text-xs font-normal text-texto-tenue">
                    Mínimo 10 caracteres. El motivo se guarda junto con las horas excedidas.
                  </span>
                </label>
                <Button
                  type="button"
                  tamano="sm"
                  disabled={procesandoJustificacion || motivoJustificacion.trim().length < 10}
                  onClick={() => void justificarHorasExtra()}
                  data-testid="confirmar-justificacion-horas-extra"
                >
                  {procesandoJustificacion ? 'Registrando…' : 'Justificar y finalizar'}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {sesionPausada ? (
          <section
            aria-label="Sesión pausada"
            data-testid="pausa-sesion-detalle"
            className="grid gap-1 rounded-lg border border-advertencia/50 bg-advertencia-suave p-3 text-sm"
          >
            <p className="font-semibold text-advertencia-texto">
              Sesión pausada:{' '}
              {nombreMotivoPausa(sesionPausada.motivoPausa, motivosPausa) ?? 'sin motivo registrado'}
            </p>
            <p className="text-xs text-texto-secundario">
              {sesionPausada.operadorNombre}
              {' · '}{etiquetaFechaHoraNegocio(sesionPausada.fechaInicio)} → {sesionPausada.fechaFin
                ? etiquetaFechaHoraNegocio(sesionPausada.fechaFin)
                : 'sin cierre'}
              {' · '}{horasLegibles(sesionPausada.horasNetas)} netas
            </p>
            <p
              className="text-xs text-texto-secundario"
              data-testid="duracion-bloque-pausa"
            >
              Este bloque de pausa duró {duracionLegible(horasBloquePausa(sesionPausada) ?? 0)}.
              El tiempo real que declares al actualizar el avance no puede ser mayor.
            </p>
            {avisoComidaPausa ? (
              <p
                className="rounded-md border border-advertencia/50 bg-superficie p-2 text-xs text-advertencia-texto"
                data-testid="aviso-comida-sin-horas"
              >
                {avisoComidaPausa}
              </p>
            ) : null}
            {sesionPausada.motivoPausaNota ? (
              <p className="text-xs text-texto-secundario">{sesionPausada.motivoPausaNota}</p>
            ) : null}
            {procesoAjeno ? (
              <p className="text-xs text-texto-secundario" data-testid="aviso-pausa-proceso-ajeno">
                Solo quien tiene el proceso ({proceso.nombreReclamante ?? 'otro operador'}) puede
                declarar el avance de esta pausa, reanudarla o cerrarla.
              </p>
            ) : proceso.pendienteActualizacionAvance ? (
              <p className="text-xs text-peligro-texto" data-testid="aviso-avance-pendiente">
                La jornada se cumplió antes de que declararas el avance. Declara las piezas
                producidas y las horas que faltaron para la pausa: con eso se calcula la hora
                real de término y se corrige el tiempo. No puedes continuar hasta hacerlo.
              </p>
            ) : proceso.procesoCompleto ? (
              <p className="text-xs text-advertencia-texto">
                La operación ya está completa. Registra el consumo pendiente para cerrar la pausa.
              </p>
            ) : sinPiezasParaReanudar ? (
              <p className="text-xs text-texto-secundario" data-testid="aviso-sin-piezas-reanudar">
                Todavía no hay piezas de {nombreProcesoPrevio}: espera a que libere más piezas para
                reanudar. Mientras tanto puedes cerrar esta pausa sin producir.
              </p>
            ) : esperaPlaneacion ? (
              <p className="text-xs text-advertencia-texto">
                Espera la aprobación de Planeación. Puedes registrar el avance mientras tanto.
              </p>
            ) : proceso.puedeReanudar ? (
              <p className="text-xs text-advertencia-texto">
                Puedes retomarla con «Continuar sesión pausada»; el avance y las horas
                registradas se conservan.
              </p>
            ) : (
              <p className="text-xs text-texto-secundario">
                Este periodo ya está cerrado en el tiempo: conserva sus horas y su motivo.
                No requiere cierre y no se modifica al cerrar otra sesión.
              </p>
            )}
          </section>
        ) : null}

        {!soloDetalle && primeraPiezaPendiente ? (
          <section
            aria-label="Primera pieza pendiente"
            data-testid="alerta-primera-pieza"
            className="flex flex-col gap-2 rounded-lg border border-advertencia/50 bg-advertencia-suave p-3"
          >
            <p className="text-sm font-semibold text-advertencia-texto">
              Antes de cerrar: libera la primera pieza
            </p>
            <p className="text-xs text-texto-secundario">
              Sin la revisión de la primera pieza el cierre se bloquea. Puedes hacerlo ahora, sin
              capturar el formulario de cierre.
            </p>
            <Button
              type="button"
              tamano="sm"
              className="self-start"
              onClick={() => {
                setMensajePrimeraPieza(null);
                setReintentarCierreTrasPrimeraPieza(false);
                abrirPrimeraPieza();
              }}
              data-testid="alerta-liberar-primera-pieza"
            >
              Liberar primera pieza
            </Button>
          </section>
        ) : null}

        {!soloDetalle ? (
          <section aria-label="Acciones del proceso" className="grid gap-3 rounded-lg border border-borde-fuerte p-3">
            {proceso.sesionActiva && proceso.loteId ? (
              <div className="grid gap-2 rounded-lg border border-acento/40 bg-acento/5 p-3" data-testid="aviso-cierre-por-lote">
                <p className="text-sm font-semibold text-texto-primario">
                  Este ítem se cierra junto con su lote
                </p>
                <p className="text-xs text-texto-secundario">
                  Forma parte{proceso.loteCodigo ? ` de la corrida ${proceso.loteCodigo}` : ' de una corrida compartida'}.
                  Las piezas, el tiempo, la primera pieza y el consumo de todos los ítems se
                  capturan en un solo formulario desde la ficha del lote.
                </p>
                {onIniciarCorridaLote ? (
                  <Button
                    type="button"
                    tamano="sm"
                    className="self-start"
                    disabled={procesando}
                    onClick={onIniciarCorridaLote}
                    data-testid="abrir-lote-para-cierre"
                  >
                    Abrir la ficha del lote
                  </Button>
                ) : null}
              </div>
            ) : proceso.sesionActiva ? (
              <form className="grid gap-3" onSubmit={cerrar}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40"
                  aria-expanded={cierreAbierto}
                  aria-controls="cierre-sesion-campos"
                  onClick={() => setCierreAbierto((valor) => !valor)}
                  data-testid="alternar-cierre-sesion"
                >
                  <span>
                    <span className="block text-sm font-semibold text-texto-primario">
                      Cerrar la sesión en marcha
                    </span>
                    <span className="block text-xs text-texto-secundario">
                      {cierreAbierto ? 'Oculta el formulario de cierre' : 'Toca para registrar el cierre'}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'text-texto-secundario transition-transform duration-300',
                      cierreAbierto && 'rotate-180',
                    )}
                  >
                    ▾
                  </span>
                </button>
                <div
                  id="cierre-sesion-campos"
                  aria-hidden={!cierreAbierto}
                  inert={!cierreAbierto}
                  className={cn(
                    'grid transition-all duration-300 ease-out',
                    cierreAbierto ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                  )}
                >
                  <div className="grid min-h-0 gap-3 overflow-clip">
                {proceso.sesiones.some((sesion) => sesion.estadoSesion === 'pausada') ? (
                  <p
                    data-testid="nota-pausas-independientes"
                    className="rounded-md bg-superficie-2 px-3 py-2 text-xs text-texto-secundario"
                  >
                    Este cierre solo afecta la sesión en marcha. Las sesiones pausadas conservan
                    sus horas y su motivo como historial independiente: no se cierran ni se
                    modifican desde aquí.
                  </p>
                ) : null}
                <details className="rounded-md bg-superficie-2 px-3 py-2">
                  <summary className="cursor-pointer list-none text-xs text-texto-secundario marker:content-none">
                    Jornada y horas de esta sesión
                  </summary>
                  <div className="mt-2 grid gap-1 text-xs text-texto-secundario">
                    <p>
                      La jornada es de {HORAS_JORNADA_PREDETERMINADA} h netas acumuladas del día
                      (la comida de 12 a 13 no se cuenta). {AYUDA_HORAS_EXTRA}
                    </p>
                    <p data-testid="horas-netas-operacion">
                      {horasNetasOperacion > 0
                        ? `Este proceso ya registró ${horasNetasOperacion.toFixed(2)} h netas en sesiones cerradas. `
                        : 'Este proceso aún no tiene horas netas cerradas. '}
                      Llevas {horasSesion.toFixed(1)} h de reloj en la sesión en marcha.
                    </p>
                  </div>
                </details>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1">
                    <label className={CLASE_ETIQUETA}>
                      {etiquetaPiezas}
                      <CampoEntero
                        valor={piezas}
                        onValorCambiar={(valor) => { setPiezas(valor); setMensaje(null); }}
                        required
                        data-testid="piezas-cierre"
                      />
                    </label>
                    <span className="text-xs font-normal text-texto-tenue">
                      {ayudaLimitePiezas(maximoPiezas)}
                    </span>
                  </div>
                  <label className={CLASE_ETIQUETA}>
                    Resultado
                    <Select
                      value={estadoDestino}
                      onChange={(evento) => setEstadoDestino(evento.target.value as 'pausada' | 'finalizada')}
                      data-testid="resultado-cierre"
                    >
                      <option value="finalizada">Finalizar sesión de trabajo</option>
                      <option value="pausada">Pausar sesión de trabajo</option>
                    </Select>
                  </label>
                  {estadoDestino === 'finalizada' ? (
                    <div
                      className="col-span-full grid gap-3 rounded-lg border border-borde p-3"
                      data-testid="cierre-estimado"
                    >
                      <p className="text-sm font-semibold" data-testid="resumen-cierre-estimado">
                        Inicio {ahoraHoraInputNegocio(new Date(proceso.sesionActiva.fechaInicio))}
                        {' · '}Estimado {horasLegibles(proceso.horasEstimadas)}
                      </p>
                      {campoHoraFinVisible ? (
                        <div className="grid gap-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          {requiereFechaFin ? (
                            <label className={CLASE_ETIQUETA}>
                              Fecha real de conclusión (hora del taller)
                              <Input
                                id="fecha-fin-cierre"
                                type="date"
                                value={fechaFinEfectiva}
                                min={fechaInicioTaller ?? undefined}
                                max={fechaHoyTaller}
                                required
                                onChange={(evento) => {
                                  setFechaFinValor(evento.target.value);
                                  setHoraFinEditada(true);
                                  setErrorCierreEstimado(null);
                                }}
                                data-testid="fecha-fin-cierre"
                              />
                            </label>
                          ) : null}
                          <label className={CLASE_ETIQUETA}>
                            Hora real de conclusión (hora del taller)
                            <Input
                              id="hora-fin-cierre"
                              type="time"
                              value={horaFinEfectiva}
                              required
                              onChange={(evento) => {
                                setHoraFinValor(evento.target.value);
                                setHoraFinTocada(true);
                                setHoraFinEditada(true);
                                setErrorCierreEstimado(null);
                              }}
                              data-testid="hora-fin-cierre"
                            />
                          </label>
                        </div>
                        <span
                          className="text-xs font-normal text-texto-secundario"
                          data-testid="fecha-fin-inferida"
                        >
                          {fechaFinResueltaTexto
                            ? `Se registrará el ${fechaFinResueltaTexto} (hora del taller).`
                            : 'La hora no cae dentro de la sesión: revisa la hora o usa «Usar ahora».'}
                        </span>
                        <span className="text-xs font-normal text-texto-tenue">
                          Inicio {ahoraHoraInputNegocio(new Date(proceso.sesionActiva.fechaInicio))}
                          {' → '}Estimado {horaFinSugeridaTexto}
                          {' → '}Ahora {horaActualTaller()}.{' '}
                          {requiereFechaFin
                            ? 'La sesión inició antes de ayer: ajusta la fecha y la hora reales de conclusión.'
                            : 'Si la operación terminó en un día anterior, escribe la hora real: el sistema ajusta el día.'}
                        </span>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-texto-secundario">
                              {horaFinTocada
                                ? 'Si terminaste antes, deja la hora real. Si no, vuelve al cierre automático.'
                                : 'El cierre usará la hora del servidor en el momento en que confirmes.'}
                            </p>
                            <Button
                              type="button"
                              tamano="sm"
                              variante="contorno"
                              onClick={usarHoraAhora}
                              data-testid="usar-hora-ahora"
                            >
                              Usar ahora
                            </Button>
                          </div>
                          {motivoExcesoRequerido ? (
                            <div className="grid gap-2">
                              <label className={CLASE_ETIQUETA}>
                                ¿Por qué se tardó más?
                                <Select
                                  id="motivo-exceso-cierre"
                                  value={opcionDemora}
                                  onChange={(evento) => {
                                    setOpcionDemora(evento.target.value as 'OLVIDE_CERRAR' | 'OTRO');
                                    setErrorCierreEstimado(null);
                                  }}
                                  data-testid="motivo-exceso-cierre"
                                >
                                  <option value="OLVIDE_CERRAR">Olvidé cerrar la sesión</option>
                                  <option value="OTRO">Otro</option>
                                </Select>
                              </label>
                              {opcionDemora === 'OTRO' ? (
                                <label className={CLASE_ETIQUETA}>
                                  ¿Qué pasó?
                                  <Textarea
                                    maxLength={270}
                                    value={detalleDemora}
                                    onChange={(evento) => {
                                      setDetalleDemora(evento.target.value);
                                      setErrorCierreEstimado(null);
                                    }}
                                    placeholder="Explica por qué la operación tardó más de lo estimado"
                                    data-testid="detalle-demora"
                                  />
                                  <span className="text-xs font-normal text-texto-tenue">
                                    Mínimo 10 caracteres. Se guarda con el total de horas de la sesión.
                                  </span>
                                </label>
                              ) : null}
                            </div>
                          ) : (
                            <p className="text-xs text-texto-secundario">
                              La hora corregida queda dentro del estimado: se registrará como
                              olvido de cierre con la hora real.
                            </p>
                          )}
                          {aprobacionExcesoRequerida ? (
                            <p className="text-xs font-semibold text-advertencia-texto">
                              El tiempo declarado supera el umbral de aprobación (más del doble
                              del estimado y más de una hora de exceso). Al cerrar se enviará una
                              solicitud y la sesión seguirá abierta hasta que un supervisor la apruebe.
                            </p>
                          ) : null}
                          {errorCierreEstimado ? (
                            <p role="alert" className="text-sm text-peligro-texto">
                              {errorCierreEstimado}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <div className="grid gap-1">
                          <p
                            className="text-xs text-texto-secundario"
                            data-testid="mensaje-cierre-normal"
                          >
                            El cierre usará la hora actual del taller.
                          </p>
                          {correccionHoraRealDisponible ? (
                            <button
                              type="button"
                              onClick={corregirHoraReal}
                              className="w-fit text-left text-xs font-medium text-texto-secundario underline decoration-borde-fuerte underline-offset-2 transition-colors hover:text-texto-primario focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40"
                              data-testid="corregir-hora-real"
                            >
                              ¿Olvidaste cerrar antes? Corregir hora
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}
                  {estadoDestino === 'pausada' ? (
                    <label className={CLASE_ETIQUETA}>
                      Motivo de pausa
                      <Select value={motivoSeleccionado?.codigo ?? ''} onChange={(evento) => setMotivoPausa(evento.target.value)}>
                        {motivosPausa.map((motivo) => (
                          <option key={motivo.codigo} value={motivo.codigo}>
                            {motivo.nombre}{motivo.requiereNota ? ' (nota obligatoria)' : ''}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ) : null}
                  {estadoDestino === 'finalizada' && (
                    <div className="col-span-full grid gap-3 rounded-lg border border-borde p-3">
                      <p className="text-sm font-semibold">
                        Consumo de material (
                        {consumoMaterialObligatorio ? 'obligatorio' : 'opcional'})
                      </p>
                      <p className="text-xs text-texto-secundario">
                        {esProcesoPosterior
                          ? 'Usa las piezas recibidas del proceso anterior. Registra la merma si la hubo.'
                          : consumoMaterialObligatorio
                          ? 'La empresa proporcionó el material: registra el usado y la merma para cerrar.'
                          : 'El material lo proporcionó el cliente: registrar consumo y merma es opcional.'}
                      </p>

                      {esProcesoPosterior ? (
                        <>
                          <label className={CLASE_ETIQUETA}>
                            Material
                            <Select
                              value={proceso.partidaId}
                              disabled
                              data-testid="material-cierre"
                            >
                              <option value={proceso.partidaId}>
                                {proceso.codigoPieza} — {proceso.procesoPrevioNombre ?? 'piezas del proceso anterior'} ({formatearNumero(piezasDisponibles, 0)} disponibles)
                              </option>
                            </Select>
                            <span className="text-xs font-normal text-texto-tenue">
                              Piezas liberadas por el proceso anterior. No se consume la lámina completa.
                            </span>
                          </label>

                          <div className="grid grid-cols-2 gap-3">
                            <label className={CLASE_ETIQUETA}>
                              Usado
                              <CampoEntero
                                valor={cantidadUsada}
                                onValorCambiar={setCantidadUsada}
                                data-testid="usado-cierre"
                              />
                            </label>

                            <label className={CLASE_ETIQUETA}>
                              Merma
                              <CampoEntero
                                valor={cantidadMerma}
                                onValorCambiar={setCantidadMerma}
                                data-testid="merma-cierre"
                              />
                            </label>
                          </div>
                          <span className="text-xs font-normal text-texto-tenue"> Anota cuántas piezas de {nombreProcesoPrevio} usaste. Si dejas «Usado» en 0, el sistema descontará automáticamente 1 pieza por cada pieza que fabriques. Tienes {formatearNumero(piezasDisponibles, 0)} piezas disponibles. </span>
                          {consumoAutomatico ? (
                            <span
                              data-testid="aviso-consumo-automatico"
                              className="text-xs font-normal text-acento-texto"
                            >
                              Se consumirán {formatearNumero(usadaVista, 0)} piezas de {nombreProcesoPrevio} (igual que las producidas) y {formatearNumero(Number(cantidadMerma) || 0, 0)} de merma.
                            </span>
                          ) : null}
                          {!consumoAutomatico
                            && Number(cantidadUsada) > 0
                            && usadaVista < piezasCapturadasVista ? (
                              <span
                                data-testid="aviso-consumo-insuficiente"
                                className="text-xs font-normal text-advertencia-texto"
                              >
                                Capturaste {formatearNumero(usadaVista, 0)} en «Usado» y declaras {formatearNumero(piezasCapturadasVista, 0)} producidas: faltan {formatearNumero(piezasCapturadasVista - usadaVista, 0)}. Bórralo (0) para consumir 1:1 o captura al menos las producidas.
                              </span>
                            ) : null}
                        </>
                      ) : (
                        <>
                          <label className={CLASE_ETIQUETA}>
                            Material
                            <Select
                              value={materialId}
                              onChange={(evento) => setMaterialId(evento.target.value)}
                              data-testid="material-cierre"
                              aria-invalid={consumoMaterialObligatorio && materialId === ''}
                              className={consumoMaterialObligatorio && materialId === ''
                                ? CLASE_CAMPO_FALTANTE
                                : undefined}
                            >
                              <option value="">Selecciona un material</option>
                              {materiales.map((material) => (
                                <option
                                  key={material.id}
                                  value={material.id}
                                  title={detalleMaterial(material.codigo, material.nombre, material.unidadBase)}
                                >
                                  {etiquetaMaterial(material.codigo, material.nombre)}
                                </option>
                              ))}
                            </Select>
                          </label>
                          {proceso.material && materialId === proceso.material.id ? (
                            <span className="text-xs font-normal text-texto-tenue">
                              Preseleccionado desde el material del ítem.
                            </span>
                          ) : null}
                          {materialSinCosto && materialElegido ? (
                            <span
                              data-testid="aviso-material-sin-costo"
                              className="text-xs font-normal text-advertencia-texto"
                            >
                              {materialElegido.nombre} no tiene costo confirmado. No puedes
                              finalizar mientras falte; pide a administración que lo registre en
                              Materiales y costos o pausa la sesión.
                            </span>
                          ) : null}
                          {materialElegido ? (
                            <span className="text-xs font-normal text-texto-tenue">
                              Unidad del material: {materialElegido.unidadBase}.
                            </span>
                          ) : null}

                          <div className="grid grid-cols-2 gap-3">
                            <label className={CLASE_ETIQUETA}>
                              Usado
                              <CampoDecimal
                                valor={cantidadUsada}
                                onValorCambiar={setCantidadUsada}
                                data-testid="usado-cierre"
                                aria-invalid={consumoPendiente}
                                className={consumoPendiente ? CLASE_CAMPO_FALTANTE : undefined}
                              />
                            </label>

                            <label className={CLASE_ETIQUETA}>
                              Merma
                              <CampoDecimal
                                valor={cantidadMerma}
                                onValorCambiar={setCantidadMerma}
                                data-testid="merma-cierre"
                                aria-invalid={consumoPendiente}
                                className={consumoPendiente ? CLASE_CAMPO_FALTANTE : undefined}
                              />
                            </label>
                          </div>
                        </>
                      )}

                      <label className={CLASE_ETIQUETA}>
                        Motivo del consumo
                        <Input
                          maxLength={200}
                          value={motivoConsumo}
                          onChange={(evento) => setMotivoConsumo(evento.target.value)}
                          placeholder={esProcesoPosterior
                            ? 'Para qué se usaron las piezas del proceso anterior'
                            : 'Para qué se usó el material'}
                          data-testid="motivo-consumo"
                        />
                        <span className="text-xs font-normal text-texto-tenue">
                          Obligatorio cuando registras consumo o merma.
                        </span>
                      </label>

                      <div className="grid gap-3 rounded-lg bg-superficie-2 p-3">
                        <label className="flex items-start gap-2 text-sm font-medium text-texto-primario">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4"
                            checked={registrarInspeccionCierre}
                            onChange={(evento) => setRegistrarInspeccionCierre(evento.target.checked)}
                            data-testid="registrar-inspeccion-cierre"
                          />
                          <span>
                            Registrar inspección de cierre
                            <span className="block text-xs font-normal text-texto-secundario">
                              Queda como evidencia de calidad del lote terminado.
                            </span>
                          </span>
                        </label>
                        {registrarInspeccionCierre ? (
                          <>
                            <label className={CLASE_ETIQUETA}>
                              Resultado de la revisión
                              <Select
                                data-testid="resultado-inspeccion-cierre"
                                value={resultadoInspeccionCierre}
                                onChange={(evento) =>
                                  setResultadoInspeccionCierre(evento.target.value as 'APROBADA' | 'RECHAZADA')
                                }
                              >
                                <option value="APROBADA">Aprobada</option>
                                <option value="RECHAZADA">Rechazada</option>
                              </Select>
                            </label>
                            {resultadoInspeccionCierre === 'RECHAZADA' ? (
                              <div className="grid gap-3 sm:grid-cols-2">
                                <label className={CLASE_ETIQUETA}>
                                  Recuperables (retrabajo)
                                  <CampoEntero
                                    valor={recuperablesCierre}
                                    onValorCambiar={setRecuperablesCierre}
                                    data-testid="recuperables-inspeccion-cierre"
                                  />
                                </label>
                                <label className={CLASE_ETIQUETA}>
                                  Scrap definitivo
                                  <CampoEntero
                                    valor={scrapCierre}
                                    onValorCambiar={setScrapCierre}
                                    data-testid="scrap-inspeccion-cierre"
                                  />
                                </label>
                              </div>
                            ) : null}
                            <label className={CLASE_ETIQUETA}>
                              Observaciones (opcional)
                              <Textarea
                                maxLength={1000}
                                value={observacionesCierre}
                                onChange={(evento) => setObservacionesCierre(evento.target.value)}
                                placeholder="Detalles de la revisión final"
                              />
                            </label>
                          </>
                        ) : null}
                      </div>

                      {materialClientePartida.length > 0 ? (
                        <details className="rounded-lg border border-borde p-3">
                          <summary className="cursor-pointer list-none text-sm font-semibold text-texto-primario marker:content-none">
                            Material del cliente
                          </summary>
                          <div className="mt-3 grid gap-3">
                          <ul className="flex flex-col gap-1 text-xs text-texto-secundario">
                            {materialClientePartida.map((material) => (
                              <li key={material.materialId}>
                                {material.materialCodigo} · {material.materialNombre}: declarado{' '}
                                {formatearNumero(material.declarado, 3)}, usado{' '}
                                {formatearNumero(material.consumido, 3)}, saldo{' '}
                                <strong>{formatearNumero(material.saldo, 3)}</strong> {material.unidadBase}
                              </li>
                            ))}
                          </ul>
                          <label className="flex items-start gap-2 text-sm font-medium text-texto-primario">
                            <input
                              type="checkbox"
                              className="mt-0.5 h-4 w-4"
                              checked={consumoCliente}
                              onChange={(evento) => setConsumoCliente(evento.target.checked)}
                              data-testid="registrar-consumo-cliente"
                            />
                            <span>
                              Registrar consumo de material del cliente
                              <span className="block text-xs font-normal text-texto-secundario">
                                Se descuenta del saldo del cliente; no toca inventario propio.
                              </span>
                            </span>
                          </label>
                          {consumoCliente ? (
                            <>
                              <label className={CLASE_ETIQUETA}>
                                Material
                                <Select
                                  value={consumoClienteMaterialId}
                                  onChange={(evento) => setConsumoClienteMaterialId(evento.target.value)}
                                  data-testid="consumo-cliente-material"
                                >
                                  {materialClientePartida.map((material) => (
                                    <option
                                      key={material.materialId}
                                      value={material.materialId}
                                      title={detalleMaterial(material.materialCodigo, material.materialNombre, material.unidadBase)}
                                    >
                                      {etiquetaMaterial(material.materialCodigo, material.materialNombre)}
                                    </option>
                                  ))}
                                </Select>
                              </label>
                              <div className="grid grid-cols-2 gap-3">
                                <label className={CLASE_ETIQUETA}>
                                  Usado
                                  <CampoDecimal
                                    valor={consumoClienteUsado}
                                    onValorCambiar={setConsumoClienteUsado}
                                    data-testid="consumo-cliente-usado"
                                  />
                                </label>
                                <label className={CLASE_ETIQUETA}>
                                  Merma
                                  <CampoDecimal
                                    valor={consumoClienteMerma}
                                    onValorCambiar={setConsumoClienteMerma}
                                    data-testid="consumo-cliente-merma"
                                  />
                                </label>
                              </div>
                            </>
                          ) : null}
                          <Button
                            type="button"
                            variante="contorno"
                            tamano="sm"
                            className="self-start"
                            onClick={() => {
                              setEstadoDestino('pausada');
                              setMotivoPausa('material_pendiente');
                              setNotas((actual) => actual || 'Falta de material del cliente: ');
                              setCierreAbierto(true);
                            }}
                            data-testid="pausar-falta-material-cliente"
                          >
                            Pausar por falta de material del cliente
                          </Button>
                          </div>
                        </details>
                      ) : null}

                      <details className="rounded-lg border border-borde p-3">
                        <summary className="cursor-pointer list-none text-sm font-semibold text-texto-primario marker:content-none">
                          Retrabajo
                        </summary>
                        <div className="mt-3 grid gap-3">
                        <label className="flex items-start gap-2 text-sm font-medium text-texto-primario">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4"
                            checked={registrarRetrabajo}
                            onChange={(evento) => setRegistrarRetrabajo(evento.target.checked)}
                            data-testid="registrar-retrabajo"
                          />
                          <span>
                            Registrar retrabajo
                            <span className="block text-xs font-normal text-texto-secundario">
                              Trabajo extra con material propio, tiempo y causa. No cambia el avance.
                            </span>
                          </span>
                        </label>
                        {registrarRetrabajo ? (
                          <>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className={CLASE_ETIQUETA}>
                                Material del retrabajo
                                <Select
                                  value={retrabajoMaterialId || materialId}
                                  onChange={(evento) => setRetrabajoMaterialId(evento.target.value)}
                                  data-testid="retrabajo-material"
                                >
                                  <option value="">Selecciona un material</option>
                                  {materiales.map((material) => (
                                    <option
                                      key={material.id}
                                      value={material.id}
                                      title={detalleMaterial(material.codigo, material.nombre, material.unidadBase)}
                                    >
                                      {etiquetaMaterial(material.codigo, material.nombre)}
                                    </option>
                                  ))}
                                </Select>
                              </label>
                              <label className={CLASE_ETIQUETA}>
                                Tiempo del retrabajo (min)
                                <CampoEntero
                                  valor={retrabajoMinutos}
                                  onValorCambiar={setRetrabajoMinutos}
                                  data-testid="retrabajo-minutos"
                                />
                              </label>
                              <label className={CLASE_ETIQUETA}>
                                Usado
                                <CampoDecimal
                                  valor={retrabajoUsado}
                                  onValorCambiar={setRetrabajoUsado}
                                  data-testid="retrabajo-usado"
                                />
                              </label>
                              <label className={CLASE_ETIQUETA}>
                                Merma
                                <CampoDecimal
                                  valor={retrabajoMerma}
                                  onValorCambiar={setRetrabajoMerma}
                                  data-testid="retrabajo-merma"
                                />
                              </label>
                            </div>
                            <label className={CLASE_ETIQUETA}>
                              Causa
                              <Select
                                value={retrabajoCausa}
                                onChange={(evento) => setRetrabajoCausa(evento.target.value as CausaRetrabajo)}
                                data-testid="retrabajo-causa"
                              >
                                <option value="operador">Error del operador</option>
                                <option value="cliente">Cambio o error del cliente</option>
                                <option value="material">Defecto del material</option>
                                <option value="otro">Otro</option>
                              </Select>
                            </label>
                            <label className={CLASE_ETIQUETA}>
                              Resultado del retrabajo
                              <Select
                                value={retrabajoResultado}
                                onChange={(evento) =>
                                  setRetrabajoResultado(
                                    evento.target.value as 'PENDIENTE' | 'RECUPERADO' | 'SCRAP',
                                  )
                                }
                                data-testid="retrabajo-resultado"
                              >
                                <option value="PENDIENTE">Pendiente de validación</option>
                                <option value="RECUPERADO">Recuperado</option>
                                <option value="SCRAP">Scrap definitivo</option>
                              </Select>
                            </label>
                            <label className={CLASE_ETIQUETA}>
                              Motivo
                              <Input
                                maxLength={300}
                                value={retrabajoMotivo}
                                onChange={(evento) => setRetrabajoMotivo(evento.target.value)}
                                placeholder="Qué se corrigió y por qué"
                                data-testid="retrabajo-motivo"
                              />
                            </label>
                            <label className={CLASE_ETIQUETA}>
                              Notas (opcional)
                              <Textarea
                                maxLength={1000}
                                value={retrabajoNotas}
                                onChange={(evento) => setRetrabajoNotas(evento.target.value)}
                              />
                            </label>
                          </>
                        ) : null}
                        </div>
                      </details>
                    </div>
                  )}
                </div>
                  <label className={CLASE_ETIQUETA}>
                    Notas{estadoDestino === 'pausada' && motivoSeleccionado?.requiereNota
                      ? ' (obligatorias)'
                      : ' (opcional)'}
                    <Textarea
                      maxLength={1000}
                      value={notas}
                      onChange={(evento) => setNotas(evento.target.value)}
                      data-testid="notas-cierre"
                      required={
                        estadoDestino === 'pausada' &&
                        motivoSeleccionado?.requiereNota === true
                      }
                    />
                  </label>

                  {estadoDestino === 'finalizada' && primeraPiezaPendiente ? (
                    <div
                      className="flex flex-col gap-2 rounded-md border border-advertencia/50 bg-advertencia-suave p-3"
                      data-testid="bloqueo-primera-pieza-cierre"
                    >
                      <p className="text-sm font-semibold text-advertencia-texto">
                        Falta liberar la primera pieza para poder finalizar
                      </p>
                      <p className="text-xs text-texto-secundario">
                        La corrida de {nombreVisibleProceso(proceso.procesoNombre)} exige una inspección de primera pieza
                        aprobada. Regístrala aquí: el cierre se reintenta solo con los datos que ya
                        capturaste, sin perder el consumo ni la hora.
                      </p>
                      {codigosPrimeraPiezaPendientes.length > 0 ? (
                        <p data-testid="items-primera-pieza-pendientes" className="text-xs text-advertencia-texto">
                          Faltan: {codigosPrimeraPiezaPendientes.join(', ')}.
                        </p>
                      ) : null}
                      <Button
                        type="button"
                        tamano="sm"
                        data-testid="liberar-primera-pieza-desde-cierre"
                        onClick={() => {
                          setMensaje(null);
                          setMensajePrimeraPieza(null);
                          setReintentarCierreTrasPrimeraPieza(true);
                          abrirPrimeraPieza();
                        }}
                      >
                        Liberar primera pieza y reintentar cierre
                      </Button>
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    tamano="lg"
                    disabled={procesando || (estadoDestino === 'finalizada' && primeraPiezaPendiente)}
                    data-testid="cerrar-sesion-detalle"
                  >
                    {estadoDestino === 'pausada'
                      ? 'Pausar sesión de trabajo'
                      : 'Finalizar sesión de trabajo'}
                  </Button>
                  </div>
                </div>
                  </form>
            ) : null}

            {proceso.columna !== 'lista' && !proceso.sesionActiva ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className={CLASE_ETIQUETA}>
                  Día de la jornada
                  <Input
                    type="date"
                    min={hoy}
                    value={puedeMover ? fechaMovimiento : fecha}
                    aria-invalid={puedeMover && fechaMovimiento === ''}
                    className={puedeMover && fechaMovimiento === '' ? CLASE_CAMPO_FALTANTE : undefined}
                    onChange={(evento) => {
                      const nueva = evento.target.value;
                      if (puedeMover) setFechaMovimiento(nueva);
                      else setFecha(nueva);
                      const permitidos = nueva === '' ? [] : turnosDelDia(nueva);
                      if (permitidos.length > 0 && !permitidos.includes(turno as never)) {
                        setTurno(permitidos[0]!);
                      }
                      if (!puedeMover) {
                        revalidarOcupacion(nueva, permitidos[0] ?? turno);
                      }
                    }}
                  />
                </label>
                <label className={CLASE_ETIQUETA}>
                  Turno
                  <Select
                    value={turno}
                    onChange={(evento) => {
                      setTurno(evento.target.value);
                      revalidarOcupacion(puedeMover ? fechaMovimiento : fecha, evento.target.value);
                    }}
                  >
                    {(turnosDelDia(puedeMover ? fechaMovimiento : fecha).length > 0
                      ? turnosDelDia(puedeMover ? fechaMovimiento : fecha)
                      : (['matutino'] as const)).map((valor) => (
                      <option key={valor} value={valor}>
                        {turnoLegible(valor)}
                        {ventanaTurno(puedeMover ? fechaMovimiento : fecha, valor)
                          ? ` · ${ventanaTurno(puedeMover ? fechaMovimiento : fecha, valor)}`
                          : ''}
                      </option>
                    ))}
                  </Select>
                </label>
                {puedeReclamar ? (
                  <Button type="button" tamano="lg" disabled={procesando} onClick={() => void reclamar()} data-testid="reclamar-detalle">
                    Reclamar
                  </Button>
                ) : null}
                {puedeMover ? (
                  <Button type="button" tamano="lg" variante="contorno" disabled={procesando} onClick={() => void mover()} data-testid="mover-detalle">
                    Mover reserva
                  </Button>
                ) : null}
                <p className="text-xs text-texto-tenue sm:col-span-3">
                  Jornada corrida de 8 horas. La comida de 12:00 a 13:00 no se cuenta.
                  Matutino y vespertino son el mismo horario de producción. El domingo no se labora.
                </p>
              </div>
            ) : null}

            {(haySesionPausada || (proceso.sesionActiva && sesionesPausadasValidas.some((s) => s.operadorId === proceso.sesionActiva?.operadorId))) && sesionesPausadasValidas.length > 0
              && sesionesParaAvance.length === 0
              && !soloDetalle ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-borde bg-superficie-2 p-3">
                <p
                  className="text-sm text-texto-secundario"
                  data-testid="aviso-pausa-declarada"
                >
                  {proceso.sesionActiva
                    ? 'El avance del bloque anterior está registrado. Puedes corregirlo sin cerrar la sesión actual.'
                    : esperaPlaneacion
                    ? 'El avance ya está declarado. Puedes corregirlo si es necesario.'
                    : proceso.procesoCompleto
                    ? 'El avance de esta pausa ya está declarado y la operación está completa. Corrígelo solo si el dato es incorrecto.'
                    : 'El avance de esta pausa ya está declarado. Puedes continuar la sesión o cerrar la pausa sin producir; no hace falta volver a declararlo.'}
                </p>
                <Button
                  type="button"
                  variante="contorno"
                  tamano="sm"
                  disabled={procesando}
                  onClick={() => {
                    const anterior = pausaCorregible(proceso);
                    if (anterior) {
                      setSesionCorreccionId(anterior.id);
                      setAvancePiezas(String(anterior.piezasProducidas));
                      fijarHorasAvance(horasInicialesAvance(anterior));
                    }
                    setAvanceGuardado(false);
                    setCorregirAvanceManual(true);
                  }}
                  data-testid="corregir-avance-pausa"
                >
                  Corregir avance de esta pausa
                </Button>
              </div>
            ) : null}

            {proceso.procesoCompleto && haySesionPausada && !consumoPendienteAvance ? (
              <p
                className="rounded-lg border border-advertencia/50 bg-advertencia-suave p-3 text-sm text-advertencia-texto"
                data-testid="aviso-operacion-completa"
              >
                La operación ya está completa ({formatearNumero(proceso.hechoPiezas, 0)} de{' '}
                {formatearNumero(proceso.metaPiezas, 0)} piezas).{' '}
                {esProcesoPosterior
                  ? 'Actualiza el avance de la pausa para cerrarla; no hace falta continuar la sesión.'
                  : 'Registra el consumo de material para cerrar la pausa.'}
              </p>
            ) : null}
            {avanceGuardado ? (
              <p
                role="status"
                data-testid="avance-actualizado-confirmacion"
                className="rounded-lg border border-exito/40 bg-exito-suave p-3 text-sm font-medium text-exito-texto"
              >
                Avance y hora real actualizados correctamente.
              </p>
            ) : null}
            {consumoPendienteAvance && haySesionPausada && !soloDetalle ? (
              <form
                noValidate
                className="grid gap-3 rounded-lg border border-advertencia/60 bg-advertencia-suave p-3"
                aria-label="Registrar consumo y cerrar pausa"
                data-testid="formulario-actualizar-avance"
                onSubmit={(evento) => {
                  evento.preventDefault();
                  void actualizarAvance();
                }}
              >
                <div>
                  <p className="text-sm font-semibold text-advertencia-texto">
                    Avance guardado: falta el consumo de material
                  </p>
                  <p className="text-xs text-texto-secundario">
                    La operación quedó completa. Registra el material usado para cerrar la pausa.
                  </p>
                </div>
                {camposConsumoAvance()}
                <Button type="submit" disabled={procesando} data-testid="actualizar-avance-detalle">
                  {procesando ? 'Cerrando…' : 'Registrar consumo y cerrar pausa'}
                </Button>
              </form>
            ) : !soloDetalle && !avanceGuardado
              && (sesionesParaAvance.length > 0 || corregirAvanceManual) ? (
              <form
                noValidate
                className="grid gap-3 rounded-lg border border-advertencia/50 bg-superficie p-3"
                aria-label="Actualizar avance de la pausa"
                data-testid="formulario-actualizar-avance"
                onSubmit={(evento) => {
                  evento.preventDefault();
                  void actualizarAvance();
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-texto-primario">
                    Actualizar avance y hora real
                  </p>
                  {corridaAvance && mensajePrimeraPieza?.tipo === 'ok' ? (
                    <p role="status" className="text-sm">{mensajePrimeraPieza.texto}</p>
                  ) : null}
                  {proceso.sesiones.filter((sesion) => sesion.estadoSesion === 'pausada' && !sesion.sesionInvalida && !sesion.recursoLiberado).length > 1 ? (
                    <button
                      type="button"
                      className="text-xs text-acento-texto underline underline-offset-2"
                      onClick={() => setSesionAnteriorAbierta(true)}
                      data-testid="ver-proceso-anterior"
                    >
                      ver el proceso anterior
                    </button>
                  ) : null}
                </div>
                <p className="text-xs text-texto-secundario">
                  Indica las piezas y el tiempo de esta sesión. Si corriges un dato, escribe el total del bloque.
                  Las piezas y horas de las otras sesiones se conservan.
                </p>
                <label className={CLASE_ETIQUETA}>
                  Sesión a actualizar
                  <Select
                    value={sesionCorreccionId ?? sesionAvanceInicial?.id ?? ''}
                    onChange={(evento) => {
                      const siguienteId = evento.target.value;
                      setSesionCorreccionId(siguienteId);
                      setAvanceGuardado(false);
                      const sesion = proceso.sesiones.find((item) => item.id === siguienteId);
                      if (sesion) {
                        setAvancePiezas(String(sesion.piezasProducidas));
                        fijarHorasAvance(horasInicialesAvance(sesion));
                      }
                    }}
                    data-testid="avance-sesion"
                  >
                    {[...(sesionesParaAvance.length > 0 ? sesionesParaAvance : sesionesPausadasValidas)]
                      .sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio))
                      .map((sesion) => (
                        <option key={sesion.id} value={sesion.id}>
                          {etiquetaFechaHoraNegocio(sesion.fechaInicio)} · {horasLegibles(sesion.horasNetas)} registradas
                          {' · '}bloque de {duracionLegible(horasBloquePausa(sesion) ?? 0)}
                        </option>
                      ))}
                  </Select>
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className={CLASE_ETIQUETA}>
                    Piezas producidas en este periodo
                    <CampoEntero
                      valor={avancePiezas}
                      onValorCambiar={setAvancePiezas}
                      required
                      data-testid="avance-piezas"
                    />
                  </label>
                  <div className={CLASE_ETIQUETA}>
                    <label htmlFor="avance-tiempo">Tiempo real de este bloque</label>
                    <Input
                      id="avance-tiempo"
                      value={avanceTiempo}
                      onChange={(evento) => setAvanceTiempo(mascaraTiempoAvance(evento.target.value))}
                      onBlur={() => setAvanceTiempo((valor) => normalizarTiempoAvance(valor))}
                      inputMode="numeric"
                      pattern="[0-9:]*"
                      maxLength={5}
                      placeholder="h:mm"
                      autoComplete="off"
                      aria-describedby="avance-tiempo-ayuda"
                      data-testid="avance-tiempo"
                    />
                    <span
                      id="avance-tiempo-ayuda"
                      className="text-xs font-normal text-texto-tenue"
                      data-testid="avance-horas-ayuda"
                    >
                      {maximoHorasBloque !== null
                        ? `Este bloque duró ${duracionLegible(maximoHorasBloque)}. Escríbelo como horas:minutos (30 min = 0:30); el máximo es ese tiempo.`
                        : 'Tiempo que tardó este bloque. Escríbelo como horas:minutos; 30 min se escribe 0:30.'}
                    </span>
                  </div>
                </div>
                <label className={CLASE_ETIQUETA}>
                  Notas (opcional)
                  <input
                    value={avanceNotas}
                    onChange={(evento) => setAvanceNotas(evento.target.value)}
                    maxLength={1000}
                    className="rounded-md border border-borde bg-superficie px-2 py-1 text-sm"
                    data-testid="avance-notas"
                  />
                </label>
                {esProcesoPosterior ? (
                  <p className="text-xs text-texto-tenue">
                    El consumo de piezas de {nombreProcesoPrevio} se registra al cerrar la operación.
                  </p>
                ) : materiales.length > 0 ? (
                  requiereConsumoEnAvance ? (
                    <div className="grid gap-2 rounded-md border border-advertencia/50 bg-advertencia-suave p-2">
                      <p className="text-xs text-advertencia-texto">
                        Con este avance la operación queda completa. Registra el consumo para poder
                        cerrarla; de lo contrario la pausa no podrá terminar.
                      </p>
                      {camposConsumoAvance()}
                    </div>
                  ) : (
                    <details open={registrarMaterial || undefined} className="rounded-md border border-borde p-2">
                      <summary className="cursor-pointer list-none text-sm text-texto-secundario marker:content-none">
                        Consumo de material (
                        {consumoMaterialObligatorio ? 'obligatorio al cerrar' : 'opcional'})
                      </summary>
                      <div className="mt-2 grid gap-2">
                        <label className={CLASE_ETIQUETA}>
                          ¿Registrar consumo ahora?
                          <Select
                            value={registrarMaterial ? 'aquí' : 'despues'}
                            onChange={(evento) => setRegistrarMaterial(evento.target.value === 'aquí')}
                            data-testid="avance-opcion-consumo"
                          >
                            <option value="despues">No, dejarlo para el cierre</option>
                            <option value="aquí">Sí, registrarlo aquí</option>
                          </Select>
                        </label>
                        {registrarMaterial ? camposConsumoAvance() : null}
                      </div>
                    </details>
                  )
                ) : null}
                <Button type="submit" disabled={procesando} data-testid="actualizar-avance-detalle">
                  {procesando ? 'Actualizando…' : 'Actualizar avance'}
                </Button>
              </form>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {siguientePendiente ? (
                <>
                  <p
                    className="w-full rounded-md bg-superficie-2 px-3 py-2 text-sm text-texto-secundario"
                    data-testid="proceso-completado-siguiente"
                  >
                    El proceso {proceso?.procesoNombre} ya concluyó. Inicia con el proceso de{' '}
                    <strong className="text-texto-primario">{siguientePendiente.nombre}</strong>.
                  </p>
                  {avisoSiguiente ? (
                    <>
                      <p
                        role="alert"
                        className="w-full rounded-md border border-advertencia/40 bg-advertencia-suave p-3 text-sm text-advertencia-texto"
                        data-testid="siguiente-proceso-no-inicia"
                      >
                        {avisoSiguiente}
                      </p>
                      {onAbrirSiguiente && (
                        <Button
                          type="button"
                          variante="contorno"
                          disabled={procesando}
                          onClick={onAbrirSiguiente}
                          data-testid="abrir-siguiente-proceso-detalle"
                        >
                          {`Ver proceso de ${siguientePendiente.nombre}`}
                        </Button>
                      )}
                    </>
                  ) : onIniciarSiguiente ? (
                    <Button
                      type="button"
                      tamano="lg"
                      disabled={procesando}
                      onClick={() => onIniciarSiguiente(siguientePendiente.id, fecha, turno)}
                      data-testid="iniciar-siguiente-proceso-detalle"
                    >
                      {`Iniciar proceso de ${siguientePendiente.nombre}`}
                    </Button>
                  ) : null}
                </>
              ) : mensajeOcupadoEfectivo ? (
                <p
                  role="alert"
                  className="w-full rounded-md border border-advertencia/40 bg-advertencia-suave p-3 text-sm text-advertencia-texto"
                  data-testid="equipo-ocupado-detalle"
                >
                  {mensajeOcupadoEfectivo}
                </p>
              ) : proceso.procesoCompleto && !proceso.loteId && !haySesionPausada ? (
                <p
                  className="w-full rounded-md bg-superficie-2 px-3 py-2 text-sm text-texto-secundario"
                  data-testid="proceso-completado-final"
                >
                  El proceso {nombreVisibleProceso(proceso.procesoNombre)} ya concluyó y es la última operación del ítem.
                </p>
              ) : proceso.loteId && onIniciarCorridaLote ? (
                <Button
                  type="button"
                  tamano="lg"
                  disabled={procesando}
                  onClick={onIniciarCorridaLote}
                  data-testid="ver-lote-desde-detalle"
                >
                  {`Ver lote ${proceso.loteCodigo ?? ''}`}
                </Button>
              ) : proceso.puedeIniciar ? (
                <Button type="button" tamano="lg" disabled={procesando} onClick={() => acciones.iniciar(proceso, fecha, turno)} data-testid="iniciar-detalle">
                  {proceso.equipoOcupadoPor ? 'Ocupado · Ver detalles' : 'Iniciar proceso'}
                </Button>
              ) : null}
              {proceso.puedeReanudar && !esperaPlaneacion && !proceso.pendienteActualizacionAvance ? (
                <Button type="button" tamano="lg" variante="secundario" disabled={procesando} onClick={() => void reanudar()} data-testid="reanudar-detalle">
                  Continuar sesión pausada
                </Button>
              ) : null}
              {puedeCerrarPausa ? (
                <Button type="button" variante="contorno" disabled={procesando} onClick={() => void cerrarPausa()} data-testid="cerrar-pausa-detalle">
                  Cerrar pausa sin producir
                </Button>
              ) : null}
              {puedeLiberar ? (
                <Button type="button" variante="destructivo" disabled={procesando} onClick={() => void liberar()} data-testid="liberar-detalle">
                  Liberar reserva
                </Button>
              ) : null}
            </div>

            {/* El motivo de «no inicia» solo aporta cuando no lo explica ya el
                aviso de avance pendiente o el bloque de operación completa. */}
            {proceso.motivoNoInicia
              && !esperaPlaneacion
              && !proceso.sesionActiva
              && !proceso.pendienteActualizacionAvance
              && !(proceso.procesoCompleto && (haySesionPausada || !proceso.loteId)) ? (
              <p className="text-xs text-texto-secundario">{proceso.motivoNoInicia}</p>
            ) : null}
          </section>
        ) : null}

        <div className="flex justify-end">
          <Button type="button" variante="contorno" onClick={onCerrar}>Cerrar ficha</Button>
        </div>
    </div>
  );

  const anuncioResumenCierre = resumenCierre ? (
    <p className="sr-only" role="status" data-testid="resumen-cierre-registrado">
      Sesión finalizada: {formatearNumero(resumenCierre.resultado.piezasProducidas, 0)} piezas,
      {' '}{horasLegibles(resumenCierre.resultado.horasNetas)} netas y material registrado.
    </p>
  ) : null;

  const dialogoResumenCierre = resumenCierre ? (
    <Dialog
      open
      onOpenChange={(abierto) => {
        if (!abierto) setResumenCierre(null);
      }}
    >
      <DialogContent
        className="max-w-md"
        data-testid="resumen-cierre-sesion"
        aria-label="Resumen de sesión finalizada"
      >
        <DialogHeader>
          <DialogTitle>Sesión finalizada</DialogTitle>
          <DialogDescription>
            {proceso.folioOrden} · {proceso.codigoPieza} · {nombreVisibleProceso(proceso.procesoNombre)}
          </DialogDescription>
        </DialogHeader>

        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-superficie-2 p-3">
          <Dato
            etiqueta={etiquetaPiezasProceso(proceso.procesoNombre, proceso.areaMacro)}
            valor={`${formatearNumero(resumenCierre.resultado.piezasProducidas, 0)} piezas`}
          />
          <Dato
            etiqueta="Tiempo neto"
            valor={horasLegibles(resumenCierre.resultado.horasNetas)}
          />
          <Dato etiqueta="Estado de orden" valor={etiquetaEstadoOrden(resumenCierre.resultado.estadoOrden)} />
          <Dato etiqueta="Planeación" valor={etiquetaEstadoPlaneacion(resumenCierre.resultado.estadoPlaneacion)} />
          <Dato
            etiqueta="Material usado"
            valor={`${resumenCierre.material.codigo} · ${formatearNumero(resumenCierre.cantidadUsada, 3)} ${resumenCierre.material.unidadBase}`}
          />
          <Dato
            etiqueta="Merma"
            valor={`${formatearNumero(resumenCierre.cantidadMerma, 3)} ${resumenCierre.material.unidadBase}`}
          />
          {resumenCierre.notas ? <Dato etiqueta="Notas" valor={resumenCierre.notas} /> : null}
          {mensajeInspeccionCierre ? (
            <p
              role={mensajeInspeccionCierre.tipo === 'error' ? 'alert' : 'status'}
              className={cn(
                'col-span-full text-sm',
                mensajeInspeccionCierre.tipo === 'error' ? 'text-peligro-texto' : 'text-exito-texto',
              )}
              data-testid="mensaje-inspeccion-cierre"
            >
              {mensajeInspeccionCierre.texto}
            </p>
          ) : null}
          {mensajeRetrabajo ? (
            <p
              role={mensajeRetrabajo.tipo === 'error' ? 'alert' : 'status'}
              className={cn(
                'col-span-full text-sm',
                mensajeRetrabajo.tipo === 'error' ? 'text-peligro-texto' : 'text-exito-texto',
              )}
              data-testid="mensaje-retrabajo"
            >
              {mensajeRetrabajo.texto}
            </p>
          ) : null}
          {mensajeConsumoCliente ? (
            <p
              role={mensajeConsumoCliente.tipo === 'error' ? 'alert' : 'status'}
              className={cn(
                'col-span-full text-sm',
                mensajeConsumoCliente.tipo === 'error' ? 'text-peligro-texto' : 'text-exito-texto',
              )}
              data-testid="mensaje-consumo-cliente"
            >
              {mensajeConsumoCliente.texto}
            </p>
          ) : null}
        </dl>

        <DialogFooter>
          <Button type="button" onClick={() => setResumenCierre(null)}>
            Entendido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  const dialogoPrimeraPieza = (
    <Dialog
      open={primeraPiezaAbierta}
      onOpenChange={(abierto) => {
        if (!procesandoPrimeraPieza) setPrimeraPiezaAbierta(abierto);
      }}
    >
      <DialogContent data-testid="dialogo-primera-pieza" aria-label="Liberar primera pieza">
        <DialogHeader>
          <DialogTitle>Liberar primera pieza</DialogTitle>
          <DialogDescription>
            {proceso.folioOrden} · {proceso.codigoPieza}. La inspección se registra en la corrida
            de esta sesión, sin salir del proceso.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(evento) => void liberarPrimeraPieza(evento)}>
          <label className={CLASE_ETIQUETA}>
            Ítem de la primera pieza
            <Select
              value={itemPrimeraPieza || proceso.partidaId}
              onChange={(evento) => setItemPrimeraPieza(evento.target.value)}
              data-testid="item-primera-pieza"
            >
              {(corridaAvance ? [{ partidaId: proceso.partidaId, codigoPieza: proceso.codigoPieza }] : opcionesPrimeraPieza).map((item) => (
                <option key={item.partidaId} value={item.partidaId}>{item.codigoPieza}</option>
              ))}
            </Select>
          </label>
          <label className={CLASE_ETIQUETA}>
            Resultado de la inspección
            <Select
              value={resultadoPrimeraPieza}
              onChange={(evento) => setResultadoPrimeraPieza(evento.target.value as 'APROBADA' | 'RECHAZADA')}
              data-testid="resultado-primera-pieza"
            >
              <option value="APROBADA">Aprobada: la pieza cumple</option>
              <option value="RECHAZADA">Rechazada: requiere corrección</option>
            </Select>
          </label>
          <label className={CLASE_ETIQUETA}>
            Observaciones (opcional)
            <Textarea
              maxLength={1000}
              value={observacionesPrimeraPieza}
              onChange={(evento) => setObservacionesPrimeraPieza(evento.target.value)}
              placeholder="Ej. Medidas y acabado conforme al plano."
            />
          </label>
          {mensajePrimeraPieza?.tipo === 'error' ? (
            <p role="alert" className="text-sm text-peligro-texto">{mensajePrimeraPieza.texto}</p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variante="contorno"
              disabled={procesandoPrimeraPieza}
              onClick={() => setPrimeraPiezaAbierta(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={procesandoPrimeraPieza}>
              {procesandoPrimeraPieza ? 'Registrando…' : resultadoPrimeraPieza === 'APROBADA' ? 'Registrar y liberar' : 'Registrar rechazo'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  const dialogoErrorPrimeraPieza = (
    <Dialog open={errorPrimeraPieza} onOpenChange={(abierto) => { if (!abierto) setMensaje(null); }}>
      <DialogContent
        className="max-w-md"
        data-testid="modal-primera-pieza-pendiente"
        aria-label="Falta liberar la primera pieza"
      >
        <DialogHeader>
          <DialogTitle>Falta liberar la primera pieza</DialogTitle>
          <DialogDescription>
            El cierre se bloqueó porque la corrida de {nombreVisibleProceso(proceso.procesoNombre)} exige una inspección de
            primera pieza aprobada. Regístrala aquí y el cierre se reintenta solo con los datos que
            ya capturaste.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 text-sm text-texto-secundario">
          <p>Puedes resolverlo aquí mismo:</p>
          <ol className="list-decimal pl-5">
            <li>Libera la primera pieza con el resultado de la revisión.</li>
            <li>El cierre se reintenta solo con los datos que ya capturaste.</li>
          </ol>
        </div>
        <DialogFooter>
          <Button type="button" variante="contorno" onClick={() => setMensaje(null)}>
            Seguir editando
          </Button>
          <Button
            type="button"
            disabled={procesandoPrimeraPieza}
            onClick={() => {
              setMensaje(null);
              setMensajePrimeraPieza(null);
              setReintentarCierreTrasPrimeraPieza(true);
              abrirPrimeraPieza();
            }}
            data-testid="modal-liberar-primera-pieza"
          >
            Liberar primera pieza y reintentar cierre
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const dialogoCierreFallido = (
    <DialogoErrorCierre
      error={errorCierre}
      onCerrar={() => setErrorCierre(null)}
    />
  );

  const dialogoMotivoExceso = (
    <DialogoMotivoExceso
      abierto={motivoModalAbierto}
      horasDeclaradas={horasDeclaradas}
      horasEstimadas={proceso.horasEstimadas}
      opcion={opcionDemora}
      detalle={detalleDemora}
      onOpcion={(opcion) => {
        setOpcionDemora(opcion);
        setErrorCierreEstimado(null);
      }}
      onDetalle={(detalle) => {
        setDetalleDemora(detalle);
        setErrorCierreEstimado(null);
      }}
      onCancelar={() => setMotivoModalAbierto(false)}
      onConfirmar={() => {
        setMotivoExcesoConfirmado(true);
        setMotivoModalAbierto(false);
        void ejecutarCierre(true);
      }}
    />
  );

  const dialogoAvanceFallido = (
    <DialogoErrorCierre
      error={errorAvance}
      onCerrar={() => setErrorAvance(null)}
      descripcion={errorAvance?.acciones?.length
        ? 'No se guardó el avance. Elige una de las opciones para seguir con el flujo.'
        : 'No se guardó el avance. Revisa el detalle y corrige lo que se indica.'}
      testId="error-avance-dialogo"
    />
  );

  const pausadasOrdenadas = [...proceso.sesiones]
    .filter((sesion) => sesion.estadoSesion === 'pausada' && !sesion.sesionInvalida && !sesion.recursoLiberado)
    .sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio));
  const indiceSesion = pausadasOrdenadas.findIndex((sesion) => sesion.id === (sesionCorreccionId ?? proceso.ultimaSesion?.id));
  const sesionAnterior = indiceSesion > 0 ? pausadasOrdenadas[indiceSesion - 1] : null;
  const dialogoSesionAnterior = (
    <Dialog open={sesionAnteriorAbierta} onOpenChange={setSesionAnteriorAbierta}>
      <DialogContent className="max-w-md" data-testid="dialogo-sesion-anterior">
        <DialogHeader>
          <DialogTitle>Proceso anterior</DialogTitle>
          <DialogDescription>Solo lectura · {proceso.folioOrden} · {proceso.codigoPieza}</DialogDescription>
        </DialogHeader>
        {sesionAnterior ? (
          <div className="grid gap-2 text-sm">
            <Dato etiqueta="Operador" valor={sesionAnterior.operadorNombre} />
            <Dato etiqueta="Periodo" valor={`${etiquetaFechaHoraNegocio(sesionAnterior.fechaInicio)} → ${sesionAnterior.fechaFin ? etiquetaFechaHoraNegocio(sesionAnterior.fechaFin) : 'sin cierre'}`} />
            <Dato etiqueta="Piezas" valor={formatearNumero(sesionAnterior.piezasProducidas, 0)} />
            <Dato etiqueta="Tiempo registrado" valor={horasLegibles(sesionAnterior.horasNetas)} />
          </div>
        ) : (
          <p className="text-sm text-texto-secundario">No hay una sesión anterior para mostrar.</p>
        )}
        <DialogFooter>
          <Button type="button" onClick={() => setSesionAnteriorAbierta(false)}>Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (presentacion === 'integrado') {
    return (
      <section
        data-testid="detalle-proceso-integrado"
        aria-label={`Detalle de ${proceso.folioOrden} ${proceso.codigoPieza}`}
        className="rounded-xl border border-borde bg-superficie p-4"
      >
        {contenido}
        {anuncioResumenCierre}
        {dialogoResumenCierre}
        {dialogoPrimeraPieza}
        {dialogoErrorPrimeraPieza}
        {dialogoCierreFallido}
        {dialogoAvanceFallido}
        {dialogoMotivoExceso}
        {dialogoSesionAnterior}
      </section>
    );
  }

  return (
    <>
      <Dialog open onOpenChange={(abierto) => { if (!abierto) onCerrar(); }}>
        <DialogContent
          className="flex max-h-[92vh] w-[calc(100vw-1rem)] max-w-[880px] flex-col gap-4 overflow-y-auto"
          data-testid="detalle-proceso"
          aria-label={`Detalle de ${proceso.folioOrden} ${proceso.codigoPieza}`}
        >
          {contenido}
        </DialogContent>
      </Dialog>
      {anuncioResumenCierre}
      {dialogoResumenCierre}
        {dialogoPrimeraPieza}
      {dialogoErrorPrimeraPieza}
      {dialogoCierreFallido}
      {dialogoAvanceFallido}
      {dialogoMotivoExceso}
      {dialogoSesionAnterior}
    </>
  );
}

