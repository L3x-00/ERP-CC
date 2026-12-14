'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { Button } from '@/compartido/componentes/ui/button';
import { Input, Select, Textarea } from '@/compartido/componentes/ui/input';
import { Label } from '@/compartido/componentes/ui/label';
import {
  CLASE_CAMPO_FALTANTE,
  CLASE_OBLIGATORIO,
} from '@/modulos/rfq/utilidades/faltantes';
import { DialogFooter } from '@/compartido/componentes/ui/dialog';
import {
  evaluarAsignacionTurno,
  horasRuteoValidas,
  type HuecoDisponible,
} from '@/modulos/planeacion/servicios/indice';
import { InsigniaSaturacion } from '@/modulos/planeacion/componentes/insignia-saturacion';
import type { SugerenciaLotePlaneacion } from '@/modulos/planeacion/utilidades/sugerencias-lote-planeacion';
import { BotonGuiaCapacidad } from '@/modulos/planeacion/componentes/dialogo-capacidad-sin-configurar';
import {
  DialogoErrorPlaneacion,
  type ErrorProgramacion,
} from '@/modulos/planeacion/componentes/dialogo-error-planeacion';
import {
  type CargaCapacidadDiaria,
  type DesglosePartidaPlaneacion,
  type OperacionProgramablePartida,
  type ProgramacionArea,
  type RecursoPlaneacion,
  type TurnoPlaneacion,
} from '@/modulos/planeacion/tipos/indice';
import { hoyIso } from '@/modulos/planeacion/utilidades/fechas-planeacion';
import {
  errorFechaProgramacion,
  turnosDelDia,
} from '@/modulos/planeacion/utilidades/horario-laboral';
import {
  etiquetaArea,
  etiquetaAvancePartida,
  etiquetaMaterial,
  etiquetaProcesos,
  formatearDuracionMinutos,
  textoODefecto,
} from '@/modulos/planeacion/utilidades/desglose';
import { formatearHoras } from '@/modulos/planeacion/utilidades/carga-semanal';
import {
  evaluarCompatibilidadRecurso,
  type CompatibilidadRecursosPlaneacion,
} from '@/modulos/planeacion/utilidades/compatibilidad';
import { ETIQUETA_TURNO } from '@/modulos/planeacion/utilidades/etiquetas';
import { diagnosticarCapacidadTurno } from '@/modulos/planeacion/utilidades/diagnostico-capacidad';
import { validarPlanMultidia } from '@/modulos/planeacion/utilidades/plan-multidia';

/** Partida que el usuario puede asignar sin revelar datos no autorizados. */
export interface PartidaProgramablePlaneacion {
  ordenId: string;
  partidaId: string;
  etiqueta: string;
  /**
   * C9.0/P-01 B: operaciones del ruteo con su estado de programación. Con
   * operaciones el panel elige «Secuencia · Operación»; sin ruteo conserva la
   * captura manual de secuencia (partidas heredadas).
   */
  operaciones: readonly OperacionProgramablePartida[];
  /** C9.2/P06: máxima secuencia vigente + 1; 1 cuando no hay programaciones. */
  secuenciaSugerida: number;
}

type DatosComunesAsignacion = {
  recursoId: string;
  fechaProgramada: string;
  turno: TurnoPlaneacion;
  horasEstimadas: number;
  ordenPrioridad: number;
  /** PLAN-1: null = quien sea reclame; no viaja si el usuario no eligió. */
  responsableId?: string | null;
};

/** Datos discriminados: crear requiere una partida; reprogramar no permite alterarla. */
export type DatosAsignacionPlaneacion =
  | (DatosComunesAsignacion & {
      tipo: 'crear';
      ordenId: string;
      partidaId: string;
      /** C9.0: nula cuando se programa una operación del ruteo. */
      secuencia: number | null;
      /** C9.0: operación del ruteo; nula en partidas heredadas. */
      metaProcesoId: string | null;
    })
  | (DatosComunesAsignacion & { tipo: 'reprogramar'; motivo: string });

/** Resultado estándar de las Server Actions, sin adaptar ni exponer errores internos. */
export type ResultadoAsignacionPlaneacion = RespuestaAccion<unknown>;

/** Resultado de la búsqueda del primer día hábil con hueco (OBS-19). */
export type ResultadoProponerHueco = RespuestaAccion<HuecoDisponible | null>;

/** C16: plan de varios días para una operación que no cabe en un turno. */
export type DiaPlanAsignacion = { fecha: string; horas: number };

export type PlanMultidiaAsignacion = {
  desdeFecha: string;
  dias: DiaPlanAsignacion[];
  horasTotales: number;
};

export type ResultadoProponerPlanMultidia = RespuestaAccion<PlanMultidiaAsignacion | null>;

export type DatosAsignacionMultidia = {
  tipo: 'multidia';
  ordenId: string;
  partidaId: string;
  metaProcesoId: string;
  recursoId: string;
  turno: TurnoPlaneacion;
  ordenPrioridad: number;
  horasTotales: number;
  dias: DiaPlanAsignacion[];
};

export interface EntradaProponerPlanMultidia {
  recursoId: string;
  turno: TurnoPlaneacion;
  horasEstimadas: number;
  desdeFecha: string;
}

/** Compromiso comercial que abre el panel ya apuntando a su partida y fecha. */
export type PreseleccionProgramacion = {
  partidaId: string;
  fecha: string;
  horas: number;
  /** C22: operación concreta que pidió el operador; si falta se usa la siguiente pendiente. */
  metaProcesoId?: string | null;
};

export interface EntradaProponerHueco {
  recursoId: string;
  turno: TurnoPlaneacion;
  horasEstimadas: number;
  desdeFecha: string;
}

export interface PropsPanelAsignacionPlaneacion {
  recursos: readonly RecursoPlaneacion[];
  partidasProgramables: readonly PartidaProgramablePlaneacion[];
  /** Programación en edición; si viene, el panel reprograma en vez de crear. */
  programacion?: ProgramacionArea | null;
  /** Desglose de negocio de las partidas (OBS-08). */
  desglosePartidas?: readonly DesglosePartidaPlaneacion[];
  /** Carga confirmada del rango visible para la previsualización de capacidad. */
  cargas?: readonly CargaCapacidadDiaria[];
  /** C9.2/P06: total de partidas antes del tope, para avisar «mostrando N de M». */
  partidasTotal?: number;
  /** C9.2/P10+P-04: grupos de equipo para la compatibilidad del recurso (tolerante). */
  compatibilidad?: CompatibilidadRecursosPlaneacion;
  /** PLAN-1: operadores activos para elegir responsable de la partida. */
  operadores?: readonly { id: string; nombre: string }[];
  /** C9.2/P09: hay una consulta de capacidad en curso para una fecha fuera del rango. */
  verificandoCapacidad?: boolean;
  onEnviar: (datos: DatosAsignacionPlaneacion) => Promise<ResultadoAsignacionPlaneacion>;
  onActivarPreparacion?: () => Promise<ResultadoAsignacionPlaneacion>;
  /** Busca el siguiente día hábil con capacidad comprobada (OBS-19). */
  onProponerHueco?: (entrada: EntradaProponerHueco) => Promise<ResultadoProponerHueco>;
  /** C16: recomienda repartir la operación en varios días. */
  onProponerPlanMultidia?: (
    entrada: EntradaProponerPlanMultidia,
  ) => Promise<ResultadoProponerPlanMultidia>;
  /** C16: guarda el reparto elegido por el usuario. */
  onEnviarMultidia?: (datos: DatosAsignacionMultidia) => Promise<ResultadoAsignacionPlaneacion>;
  /** C9.2/P09: notifica la fecha capturada para consultar capacidad fuera del rango. */
  onCambiarFecha?: (fecha: string) => void;
  /** Recarga calendario, partidas y capacidad después de un conflicto o duplicado. */
  onActualizarDatos?: () => void;
  /** Compromiso del calendario: preselecciona partida, fecha y horas. */
  preseleccion?: PreseleccionProgramacion | null;
  /** Lleva a Producción para pausar/finalizar la sesión que bloquea la operación. */
  onAbrirProduccion?: () => void;
  /** Libera una preparación atrasada que nunca inició sesión. */
  onLiberarPreparacion?: () => Promise<ResultadoAsignacionPlaneacion>;
  /** Lotes posibles detectados por el servidor para la orden visible. */
  sugerenciasLote?: readonly SugerenciaLotePlaneacion[];
  /** Crea el lote y programa su primera operación en una sola acción. */
  onCrearLote?: (sugerencia: SugerenciaLotePlaneacion) => Promise<string | null>;
}

const MENSAJE_ERROR_GENERICO = 'No se pudo guardar la programación';

/** Una operación posterior solo es elegible si el previo produjo piezas. */
function sinPiezasPrevias(operacion: OperacionProgramablePartida): boolean {
  if (operacion.secuencia <= 1) return false;
  if (operacion.disponibilidadError) return true;
  return (operacion.piezasDisponibles ?? 0) <= 0;
}

/** C9.0: preselecciona la primera operación pendiente y elegible del ruteo. */
function operacionInicial(partida?: PartidaProgramablePlaneacion): string {
  const operaciones = partida?.operaciones ?? [];
  const pendiente = operaciones.find(
    (operacion) => operacion.pendientePiezas !== 0 && !operacion.programada && !sinPiezasPrevias(operacion),
  );
  return (pendiente ?? operaciones.find((operacion) => operacion.pendientePiezas !== 0 && !operacion.programada)
    ?? operaciones.find((operacion) => operacion.pendientePiezas !== 0))?.metaProcesoId ?? '';
}

/**
 * Panel de asignación/reprogramación. Solo valida la forma del formulario;
 * capacidad, candados y concurrencia pertenecen a la RPC transaccional. La
 * previsualización y la propuesta de hueco son ayudas de UI, nunca autorización.
 */
export function PanelAsignacionPlaneacion({
  recursos,
  partidasProgramables,
  programacion,
  desglosePartidas = [],
  cargas = [],
  partidasTotal,
  compatibilidad,
  operadores = [],
  verificandoCapacidad = false,
  onEnviar,
  onActivarPreparacion,
  onProponerHueco,
  onProponerPlanMultidia,
  onEnviarMultidia,
  onCambiarFecha,
  onActualizarDatos,
  preseleccion,
  onAbrirProduccion,
  onLiberarPreparacion,
  sugerenciasLote = [],
  onCrearLote,
}: PropsPanelAsignacionPlaneacion) {
  const hoy = hoyIso();
  const recursosActivos = recursos.filter((recurso) => recurso.activo);
  const [partidaId, setPartidaId] = useState('');
  const [recursoId, setRecursoId] = useState(programacion?.recursoId ?? '');
  // Reprogramar obliga a elegir fecha: nunca se hereda la de la programación.
  const [fechaProgramada, setFechaProgramada] = useState('');
  const [creandoLote, setCreandoLote] = useState(false);
  const [errorLote, setErrorLote] = useState<string | null>(null);
  const [turno, setTurno] = useState<TurnoPlaneacion>(programacion?.turno ?? 'matutino');
  const [responsableId, setResponsableId] = useState<string | null | undefined>(undefined);
  const [horasEstimadas, setHorasEstimadas] = useState(
    programacion ? String(programacion.horasEstimadas) : '',
  );
  const [ordenPrioridad, setOrdenPrioridad] = useState(
    programacion ? String(programacion.ordenPrioridad) : '1',
  );
  const [secuencia, setSecuencia] = useState('1');
  const [operacionId, setOperacionId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [errorModal, setErrorModal] = useState<ErrorProgramacion | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [reprogramandoRecurso, setReprogramandoRecurso] = useState(false);
  const [liberandoPreparacion, setLiberandoPreparacion] = useState(false);
  const [mensajeEstado, setMensajeEstado] = useState<string | null>(null);
  const [hueco, setHueco] = useState<{ clave: string; datos: HuecoDisponible } | null>(null);
  const [buscandoHueco, setBuscandoHueco] = useState(false);
  const [planMultidia, setPlanMultidia] = useState<{
    clave: string;
    datos: PlanMultidiaAsignacion;
  } | null>(null);
  const [proponiendoPlan, setProponiendoPlan] = useState(false);
  const [errorPlan, setErrorPlan] = useState<string | null>(null);

  // C9.2/P10+P-04: compatibilidad entre el ruteo de la partida elegida y el grupo
  // del recurso. Con «sin dato» de cualquier lado no se advierte ni bloquea; los
  // compatibles se ofrecen primero y elegir otro grupo impide guardar (la RPC
  // `recurso_incompatible` conserva la última palabra).
  const partidaEfectivaId = programacion?.partidaId ?? partidaId;
  const gruposRequeridosPartida = compatibilidad?.gruposRequeridosPorPartida[partidaEfectivaId] ?? null;
  // C11: la compatibilidad se evalúa contra la operación elegida, no contra todos
  // los grupos del ruteo de la partida. Así una operación de láser no acepta una
  // máquina de CNC solo porque la misma partida también tenga doblez.
  const metaOperacionId = programacion?.metaProcesoId ?? (operacionId || null);
  const tieneGrupoPropioOperacion = Boolean(
    metaOperacionId
    && compatibilidad
    && Object.prototype.hasOwnProperty.call(
      compatibilidad.gruposRequeridosPorOperacion,
      metaOperacionId,
    ),
  );
  const gruposRequeridos = tieneGrupoPropioOperacion
    ? compatibilidad?.gruposRequeridosPorOperacion[metaOperacionId!] ?? null
    : gruposRequeridosPartida;
  const nombresGruposRequeridos = (gruposRequeridos ?? [])
    .map((id) => compatibilidad?.nombrePorGrupo[id])
    .filter((nombre): nombre is string => Boolean(nombre));
  const textoGrupoRequerido = nombresGruposRequeridos.length > 0
    ? nombresGruposRequeridos.join(', ')
    : null;
  const estadoCompatibilidadSeleccionada = evaluarCompatibilidadRecurso(
    gruposRequeridos,
    compatibilidad?.grupoPorRecurso[recursoId]?.id ?? null,
  );
  const grupoDelRecursoSeleccionado = compatibilidad?.grupoPorRecurso[recursoId] ?? null;
  const nombreOperacionActiva = programacion?.operacionNombre ?? null;
  const recursosPorCompatibilidad = recursosActivos
    .map((recurso) => {
      const grupo = compatibilidad?.grupoPorRecurso[recurso.id] ?? null;
      return {
        recurso,
        grupo,
        estado: evaluarCompatibilidadRecurso(gruposRequeridos, grupo?.id ?? null),
      };
    })
    .sort((a, b) => (a.estado === 'compatible' ? 0 : 1) - (b.estado === 'compatible' ? 0 : 1));
  const hayRecursoCompatible = recursosPorCompatibilidad.some(
    ({ estado }) => estado === 'compatible',
  );
  // Con grupo conocido solo se ofrecen máquinas del grupo: un CNC router no
  // debe aparecer como opción para Corte láser o Doblado.
  const recursosVisibles = textoGrupoRequerido
    ? recursosPorCompatibilidad.filter(({ estado }) => estado === 'compatible')
    : recursosPorCompatibilidad;

  const desglosePorId = useMemo(
    () => new Map(desglosePartidas.map((desglose) => [desglose.partidaId, desglose])),
    [desglosePartidas],
  );

  // Al cambiar la selección, el formulario refleja el estado confirmado por
  // servidor sin duplicar programaciones en Zustand.
  const claveProgramacion = programacion?.id ?? '';
  const [clavePrevia, setClavePrevia] = useState(claveProgramacion);
  if (claveProgramacion !== clavePrevia) {
    setClavePrevia(claveProgramacion);
    setResponsableId(undefined);
    setMensajeEstado(null);
    setRecursoId(programacion?.recursoId ?? '');
    setFechaProgramada('');
    setTurno(programacion?.turno ?? 'matutino');
    setHorasEstimadas(programacion ? String(programacion.horasEstimadas) : '');
    setOrdenPrioridad(programacion ? String(programacion.ordenPrioridad) : '1');
    setMotivo('');
    setErrorFormulario(null);
    setHueco(null);
  }

  // La propuesta aceptada preselecciona la partida y su fecha compromiso sin
  // reservar capacidad: solo llena el formulario para que Planeación confirme.
  const clavePreseleccion = preseleccion
    ? `${preseleccion.partidaId}|${preseleccion.fecha}|${preseleccion.horas}|${preseleccion.metaProcesoId ?? ''}`
    : '';
  const [clavePreseleccionAplicada, setClavePreseleccionAplicada] = useState('');
  if (clavePreseleccion !== clavePreseleccionAplicada) {
    setClavePreseleccionAplicada(clavePreseleccion);
    if (preseleccion) {
      const partidaElegida = partidasProgramables.find(
        (partida) => partida.partidaId === preseleccion.partidaId,
      );
      if (partidaElegida) {
        // C22: si la solicitud del operador identifica la operación, se respeta
        // esa operación aunque no sea la siguiente pendiente del ruteo.
        const operacionPedida = preseleccion.metaProcesoId
          ? partidaElegida.operaciones.find(
              (actual) => actual.metaProcesoId === preseleccion.metaProcesoId,
            )
          : undefined;
        const operacionInicialId = operacionPedida?.metaProcesoId ?? operacionInicial(partidaElegida);
        const operacion = partidaElegida.operaciones.find(
          (actual) => actual.metaProcesoId === operacionInicialId,
        );
        setPartidaId(partidaElegida.partidaId);
        setOperacionId(operacionInicialId);
        setSecuencia(String(partidaElegida.secuenciaSugerida));
        setRecursoId(recursoSugeridoParaOperacion(operacion));
        setFechaProgramada(preseleccion.fecha);
        // El tiempo estimado de la partida es un total: si la operación tiene
        // duración propia en el ruteo, esa manda. Con varias operaciones sin
        // duración por operación no se reparte el total a ciegas sobre la
        // primera máquina (defecto O-1126_09).
        const horasOperacion = horasRuteoValidas(operacion?.horasEstimadasSugeridas);
        setHorasEstimadas(
          horasOperacion !== null
            ? String(horasOperacion)
            : partidaElegida.operaciones.length > 1
              ? ''
              : preseleccion.horas > 0 && preseleccion.horas <= 24
                ? String(preseleccion.horas)
                : '',
        );
        onCambiarFecha?.(preseleccion.fecha);
        setErrorFormulario(null);
        setErrorModal(null);
      }
    }
  }

  // La propuesta solo es válida para los insumos con los que se calculó: si el
  // usuario cambia recurso, fecha, turno u horas, deja de mostrarse sin efectos.
  const claveFormulario = `${recursoId}|${fechaProgramada}|${turno}|${horasEstimadas}`;
  const huecoVigente = hueco && hueco.clave === claveFormulario ? hueco.datos : null;

  const desgloseSeleccionado = programacion
    ? desglosePorId.get(programacion.partidaId)
    : partidaId
      ? desglosePorId.get(partidaId)
      : undefined;

  // C9.0: con ruteo se programa por operación; sin ruteo se conserva la
  // secuencia manual de las partidas heredadas.
  const operacionesDePartida = programacion
    ? []
    : partidasProgramables.find((partida) => partida.partidaId === partidaId)?.operaciones ?? [];
  const usaOperaciones = operacionesDePartida.length > 0;
  const operacionElegida = operacionesDePartida.find(
    (operacion) => operacion.metaProcesoId === operacionId,
  );
  // C22: crear otra fila para una operación ya programada termina en
  // `programacion_duplicada` (o en un duplicado visible si la fila vigente es
  // una continuación). La UI lo impide antes de llamar a la RPC.
  const operacionYaProgramada = !programacion && operacionElegida?.programada === true;

  function recursoSugeridoParaOperacion(operacion?: OperacionProgramablePartida): string {
    if (!operacion) return '';
    if (
      operacion.recursoIdSugerido
      && recursosActivos.some((recurso) => recurso.id === operacion.recursoIdSugerido)
    ) {
      return operacion.recursoIdSugerido;
    }
    const gruposOperacion = operacion.metaProcesoId
      ? compatibilidad?.gruposRequeridosPorOperacion[operacion.metaProcesoId] ?? null
      : null;
    if (!gruposOperacion || gruposOperacion.length === 0) return '';
    return recursosActivos.find((recurso) => {
      const grupo = compatibilidad?.grupoPorRecurso[recurso.id]?.id;
      return grupo ? gruposOperacion.includes(grupo) : false;
    })?.id ?? '';
  }

  function aplicarSugerenciasOperacion(operacion?: OperacionProgramablePartida): void {
    setRecursoId(recursoSugeridoParaOperacion(operacion));

    const fechaSugerida = operacion?.fechaProgramadaSugerida ?? '';
    setFechaProgramada(fechaSugerida);
    if (fechaSugerida) onCambiarFecha?.(fechaSugerida);

    const horasSugeridas = horasRuteoValidas(operacion?.horasEstimadasSugeridas);
    setHorasEstimadas(horasSugeridas !== null ? String(horasSugeridas) : '');
    limpiarEstadoBuscador();
  }

  // Las horas vienen del ruteo (alta) o de la fila guardada (reprogramación).
  // Solo se capturan a mano cuando no hay duración válida: es la única vía en
  // partidas heredadas o con ruteo sin horas por operación.
  const horasSugeridasValidas = horasRuteoValidas(operacionElegida?.horasEstimadasSugeridas);
  const horasFijas = programacion
    ? horasRuteoValidas(programacion.horasEstimadas) !== null
    : horasSugeridasValidas !== null;

  const recursoSugeridoActual = recursoSugeridoParaOperacion(operacionElegida);
  const recursoSeleccionado = recursosActivos.find((recurso) => recurso.id === recursoId) ?? null;
  const nombreOperacionVisible = nombreOperacionActiva ?? operacionElegida?.nombre ?? null;
  const mensajeRecursoIncompatible = (() => {
    if (estadoCompatibilidadSeleccionada !== 'incompatible') return null;
    const operacion = nombreOperacionVisible ? `la operación ${nombreOperacionVisible}` : 'esta operación';
    const grupoRecurso = grupoDelRecursoSeleccionado?.nombre
      ? `es del grupo ${grupoDelRecursoSeleccionado.nombre}`
      : 'no tiene un grupo de equipo configurado';
    const requerido = textoGrupoRequerido
      ? `requiere ${textoGrupoRequerido}`
      : 'requiere otro grupo de equipo';
    return `La máquina ${recursoSeleccionado?.codigo ?? 'seleccionada'} ${grupoRecurso}, pero ${operacion} ${requerido}. Elige una máquina del grupo correcto o corrige el grupo del proceso en la propuesta.`;
  })();
  const tieneSugerenciaRuteo = Boolean(
    operacionElegida
    && (operacionElegida.recursoIdSugerido
      || operacionElegida.grupoEquipoId
      || operacionElegida.fechaProgramadaSugerida
      || operacionElegida.horasEstimadasSugeridas),
  );

  const horasNumero = Number(horasEstimadas);
  const horasValidas = Number.isFinite(horasNumero) && horasNumero > 0;
  const cargaDelSlot = cargas.find(
    (carga) =>
      carga.recursoId === recursoId
      && carga.fechaProgramada === fechaProgramada,
  );
  const mismoSlot =
    programacion !== undefined
    && programacion !== null
    && programacion.recursoId === recursoId
    && programacion.fechaProgramada === fechaProgramada
    && programacion.turno === turno;
  const evaluacion = evaluarAsignacionTurno(cargaDelSlot, horasValidas ? horasNumero : 0, {
    horasEnSlot: mismoSlot && programacion ? programacion.horasEstimadas : 0,
  });
  // C9.2/P09: el aviso dice cuántas horas se exceden, con las horas del turno.
  const excesoHoras = Math.max(0, evaluacion.horasProgramadas - evaluacion.horasCapacidad);
  // C18: el turno debe existir en el horario del día elegido (sábado solo
  // matutino; domingo cerrado). La base vuelve a validar la capacidad.
  const turnosDisponibles: TurnoPlaneacion[] = fechaProgramada === ''
    ? ['matutino', 'vespertino']
    : turnosDelDia(fechaProgramada);
  const turnoCerrado = fechaProgramada !== '' && !turnosDisponibles.includes(turno);
  const errorFecha = fechaProgramada === '' ? null : errorFechaProgramacion(fechaProgramada);
  const fechaFaltante = fechaProgramada === '';
  const motivoFaltante = programacion !== undefined && motivo.trim().length < 3;
  // Cliente 2026-11-10: la guía nombra el equipo y el turno que realmente falta.
  const pasosCapacidad = evaluacion.sinCapacidad
    ? diagnosticarCapacidadTurno({
        recurso: recursoSeleccionado,
        fecha: fechaProgramada,
        cargas,
      })
    : [];
  const textoAvisoCapacidad = turnoCerrado
    ? 'Ese día no se trabaja: el domingo está cerrado. Elige un día de lunes a sábado.'
    : evaluacion.sinCapacidad
      ? 'Falta capacidad para ese día. La guía explica qué revisar y dónde hacerlo.'
      : `Excede la capacidad por ${formatearHoras(excesoHoras)} h (${formatearHoras(evaluacion.horasProgramadas)}/${formatearHoras(evaluacion.horasCapacidad)} h). Puedes buscar el siguiente día hábil con hueco.`;
  const puedePrevisualizar = recursoId !== '' && fechaProgramada !== '' && horasValidas;
  // C16: la operación completa no cabe en un turno, aunque el día esté vacío.
  const excedeUnDia = puedePrevisualizar
    && !evaluacion.sinCapacidad
    && horasNumero > evaluacion.horasCapacidad;
  const planVigente = planMultidia && planMultidia.clave === claveFormulario
    ? planMultidia.datos
    : null;
  const puedePlanMultidia = !programacion
    && excedeUnDia
    && onProponerPlanMultidia !== undefined
    && onEnviarMultidia !== undefined;

  function limpiarEstadoBuscador(): void {
    setHueco(null);
    setPlanMultidia(null);
    setErrorPlan(null);
    setErrorFormulario(null);
  }

  async function buscarHueco(): Promise<void> {
    if (!onProponerHueco || buscandoHueco || enviando || preparando || !horasValidas) return;
    limpiarEstadoBuscador();
    setBuscandoHueco(true);
    try {
      const resultado = await onProponerHueco({
        recursoId,
        turno,
        horasEstimadas: horasNumero,
        desdeFecha: fechaProgramada,
      });
      if (!resultado.exito) {
        setErrorFormulario(resultado.error);
        return;
      }
      if (!resultado.datos) {
        setErrorFormulario('No se encontró un día hábil con capacidad en los próximos días');
        return;
      }
      setHueco({ clave: claveFormulario, datos: resultado.datos });
    } catch {
      setErrorFormulario('No se pudo buscar un hueco disponible');
    } finally {
      setBuscandoHueco(false);
    }
  }

  function usarHueco(): void {
    if (!huecoVigente) return;
    setFechaProgramada(huecoVigente.fecha);
    onCambiarFecha?.(huecoVigente.fecha);
    setHueco(null);
    setErrorFormulario(null);
  }

  async function proponerPlan(): Promise<void> {
    if (!onProponerPlanMultidia || !puedePlanMultidia || proponiendoPlan) return;
    setErrorPlan(null);
    setPlanMultidia(null);
    setProponiendoPlan(true);
    try {
      const resultado = await onProponerPlanMultidia({
        recursoId,
        turno,
        horasEstimadas: horasNumero,
        desdeFecha: fechaProgramada,
      });
      if (!resultado.exito) {
        setErrorPlan(resultado.error);
        return;
      }
      if (!resultado.datos) {
        setErrorPlan('No se encontraron días con capacidad suficiente en los próximos 21 días.');
        return;
      }
      setPlanMultidia({ clave: claveFormulario, datos: resultado.datos });
    } catch {
      setErrorPlan('No se pudo proponer el plan de varios días.');
    } finally {
      setProponiendoPlan(false);
    }
  }

  function cambiarFechaPlan(indice: number, fecha: string): void {
    setPlanMultidia((actual) => {
      if (!actual) return actual;
      return {
        ...actual,
        datos: {
          ...actual.datos,
          dias: actual.datos.dias.map((dia, posicion) => (
            posicion === indice ? { ...dia, fecha } : dia
          )),
        },
      };
    });
  }

  async function enviarMultidia(): Promise<void> {
    if (!planVigente || !onEnviarMultidia || enviando) return;
    const errorPlanLocal = validarPlanMultidia(planVigente.dias, horasNumero);
    if (errorPlanLocal) {
      setErrorPlan(errorPlanLocal);
      return;
    }
    const partida = partidasProgramables.find((actual) => actual.partidaId === partidaId);
    const prioridad = Number(ordenPrioridad);
    if (!partida || !operacionElegida || !Number.isInteger(prioridad) || prioridad <= 0) {
      setErrorPlan('Revisa la operación y la prioridad antes de guardar.');
      return;
    }
    setErrorPlan(null);
    setMensajeEstado(null);
    setEnviando(true);
    try {
      const resultado = await onEnviarMultidia({
        tipo: 'multidia',
        ordenId: partida.ordenId,
        partidaId: partida.partidaId,
        metaProcesoId: operacionElegida.metaProcesoId,
        recursoId,
        turno,
        ordenPrioridad: prioridad,
        horasTotales: horasNumero,
        dias: planVigente.dias,
      });
      if (!resultado.exito) {
        setErrorPlan(resultado.error || MENSAJE_ERROR_GENERICO);
        return;
      }
      setMensajeEstado(
        `Operación programada en ${planVigente.dias.length} días. Cada día reservó su capacidad.`,
      );
      setPlanMultidia(null);
    } catch {
      setErrorPlan('No se pudo guardar el plan de varios días.');
    } finally {
      setEnviando(false);
    }
  }

  async function elegirRecursoDesdeError(recursoIdElegido: string): Promise<void> {
    const recurso = recursosActivos.find((actual) => actual.id === recursoIdElegido);
    setRecursoId(recursoIdElegido);
    setErrorFormulario(null);
    setErrorModal(null);
    setMensajeEstado(null);

    if (!programacion) {
      setMensajeEstado(
        `Máquina ${recurso?.codigo ?? ''} seleccionada. Verifica la fecha y guarda la programación.`,
      );
      return;
    }

    const horas = Number(horasEstimadas);
    const prioridad = Number(ordenPrioridad);
    if (
      fechaProgramada === ''
      || !Number.isFinite(horas)
      || horas <= 0
      || horas > 24
      || !Number.isInteger(prioridad)
      || prioridad <= 0
    ) {
      setMensajeEstado(
        `Máquina ${recurso?.codigo ?? ''} seleccionada. Revisa la fecha, las horas y la prioridad, y guarda el cambio.`,
      );
      return;
    }

    // Elegir una máquina desde el error es la acción de solución: se guarda en
    // el acto con un motivo explícito para que el usuario no quede con un
    // cambio silencioso que parezca no haber funcionado.
    const motivoResolucion = motivo.trim()
      || 'Cambio de máquina para resolver el conflicto de programación';
    setReprogramandoRecurso(true);
    try {
      const resultado = await onEnviar({
        tipo: 'reprogramar',
        recursoId: recursoIdElegido,
        fechaProgramada,
        turno,
        horasEstimadas: horas,
        ordenPrioridad: prioridad,
        motivo: motivoResolucion,
      });
      if (!resultado.exito) {
        setErrorModal({
          mensaje: resultado.error || MENSAJE_ERROR_GENERICO,
          codigo: resultado.codigo ?? null,
        });
        return;
      }
      if (motivo.trim().length === 0) setMotivo(motivoResolucion);
      setMensajeEstado(
        `Operación reprogramada a ${recurso?.codigo ?? 'la máquina elegida'}. Ya puedes iniciar la preparación.`,
      );
    } catch {
      setErrorModal({ mensaje: MENSAJE_ERROR_GENERICO, codigo: null });
    } finally {
      setReprogramandoRecurso(false);
    }
  }

  async function liberarPreparacion(): Promise<void> {
    if (!onLiberarPreparacion || liberandoPreparacion) return;
    setErrorModal(null);
    setMensajeEstado(null);
    setLiberandoPreparacion(true);
    try {
      const resultado = await onLiberarPreparacion();
      if (!resultado.exito) {
        setErrorModal({
          mensaje: resultado.error || MENSAJE_ERROR_GENERICO,
          codigo: resultado.codigo ?? null,
        });
        return;
      }
      setMensajeEstado(
        'Preparación liberada. La operación volvió a "programada"; ya puedes reprogramarla o iniciar la preparación de nuevo.',
      );
    } catch {
      setErrorModal({ mensaje: 'No se pudo liberar la preparación', codigo: null });
    } finally {
      setLiberandoPreparacion(false);
    }
  }

  function elegirOtraOperacion(): void {
    const pendiente = operacionesDePartida.find(
      (operacion) => operacion.pendientePiezas !== 0 && !operacion.programada && operacion.metaProcesoId !== operacionId,
    ) ?? operacionesDePartida.find((operacion) => operacion.pendientePiezas !== 0 && !operacion.programada);
    if (!pendiente) {
      setErrorModal(null);
      setErrorFormulario('Esta partida no tiene otra operación pendiente por programar.');
      return;
    }
    setOperacionId(pendiente.metaProcesoId);
    aplicarSugerenciasOperacion(pendiente);
    setErrorModal(null);
    setErrorFormulario(null);
  }

  async function buscarHuecoDesdeError(): Promise<void> {
    await buscarHueco();
    setErrorModal(null);
  }

  async function alEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    if (enviando || preparando) return;
    setMensajeEstado(null);

    const horas = Number(horasEstimadas);
    const prioridad = Number(ordenPrioridad);
    const secuenciaNumerica = Number(secuencia);

    if (recursoId === '' || fechaProgramada === '') {
      setErrorFormulario('Selecciona un recurso y una fecha');
      return;
    }
    const errorFechaEnvio = errorFechaProgramacion(fechaProgramada);
    if (errorFechaEnvio !== null) {
      setErrorFormulario(errorFechaEnvio);
      return;
    }
    if (!turnosDelDia(fechaProgramada).includes(turno)) {
      setErrorFormulario(
        `El turno ${ETIQUETA_TURNO[turno]} no se trabaja ese día. Elige ${turnosDelDia(fechaProgramada).map((valor) => ETIQUETA_TURNO[valor]).join(' o ')}.`,
      );
      return;
    }
    if (estadoCompatibilidadSeleccionada === 'incompatible') {
      const mensaje = mensajeRecursoIncompatible
        ?? 'La máquina no pertenece al grupo de equipo que pide esta operación. Elige otra máquina o corrige el ruteo.';
      setErrorFormulario(mensaje);
      setErrorModal({ mensaje, codigo: 'recurso_incompatible' });
      return;
    }
    if (!Number.isFinite(horas) || horas <= 0 || horas > 24) {
      setErrorFormulario('Las horas estimadas deben ser mayores a 0 y no exceder 24');
      return;
    }
    if (!Number.isInteger(prioridad) || prioridad <= 0) {
      setErrorFormulario('La prioridad debe ser un entero mayor a 0');
      return;
    }
    if (programacion && motivo.trim().length < 3) {
      setErrorFormulario('Indica el motivo de la reprogramación');
      return;
    }
    if (!programacion && partidaId === '') {
      setErrorFormulario('Selecciona una partida');
      return;
    }
    if (!programacion && usaOperaciones && operacionId === '') {
      setErrorFormulario('Selecciona la operación del ruteo');
      return;
    }
    if (!programacion && operacionElegida?.pendientePiezas === 0) {
      setErrorFormulario('Esta operación ya terminó. Elige una operación con piezas pendientes.');
      return;
    }
    if (operacionYaProgramada) {
      setErrorFormulario(
        'Esa operación ya está programada. Selecciónala en el calendario para reprogramarla.',
      );
      return;
    }
    if (
      !programacion
      && !usaOperaciones
      && (!Number.isInteger(secuenciaNumerica) || secuenciaNumerica <= 0)
    ) {
      setErrorFormulario('Indica una secuencia válida');
      return;
    }

    setErrorFormulario(null);
    setMensajeEstado(null);
    setEnviando(true);
    try {
      const datos = programacion
        ? {
            tipo: 'reprogramar' as const,
            recursoId,
            fechaProgramada,
            turno,
            horasEstimadas: horas,
            ordenPrioridad: prioridad,
            responsableId,
            motivo: motivo.trim(),
          }
        : (() => {
            const partida = partidasProgramables.find((actual) => actual.partidaId === partidaId);
            if (!partida) return null;
            const conOperaciones = partida.operaciones.length > 0;
            return {
              tipo: 'crear' as const,
              ordenId: partida.ordenId,
              partidaId: partida.partidaId,
              secuencia: conOperaciones ? null : secuenciaNumerica,
              metaProcesoId: conOperaciones ? operacionId : null,
              recursoId,
              fechaProgramada,
              turno,
              horasEstimadas: horas,
              ordenPrioridad: prioridad,
              responsableId,
            };
          })();
      if (!datos) {
        setErrorFormulario('La partida seleccionada ya no está disponible');
        return;
      }

      const resultado = await onEnviar(datos);
      if (!resultado.exito) {
        const mensaje = resultado.error || MENSAJE_ERROR_GENERICO;
        setErrorFormulario(null);
        setErrorModal({ mensaje, codigo: resultado.codigo ?? null });
      } else {
        setHueco(null);
        if (programacion) setMensajeEstado('Programación guardada. Puedes cerrar esta ventana.');
      }
    } catch {
      setErrorFormulario(null);
      setErrorModal({ mensaje: MENSAJE_ERROR_GENERICO, codigo: null });
    } finally {
      setEnviando(false);
    }
  }

  async function activarPreparacion(): Promise<void> {
    if (!onActivarPreparacion || preparando || enviando) return;
    if (fechaProgramada === '') {
      setErrorFormulario('Indica la fecha programada antes de iniciar la preparación.');
      return;
    }
    setErrorFormulario(null);
    setMensajeEstado(null);
    setPreparando(true);
    try {
      const resultado = await onActivarPreparacion();
      if (!resultado.exito) {
        const mensaje = resultado.error || MENSAJE_ERROR_GENERICO;
        setErrorFormulario(null);
        setErrorModal({ mensaje, codigo: resultado.codigo ?? null });
      }
    } catch {
      setErrorFormulario(null);
      setErrorModal({ mensaje: 'No se pudo activar la preparación', codigo: null });
    } finally {
      setPreparando(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(evento) => void alEnviar(evento)}
      data-testid="panel-asignacion-planeacion"
      aria-label={programacion ? 'Reprogramar partida' : 'Programar partida'}
      noValidate
    >
      {!programacion && onCrearLote ? (() => {
        const ordenActual = partidasProgramables.find(
          (partida) => partida.partidaId === partidaId,
        )?.ordenId ?? null;
        const visibles = sugerenciasLote.filter((sugerencia) => sugerencia.ordenId === ordenActual);
        if (visibles.length === 0) return null;
        return (
          <section
            className="flex flex-col gap-2 rounded-base border border-acento/40 bg-acento/5 p-3"
            data-testid="sugerencia-lote-planeacion"
          >
            <p className="text-xs text-texto-secundario">
              El sistema detectó trabajo que se puede agrupar en un lote.
            </p>
            {visibles.map((sugerencia) => (
              <div key={sugerencia.clave} className="flex flex-col gap-1">
                <p className="text-xs text-texto-primario">{sugerencia.mensaje}</p>
                <Button
                  type="button"
                  disabled={creandoLote}
                  data-testid={`crear-lote-planeacion-${sugerencia.clave}`}
                  onClick={() => {
                    setCreandoLote(true);
                    setErrorLote(null);
                    void onCrearLote(sugerencia).then((error) => {
                      if (error) setErrorLote(error);
                      setCreandoLote(false);
                    });
                  }}
                >
                  Crear lote y programar
                </Button>
              </div>
            ))}
            {errorLote ? <p className="text-xs text-peligro-texto">{errorLote}</p> : null}
          </section>
        );
      })() : null}
      {programacion?.esContinuacion ? (
        <p
          className="rounded-base border border-acento/40 bg-acento/5 p-3 text-xs text-texto-secundario"
          data-testid="aviso-continuacion-multidia"
        >
          Este bloque es un día adicional de la operación. Solo reserva capacidad: la sesión de
          piso se inicia y se reanuda desde el primer día.
        </p>
      ) : null}
      {desgloseSeleccionado ? (
        <section
          className="flex flex-col gap-1 rounded-base border border-borde bg-superficie-2 p-3 text-xs"
          aria-label="Desglose de fabricación"
          data-testid="desglose-partida-planeacion"
        >
          <p className="font-mono text-[11px] font-medium">
            {desgloseSeleccionado.folio} · {desgloseSeleccionado.codigoPieza}
          </p>
          <p className="text-texto-secundario">{textoODefecto(desgloseSeleccionado.descripcion)}</p>
          <p className="text-texto-secundario">
            Avance: <strong>{etiquetaAvancePartida(desgloseSeleccionado)}</strong>
          </p>
          <details className="text-texto-secundario">
            <summary className="cursor-pointer text-[11px]">Detalles de fabricación</summary>
            <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
              <div>
                <dt className="text-texto-secundario">Área</dt>
                <dd>{etiquetaArea(desgloseSeleccionado)}</dd>
              </div>
              <div>
                <dt className="text-texto-secundario">Procesos</dt>
                <dd>{etiquetaProcesos(desgloseSeleccionado)}</dd>
              </div>
              <div>
                <dt className="text-texto-secundario">Equipo / estación</dt>
                <dd>{textoODefecto(desgloseSeleccionado.maquinaAsignada)}</dd>
              </div>
              <div>
                <dt className="text-texto-secundario">Material</dt>
                <dd>{etiquetaMaterial(desgloseSeleccionado)}</dd>
              </div>
              <div>
                <dt className="text-texto-secundario">Tiempo estimado</dt>
                <dd>{formatearDuracionMinutos(desgloseSeleccionado.tiempoEstimadoMinutos)}</dd>
              </div>
            </dl>
          </details>
        </section>
      ) : null}

      {!programacion ? (
        <>
          {preseleccion ? (
            <p className="text-xs text-texto-secundario" data-testid="partida-planeacion-fija">
              Partida: {partidasProgramables.find((partida) => partida.partidaId === partidaId)?.etiqueta ?? '—'}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor="planeacion-partida">Partida</Label>
              <Select
                id="planeacion-partida"
                value={partidaId}
                onChange={(evento) => {
                  const nuevaPartidaId = evento.target.value;
                  setPartidaId(nuevaPartidaId);
                  const partidaElegida = partidasProgramables.find(
                    (partida) => partida.partidaId === nuevaPartidaId,
                  );
                  const operacionInicialId = operacionInicial(partidaElegida);
                  setOperacionId(operacionInicialId);
                  setSecuencia(String(partidaElegida?.secuenciaSugerida ?? 1));
                  aplicarSugerenciasOperacion(
                    partidaElegida?.operaciones.find(
                      (operacion) => operacion.metaProcesoId === operacionInicialId,
                    ),
                  );
                }}
              >
                <option value="">Selecciona una partida</option>
                {partidasProgramables.map((partida) => (
                  <option key={partida.partidaId} value={partida.partidaId}>{partida.etiqueta}</option>
                ))}
              </Select>
            </div>
          )}
          {partidasTotal !== undefined && partidasTotal > partidasProgramables.length ? (
            <p
              role="status"
              className="text-xs text-texto-secundario"
              data-testid="aviso-partidas-truncadas-planeacion"
            >
              Mostrando {partidasProgramables.length} de {partidasTotal} partidas.
            </p>
          ) : null}
          {usaOperaciones ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="planeacion-operacion">Operación</Label>
              <Select
                id="planeacion-operacion"
                value={operacionId}
                onChange={(evento) => {
                  const nuevaOperacionId = evento.target.value;
                  setOperacionId(nuevaOperacionId);
                  aplicarSugerenciasOperacion(
                    operacionesDePartida.find(
                      (operacion) => operacion.metaProcesoId === nuevaOperacionId,
                    ),
                  );
                }}
              >
                <option value="">Selecciona una operación</option>
                {operacionesDePartida.map((operacion) => {
                  // C22: una solicitud del operador identifica su operación y se
                  // respeta; en los demás casos se bloquea sin piezas previas.
                  const solicitada = preseleccion?.metaProcesoId === operacion.metaProcesoId;
                  const terminada = operacion.pendientePiezas === 0;
                  const bloqueada = !terminada && !solicitada && sinPiezasPrevias(operacion);
                  return (
                    <option
                      key={operacion.metaProcesoId}
                      value={operacion.metaProcesoId}
                      disabled={terminada || bloqueada}
                    >
                      {operacion.secuencia} · {operacion.nombre}
                      {terminada ? ' (terminada)' : operacion.programada ? ' (ya programada)' : ''}
                      {bloqueada ? ` (sin piezas de ${operacionesDePartida
                        .find((actual) => actual.secuencia === operacion.secuencia - 1)?.nombre
                        ?? 'la operación anterior'})` : ''}
                    </option>
                  );
                })}
              </Select>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor="planeacion-secuencia">Secuencia</Label>
              <Input
                id="planeacion-secuencia"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={secuencia}
                onChange={(evento) => setSecuencia(evento.target.value)}
              />
            </div>
          )}
        </>
      ) : null}

      {operacionYaProgramada ? (
        <p
          role="alert"
          data-testid="operacion-ya-programada-planeacion"
          className="rounded-base border border-alerta/40 bg-alerta-suave px-3 py-2 text-xs text-texto-primario"
        >
          Esta operación ya tiene una programación. Para moverla, ciérrala aquí, selecciónala en el
          calendario y usa <strong>Reprogramar</strong>; así no se crea una segunda fecha.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        {!programacion && tieneSugerenciaRuteo ? (
          <p
            className="col-span-2 text-xs text-texto-secundario"
            role="status"
            data-testid="sugerencias-ruteo-planeacion"
          >
            Revisa la fecha, las horas y la máquina sugeridas. La sugerencia no reserva el recurso hasta que guardes.
          </p>
        ) : null}
        <div className="col-span-2 flex flex-col gap-1">
          <Label htmlFor="planeacion-recurso">Recurso</Label>
          <Select
            id="planeacion-recurso"
            value={recursoId}
            onChange={(evento) => setRecursoId(evento.target.value)}
          >
            <option value="">Selecciona un recurso</option>
            {recursosVisibles.map(({ recurso, grupo, estado }) => (
              <option key={recurso.id} value={recurso.id}>
                {recurso.codigo} · {recurso.nombre} — {grupo?.nombre ?? 'sin grupo'}
                {estado === 'incompatible' ? ' (otro grupo)' : ''}
              </option>
            ))}
          </Select>
          {textoGrupoRequerido ? (
            <p
              role="status"
              className="text-xs text-texto-secundario"
              data-testid="ruteo-equipo-operacion-planeacion"
            >
              Equipo que pide el ruteo: <strong>{textoGrupoRequerido}</strong>
              {recursoSugeridoActual
                ? ` · máquina sugerida: ${recursosActivos.find((recurso) => recurso.id === recursoSugeridoActual)?.codigo ?? 'disponible'}.`
                : ' · elige una máquina de este grupo.'}
            </p>
          ) : metaOperacionId ? (
            <p
              role="status"
              className="text-xs text-advertencia-texto"
              data-testid="ruteo-equipo-operacion-planeacion"
            >
              La operación no tiene grupo de equipo en el ruteo. Planeación no puede validar la
              máquina; configura el grupo del proceso en la propuesta o en Catálogos → Procesos.
            </p>
          ) : null}
          {nombresGruposRequeridos.length > 0 && !hayRecursoCompatible ? (
            <p role="alert" className="text-xs text-advertencia-texto">
              No hay máquinas activas asignadas a {textoGrupoRequerido}. Configura una en ese grupo
              desde Catálogos → Recursos o corrige el grupo del proceso en la propuesta.
            </p>
          ) : null}
          {mensajeRecursoIncompatible ? (
            <div className="flex flex-col items-start gap-1">
              <p
                role="status"
                className="text-xs text-peligro-texto"
                data-testid="aviso-compatibilidad-planeacion"
              >
                {mensajeRecursoIncompatible}
              </p>
              <Button
                type="button"
                variante="contorno"
                tamano="sm"
                onClick={() => setErrorModal({
                  mensaje: mensajeRecursoIncompatible,
                  codigo: 'recurso_incompatible',
                })}
                data-testid="ver-solucion-compatibilidad"
              >
                Ver cómo resolverlo
              </Button>
            </div>
          ) : null}
        </div>

        {programacion ? (
          <div className="col-span-2 flex flex-col gap-1">
            <Label htmlFor="planeacion-motivo" className={CLASE_OBLIGATORIO}>
              Motivo de la reprogramación
            </Label>
            <Textarea
              id="planeacion-motivo"
              value={motivo}
              maxLength={500}
              rows={2}
              onChange={(evento) => setMotivo(evento.target.value)}
              placeholder="Ej. Ajuste por disponibilidad de máquina"
              aria-invalid={motivoFaltante}
              className={motivoFaltante ? CLASE_CAMPO_FALTANTE : undefined}
            />
            {motivoFaltante ? (
              <span className="text-xs font-medium text-peligro-texto">
                Indica el motivo de la reprogramación.
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="planeacion-fecha">Fecha programada</Label>
          <Input
            id="planeacion-fecha"
            type="date"
            min={hoy}
            value={fechaProgramada}
            aria-invalid={errorFecha !== null || fechaFaltante}
            className={fechaFaltante ? CLASE_CAMPO_FALTANTE : undefined}
            aria-describedby={errorFecha !== null ? 'planeacion-fecha-ayuda' : undefined}
            onChange={(evento) => {
              const nueva = evento.target.value;
              setFechaProgramada(nueva);
              // C18: si el turno ya no existe ese día, se pasa al primer turno
              // válido para no dejar un formulario que la base rechazará.
              const permitidos = nueva === '' ? [] : turnosDelDia(nueva);
              if (permitidos.length > 0 && !permitidos.includes(turno)) {
                setTurno(permitidos[0]!);
              }
              onCambiarFecha?.(nueva);
            }}
          />
          <span id="planeacion-fecha-ayuda" className="text-[11px] text-texto-tenue">
            {fechaFaltante
              ? 'Elige el día de trabajo de esta operación.'
              : errorFecha
                ?? 'Lunes a viernes 08:00–17:00 · sábado 08:00–12:00 · domingo cerrado.'}
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="planeacion-turno">Turno</Label>
          <Select
            id="planeacion-turno"
            value={turno}
            onChange={(evento) => setTurno(evento.target.value as TurnoPlaneacion)}
          >
            {(turnosDisponibles.length > 0 ? turnosDisponibles : [turno]).map((valor) => (
              <option key={valor} value={valor}>{ETIQUETA_TURNO[valor]}</option>
            ))}
          </Select>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="planeacion-horas">Horas estimadas</Label>
          {horasFijas ? (
            <p
              id="planeacion-horas"
              data-testid="planeacion-horas-fijas"
              className="rounded-sm border border-borde bg-superficie-2 px-3 py-2 text-sm"
            >
              {horasEstimadas} h <span className="text-texto-tenue">(capturadas en el ruteo)</span>
            </p>
          ) : (
            <>
              <Input
                id="planeacion-horas"
                type="number"
                min="0.25"
                max="24"
                step="0.25"
                inputMode="decimal"
                value={horasEstimadas}
                onChange={(evento) => setHorasEstimadas(evento.target.value)}
              />
              <span className="text-[11px] text-advertencia-texto">
                El ruteo no tiene duración por operación: captura las horas de esta operación.
              </span>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="planeacion-responsable">Responsable</Label>
          <Select
            id="planeacion-responsable"
            value={responsableId === undefined
              ? desglosePorId.get(programacion?.partidaId ?? partidaId)?.operadorAsignadoId ?? ''
              : responsableId ?? ''}
            onChange={(evento) => setResponsableId(evento.target.value === '' ? null : evento.target.value)}
          >
            <option value="">Cualquier operador disponible</option>
            {operadores.map((operador) => (
              <option key={operador.id} value={operador.id}>{operador.nombre}</option>
            ))}
          </Select>
        </div>

        <details className="col-span-2">
          <summary className="cursor-pointer text-xs font-medium text-texto-secundario">
            Opciones avanzadas (prioridad)
          </summary>
          <div className="mt-2 flex flex-col gap-1">
            <Label htmlFor="planeacion-prioridad">Prioridad</Label>
            <Input
              id="planeacion-prioridad"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={ordenPrioridad}
              onChange={(evento) => setOrdenPrioridad(evento.target.value)}
            />
          </div>
        </details>
      </div>

      {puedePrevisualizar ? (
        <section
          className="flex flex-col gap-1 rounded-base border border-borde p-3 text-xs"
          aria-label="Resumen antes de guardar"
          data-testid="resumen-programacion-planeacion"
        >
          <p className="flex flex-wrap gap-x-2 text-texto-secundario">
            <span className="font-medium text-texto-primario">Capacidad del turno</span>
            {!programacion && operacionElegida ? (
              <span>Operación: {operacionElegida.secuencia} · {operacionElegida.nombre}</span>
            ) : null}
            {programacion?.operacionNombre ? (
              <span>Operación: {programacion.secuencia} · {programacion.operacionNombre}</span>
            ) : null}
            <span>
              {programacion ? 'Reprogramar' : 'Programar'} en{' '}
              {recursos.find((recurso) => recurso.id === recursoId)?.codigo ?? 'recurso'} ·{' '}
              {fechaProgramada} · {ETIQUETA_TURNO[turno]} · {horasNumero} h · prioridad{' '}
              {ordenPrioridad || '1'}
            </span>
          </p>
          {verificandoCapacidad ? (
            <p
              role="status"
              className="text-texto-secundario"
              data-testid="verificando-capacidad-planeacion"
            >
              Verificando capacidad…
            </p>
          ) : (
            <div className="flex flex-col items-start gap-1">
              <p className={evaluacion.cabe && !turnoCerrado ? 'text-texto-secundario' : 'text-peligro-texto'}>
                {turnoCerrado
                  ? 'El turno elegido no se trabaja ese día. Elige otro turno o fecha.'
                  : evaluacion.sinCapacidad
                    ? 'Este equipo no tiene turnos configurados para ese día, así que todavía no se puede comparar la carga.'
                    : `Capacidad tras guardar: ${evaluacion.horasProgramadas}/${evaluacion.horasCapacidad} h · quedan ${evaluacion.holguraHoras} h`}
              </p>
              {!turnoCerrado && evaluacion.sinCapacidad ? (
                <BotonGuiaCapacidad pasos={pasosCapacidad} />
              ) : null}
            </div>
          )}
          {!verificandoCapacidad && (!evaluacion.cabe || turnoCerrado) ? (
            <p
              role="status"
              className="flex items-center gap-1.5 text-peligro-texto"
              data-testid="aviso-capacidad-insuficiente"
            >
              {!evaluacion.sinCapacidad ? (
                <InsigniaSaturacion
                  nivel="sobrecargado"
                  variante="celda"
                  horasProgramadas={evaluacion.horasProgramadas}
                  horasCapacidad={evaluacion.horasCapacidad}
                />
              ) : null}
              {textoAvisoCapacidad}
            </p>
          ) : null}
          {onProponerHueco && !evaluacion.cabe ? (
            <Button
              type="button"
              variante="secundario"
              tamano="sm"
              disabled={buscandoHueco || enviando || preparando}
              onClick={() => void buscarHueco()}
              data-testid="buscar-hueco-planeacion"
            >
              {buscandoHueco ? 'Buscando…' : 'Buscar hueco'}
            </Button>
          ) : null}
          {huecoVigente ? (
            <div
              className="flex flex-col gap-1 rounded-base border border-acento bg-superficie-2 p-2"
              data-testid="hueco-sugerido-planeacion"
            >
              <p>
                Siguiente día hábil con hueco: <strong>{huecoVigente.fecha}</strong> · quedan{' '}
                {huecoVigente.horasDisponibles} h de {huecoVigente.horasCapacidad} h.
              </p>
              <Button
                type="button"
                variante="contorno"
                tamano="sm"
                onClick={usarHueco}
                data-testid="usar-hueco-sugerido-planeacion"
              >
                Usar esta fecha
              </Button>
            </div>
          ) : null}
          {puedePlanMultidia ? (
            <div
              className="flex flex-col gap-2 rounded-base border border-acento/50 bg-acento/5 p-2"
              data-testid="plan-multidia-planeacion"
            >
              <p className="font-medium text-texto-primario">
                Esta operación no cabe en un turno
              </p>
              <p>
                Requiere {formatearHoras(horasNumero)} h y el turno ofrece{' '}
                {formatearHoras(evaluacion.horasCapacidad)} h. Se recomienda repartirla en{' '}
                {Math.ceil(horasNumero / Math.max(evaluacion.horasCapacidad, 0.25))} días.
              </p>
              <Button
                type="button"
                variante="secundario"
                tamano="sm"
                disabled={proponiendoPlan || enviando}
                onClick={() => void proponerPlan()}
                data-testid="proponer-plan-multidia"
              >
                {proponiendoPlan ? 'Calculando días…' : 'Recomendar días'}
              </Button>
              {planVigente ? (
                <div className="flex flex-col gap-2">
                  <p className="text-texto-secundario">
                    Puedes ajustar las fechas. Las horas de cada día ya están repartidas.
                  </p>
                  {planVigente.dias.map((dia, indice) => (
                    <div
                      key={`${indice}-${dia.fecha}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2"
                    >
                      <label className="flex flex-col gap-1 text-xs font-medium text-texto-secundario">
                        Día {indice + 1}
                        <Input
                          type="date"
                          min={hoy}
                          value={dia.fecha}
                          onChange={(evento) => cambiarFechaPlan(indice, evento.target.value)}
                          data-testid={`plan-multidia-fecha-${indice + 1}`}
                        />
                      </label>
                      <span className="pb-2 text-sm font-semibold tabular-nums text-texto-primario">
                        {formatearHoras(dia.horas)} h
                      </span>
                    </div>
                  ))}
                  <p className="text-xs text-texto-secundario">
                    Total: {formatearHoras(planVigente.dias.reduce((total, dia) => total + dia.horas, 0))} h
                  </p>
                  <Button
                    type="button"
                    tamano="sm"
                    disabled={enviando || operacionYaProgramada}
                    onClick={() => void enviarMultidia()}
                    data-testid="guardar-plan-multidia"
                  >
                    {enviando ? 'Guardando…' : `Programar en ${planVigente.dias.length} días`}
                  </Button>
                </div>
              ) : null}
              {errorPlan ? (
                <p role="alert" className="text-xs text-peligro-texto">{errorPlan}</p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <p role="alert" aria-live="assertive" className="min-h-4 text-xs text-peligro-texto">
        {errorFormulario ?? ''}
      </p>
      {reprogramandoRecurso ? (
        <p role="status" className="text-xs text-texto-secundario" data-testid="reprogramando-recurso">
          Guardando el cambio de máquina…
        </p>
      ) : null}
      {mensajeEstado ? (
        <p
          role="status"
          className="rounded-base border border-exito/30 bg-exito-suave px-3 py-2 text-xs text-exito-texto"
          data-testid="mensaje-exito-planeacion"
        >
          {mensajeEstado}
        </p>
      ) : null}

      <DialogFooter className="sticky bottom-0 z-10 border-t border-borde bg-superficie py-2">
        <Button
          type="submit"
          disabled={
            enviando
            || preparando
            || reprogramandoRecurso
            || estadoCompatibilidadSeleccionada === 'incompatible'
            || turnoCerrado
            || errorFecha !== null
            || operacionYaProgramada
            || (!programacion && excedeUnDia)
          }
          data-testid="guardar-asignacion-planeacion"
        >
          {enviando ? 'Guardando…' : programacion ? 'Reprogramar' : 'Programar'}
        </Button>
        {programacion &&
        (programacion.estadoPlaneacion === 'programada' ||
          programacion.estadoPlaneacion === 'bloqueada') &&
        onActivarPreparacion ? (
          <Button
            type="button"
            variante="secundario"
            disabled={enviando || preparando || reprogramandoRecurso}
            onClick={() => void activarPreparacion()}
            data-testid="activar-preparacion-planeacion"
          >
            {preparando ? 'Activando…' : 'Iniciar preparación'}
          </Button>
        ) : null}
      </DialogFooter>

      <DialogoErrorPlaneacion
        error={errorModal}
        onCerrar={() => setErrorModal(null)}
        onActualizarDatos={onActualizarDatos
          ? () => {
              onActualizarDatos();
              setErrorModal(null);
            }
          : undefined}
        onBuscarHueco={onProponerHueco ? () => void buscarHuecoDesdeError() : undefined}
        buscandoHueco={buscandoHueco}
        recursosCompatibles={recursosPorCompatibilidad
          .filter(({ estado }) => estado === 'compatible')
          .map(({ recurso }) => ({
            id: recurso.id,
            codigo: recurso.codigo,
            nombre: recurso.nombre,
          }))}
        onElegirRecurso={(recursoIdElegido) => void elegirRecursoDesdeError(recursoIdElegido)}
        {...(usaOperaciones ? { onElegirOtraOperacion: elegirOtraOperacion } : {})}
        {...(onAbrirProduccion ? { onAbrirProduccion } : {})}
        {...(onLiberarPreparacion
          ? { onLiberarPreparacion: () => void liberarPreparacion() }
          : {})}
        liberandoPreparacion={liberandoPreparacion}
      />
    </form>
  );
}
