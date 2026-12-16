'use client';
import { GuiaSiguiente } from './guia-siguiente';
import { BandejaPiso } from './bandeja-piso';
import type { AvisoPiso } from '../utilidades/tareas-piso';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/compartido/componentes/ui/dialog';
import {
  Activity, ArrowLeft, CheckCircle2, ClipboardList, Clock3, PauseCircle,
} from 'lucide-react';
import {
  ControlPisoPanel,
  type AreaPiso,
  type MaterialPiso,
} from '@/modulos/ordenes/componentes/control-piso-panel';
import type { OrdenConPartidas } from '@/modulos/ordenes/servicios/ordenes-servicio';
import { horasJornadaDia } from '@/modulos/planeacion/utilidades/horario-laboral';
import {
  consultarOcupacionInicioAccion,
  iniciarProcesoDirectoAccion,
  liberarReclamoAccion,
  moverReclamoAccion,
  reclamarProcesoAccion,
  validarOcupacionInicioAccion,
} from '@/modulos/produccion/acciones/espacio-operador';
import { cerrarSesionOperadorAccion } from '@/modulos/produccion/acciones/cerrar-sesion-operador';
import { reanudarSesionOperadorAccion } from '@/modulos/produccion/acciones/reanudar-sesion-operador';
import { cerrarPausaOperadorAccion } from '@/modulos/produccion/acciones/cerrar-pausa-operador';
import { actualizarAvanceSesionAccion } from '@/modulos/produccion/acciones/actualizar-avance-sesion';
import type { MotivoPausaCatalogo } from '@/modulos/produccion/servicios/consultas-b6-servicio';
import type {
  ProcesoEspacioOperador,
  VerificacionInicio,
} from '@/modulos/produccion/tipos/indice';
import {
  mensajeProcesoNoInicia,
  siguientePasoRuteo,
} from '@/modulos/produccion/tipos/indice';
import type { ConsumoMaterialVisible } from '@/modulos/produccion/utilidades/consumo-material-operador';
import { tiempoAcumuladoLegible } from '@/modulos/produccion/utilidades/formato-operador';

import {
  agruparMisProcesosPorOrden,
  filtrarProcesosCubiertosPorLote,
  obtenerMisProcesos,
  resumirMiPanel,
  resumirJornadaDiaria,
  type EstadoMiProceso,
} from '@/modulos/produccion/utilidades/mi-panel-operador';
import {
  DetalleProcesoOperador,
  type AccionesDetalleProceso,
  type ResultadoOperacion,
} from './detalle-proceso-operador';
import { GrupoLotesOrden } from './grupo-lotes-orden';
import { agruparLotesPorOrden } from '@/modulos/produccion/servicios/lotes-tablero-servicio';
import { crearLoteDesdeSugerencia } from '@/modulos/produccion/utilidades/crear-lote-cliente';
import {
  motivoSinSugerenciaLote,
  sugerenciasDeAgrupacion,
  type SugerenciaCorrida,
} from '@/modulos/produccion/utilidades/agrupacion-corridas';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';
import { DialogoChecklistInicio } from './dialogo-checklist-inicio';
import { DialogoConfirmarLote } from './dialogo-confirmar-lote';
import { DialogoDetalleLote } from './dialogo-detalle-lote';
import { DialogoCierreLote } from './dialogo-cierre-lote';
import { DialogoErrorCierre, type DatosErrorCierre } from './dialogo-error-cierre';
import { validarDisponibilidadInicioAccion } from '@/modulos/produccion/acciones/validar-disponibilidad-inicio';
import { mensajeSinDisponibilidad } from '@/modulos/produccion/utilidades/mensaje-disponibilidad';
import { TarjetaOrdenMisProcesos } from './tarjeta-orden-mis-procesos';
import {
  fechaInicioSugerida,
  turnoInicioSugerido,
} from '@/modulos/produccion/utilidades/mi-panel-operador';
interface PropsPaginaMiPanelOperador {
  nombreOperador: string;
  operadorId: string;
  recomendar?: boolean;
  avisosPiso?: AvisoPiso[] | null;
  procesos: ProcesoEspacioOperador[];
  /** Lotes en curso que aún no abren sesión. */
  lotes?: LoteTablero[];
  ordenes: OrdenConPartidas[];
  materiales: MaterialPiso[];
  areas: AreaPiso[];
  motivosPausa: MotivoPausaCatalogo[];
  hoy: string;
  horasReclamadasHoy: number;
  consumos: ConsumoMaterialVisible[];
}

type FiltroEstado = 'todos' | EstadoMiProceso;
type Aviso = { tipo: 'ok' | 'error'; texto: string };

/** Ficha personal: comparte las Server Actions que utiliza EspacioOperador. */
export function PaginaMiPanelOperador({
  nombreOperador,
  operadorId,
  avisosPiso, recomendar,
  procesos,
  lotes = [],
  ordenes,
  materiales,
  areas,
  motivosPausa,
  hoy,
  horasReclamadasHoy,
  consumos,
}: PropsPaginaMiPanelOperador) {
  const enrutador = useRouter();
  const [recientes, recordar] = useState<string[]>([]);
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [procesoSeleccionadoId, setProcesoSeleccionadoId] = useState<string | null>(null);
  const [inicioPendienteId, setInicioPendienteId] = useState<string | null>(null);
  const [corridaInicioId, setCorridaInicioId] = useState<string | null>(null);
  const [inicioFecha, setInicioFecha] = useState('');
  const [inicioTurno, setInicioTurno] = useState('matutino');

  function limpiarInicio(): void {
    setCorridaInicioId(null);
    setInicioPendienteId(null);
    setInicioFecha('');
    setInicioTurno('matutino');
  }
  const [loteAbierto, setLoteAbierto] = useState<LoteTablero | null>(null);
  const [loteCierre, setLoteCierre] = useState<LoteTablero | null>(null);
  const [equipoOcupadoMensaje, setEquipoOcupadoMensaje] = useState<string | null>(null);
  const [errorDisponibilidad, setErrorDisponibilidad] = useState<DatosErrorCierre | null>(null);
  const [procesando, setProcesando] = useState<string | null>(null);
  const [creandoLote, setCreandoLote] = useState<string | null>(null);
  const [sugerenciaPorConfirmar, setSugerenciaPorConfirmar] = useState<SugerenciaCorrida | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const misProcesos = useMemo(
    () => obtenerMisProcesos(procesos, operadorId),
    [procesos, operadorId],
  );
  // Solo se sugieren lotes entre los procesos que este operador puede trabajar.
  const sugerenciasLote = useMemo(
    () => sugerenciasDeAgrupacion(misProcesos.map((item) => item.proceso)),
    [misProcesos],
  );
  const sugerenciaSeleccionada = sugerenciasLote.find((sugerencia) =>
    sugerencia.procesos.some((proceso) => proceso.id === procesoSeleccionadoId)) ?? null;
  const loteActual = loteAbierto
    ? lotes?.find((lote) => lote.id === loteAbierto.id) ?? loteAbierto
    : null;

  async function crearLote(sugerencia: SugerenciaCorrida): Promise<void> {
    if (creandoLote !== null) {
      setAviso({ tipo: 'error', texto: 'Ya se está creando un lote. Espera a que termine.' });
      setSugerenciaPorConfirmar(null);
      return;
    }
    setCreandoLote(sugerencia.clave);
    setAviso(null);
    // La Server Action revalida el pendiente de cada ítem antes de insertar.
    const resultado = await crearLoteDesdeSugerencia(sugerencia);
    setCreandoLote(null);
    setSugerenciaPorConfirmar(null);
    setAviso({ tipo: resultado.exito ? 'ok' : 'error', texto: resultado.mensaje });
    if (resultado.exito) enrutador.refresh();
  }
  const resumen = useMemo(
    () => resumirMiPanel(misProcesos, operadorId),
    [misProcesos, operadorId],
  );
  const jornada = useMemo(
    () => resumirJornadaDiaria(procesos, operadorId, hoy),
    [procesos, operadorId, hoy],
  );
  const horasJornadaHoy = horasJornadaDia(hoy);
  const horasLibresReserva = Math.max(0, horasJornadaHoy - horasReclamadasHoy);
  const porcentajeJornada = horasJornadaHoy > 0
    ? Math.min(100, Math.max(0, jornada.horasConsolidadas / horasJornadaHoy * 100))
    : 0;
  const visibles = useMemo(() => {
    const sinDuplicados = filtrarProcesosCubiertosPorLote(misProcesos, lotes ?? [], operadorId);
    return filtro === 'todos'
      ? sinDuplicados
      : sinDuplicados.filter((item) => item.estado === filtro);
  }, [lotes, misProcesos, filtro, operadorId]);

  // Punto 10: una tarjeta por orden. El filtro se aplica antes de agrupar para
  // que la tarjeta solo muestre los procesos que coinciden con el estado elegido.
  const ordenesVisibles = useMemo(
    () => agruparMisProcesosPorOrden(visibles),
    [visibles],
  );

  const procesoSeleccionado = misProcesos.find(
    ({ proceso }) => proceso.id === procesoSeleccionadoId,
  )?.proceso ?? null;
  // Obs. 2026-12-01: el paso siguiente se busca en todo el tablero (`procesos`),
  // porque `misProcesos` excluye lo reclamado por otros y ocultaría el caso en
  // que otro operador ya tomó el siguiente proceso.
  const pasoSiguiente = procesoSeleccionado ? siguientePasoRuteo(procesoSeleccionado) : null;
  const procesoSiguiente = pasoSiguiente
    ? procesos.find((actual) => (
      actual.partidaId === procesoSeleccionado?.partidaId
      && actual.metaProcesoId === pasoSiguiente.id
    )) ?? null
    : null;
  // El motivo de lote usa la misma lista que las sugerencias de este operador.
  const motivoSinLote = procesoSeleccionado
    ? motivoSinSugerenciaLote(procesoSeleccionado, misProcesos.map((item) => item.proceso))
    : null;
  const ocupacionDetalle = useQuery({
    queryKey: ['produccion', 'ocupacion-inicio', procesoSeleccionado?.id ?? null, hoy],
    queryFn: async () => {
      if (!procesoSeleccionado) return null;
      const respuesta = await consultarOcupacionInicioAccion({
        ordenId: procesoSeleccionado.ordenId,
        partidaId: procesoSeleccionado.partidaId,
        ...(procesoSeleccionado.metaProcesoId
          ? { metaProcesoId: procesoSeleccionado.metaProcesoId }
          : {}),
        fecha: hoy,
        turno: 'matutino',
      });
      if (!respuesta.exito) {
        throw new Error('No se pudo comprobar la disponibilidad de la máquina');
      }
      return respuesta.datos ?? null;
    },
    enabled: procesoSeleccionado !== null,
  });
  const mensajeOcupado = ocupacionDetalle.isError && ocupacionDetalle.data == null
    ? 'No se pudo comprobar la máquina; reintenta antes de iniciar.'
    : ocupacionDetalle.data ?? procesoSeleccionado?.equipoOcupadoPor ?? null;
  const ocupacionLote = useQuery({
    queryKey: ['produccion', 'ocupacion-lote', loteActual?.id ?? null, hoy],
    queryFn: async () => {
      if (!loteActual) return null;
      const nombres = new Set([loteActual.procesoNombre.trim().toLowerCase()]);
      const procesos = loteActual.items
        .map((item) => misProcesos
          .map(({ proceso: actual }) => actual)
          .find((actual) => actual.partidaId === item.partidaId
            && actual.secuencia === 1
            && nombres.has(actual.procesoNombre.trim().toLowerCase())))
        .filter((actual) => actual !== undefined);
      for (const proceso of procesos) {
        const respuesta = await consultarOcupacionInicioAccion({
          ordenId: proceso.ordenId,
          partidaId: proceso.partidaId,
          ...(proceso.metaProcesoId ? { metaProcesoId: proceso.metaProcesoId } : {}),
          fecha: hoy,
          turno: 'matutino',
        });
        if (respuesta.exito && respuesta.datos) return respuesta.datos;
      }
      return null;
    },
    // El aviso solo sirve antes de iniciar: en un lote ya en marcha la máquina
    // está ocupada por el propio lote y el banner confunde al operador.
    enabled: loteActual !== null && loteActual.estado === 'PLANIFICADA',
  });
  const inicioPendiente = misProcesos.find(
    ({ proceso }) => proceso.id === inicioPendienteId,
  )?.proceso ?? null;

  const ordenesDelProceso = useMemo(() => {
    if (!procesoSeleccionado?.reclamadoPorMi) return [];
    return ordenes
      .filter(({ orden }) => orden.id === procesoSeleccionado.ordenId)
      .map((entrada) => ({
        ...entrada,
        partidas: entrada.partidas.filter(
          (partida) => partida.id === procesoSeleccionado.partidaId,
        ),
      }))
      .filter((entrada) => entrada.partidas.length > 0);
  }, [ordenes, procesoSeleccionado]);

  async function ejecutar(
    proceso: ProcesoEspacioOperador,
    accion: () => Promise<ResultadoOperacion>,
    mensajeExito: string,
    opciones: { silenciarEquipoOcupado?: boolean } = {},
  ): Promise<ResultadoOperacion> {
    if (procesando !== null) {
      return { exito: false, error: 'Hay una operación en curso' };
    }
    setProcesando(proceso.id);
    setAviso(null);
    try {
      const resultado = await accion();
      if (!resultado.exito && resultado.codigo === 'recurso_ocupado' && !opciones.silenciarEquipoOcupado) {
        setEquipoOcupadoMensaje(resultado.error);
      } else {
        setAviso(resultado.exito
          ? { tipo: 'ok', texto: mensajeExito }
          : { tipo: 'error', texto: resultado.error });
      }
      if (resultado.exito) enrutador.refresh();
      return resultado;
    } catch {
      const error = 'No se pudo completar la operación. Intenta de nuevo.';
      setAviso({ tipo: 'error', texto: error });
      return { exito: false, error };
    } finally {
      setProcesando(null);
    }
  }

  async function prepararInicio(
    proceso: ProcesoEspacioOperador,
    fecha: string,
    turno: string,
  ): Promise<boolean> {
    if (fecha === '') {
      setAviso({ tipo: 'error', texto: 'Indica la fecha de la jornada antes de iniciar.' });
      return false;
    }
    const ocupacionInicio = await consultarOcupacionInicioAccion({
      ordenId: proceso.ordenId,
      partidaId: proceso.partidaId,
      ...(proceso.metaProcesoId ? { metaProcesoId: proceso.metaProcesoId } : {}),
      fecha,
      turno: turno as 'matutino' | 'vespertino' | 'nocturno',
    });
    if (ocupacionInicio.exito && ocupacionInicio.datos) {
      setEquipoOcupadoMensaje(ocupacionInicio.datos);
      return false;
    }
    const disponibilidad = await validarDisponibilidadInicioAccion({
      ordenId: proceso.ordenId,
      partidaId: proceso.partidaId,
      ...(proceso.metaProcesoId ? { metaProcesoId: proceso.metaProcesoId } : {}),
      ...(proceso.programacion?.id ? { programacionId: proceso.programacion.id } : {}),
    });
    if (disponibilidad.exito && !disponibilidad.datos?.disponible && disponibilidad.datos) {
      setErrorDisponibilidad({
        titulo: 'Sin equipo disponible',
        mensaje: mensajeSinDisponibilidad(disponibilidad.datos),
        etiquetaCerrar: 'Entendido',
      });
      return false;
    }
    if (proceso.equipoOcupadoPor) {
      setEquipoOcupadoMensaje(proceso.equipoOcupadoPor);
      return false;
    }
    if (proceso.reclamo) {
      const ocupacion = await validarOcupacionInicioAccion({ reclamoId: proceso.reclamo.id });
      if (ocupacion.exito && ocupacion.datos?.ocupadoPor) {
        setEquipoOcupadoMensaje(ocupacion.datos.ocupadoPor);
        return false;
      }
    }
    // Obs. 2026-12-01: no se abre el checklist de un proceso reservado por otro
    // operador, con sesión en marcha o con pausa pendiente. El aviso es visible.
    if (!proceso.puedeIniciar) {
      setEquipoOcupadoMensaje(mensajeProcesoNoInicia(proceso));
      return false;
    }
    setInicioFecha(fecha);
    setInicioTurno(turno);
    return true;
  }

  const accionesDetalle: AccionesDetalleProceso = {
    reclamar: (proceso, fecha, turno) => ejecutar(proceso, async () => {
      const resultado = await reclamarProcesoAccion({
        ordenId: proceso.ordenId,
        partidaId: proceso.partidaId,
        metaProcesoId: proceso.metaProcesoId,
        fecha,
        turno,
      });
      return resultado.exito
        ? { exito: true }
        : { exito: false, error: resultado.error };
    }, 'Proceso reservado en tu jornada'),

    mover: (proceso, fecha, turno) => {
      if (!proceso.reclamo) {
        return accionesDetalle.reclamar(proceso, fecha, turno);
      }
      return ejecutar(proceso, async () => {
        const resultado = await moverReclamoAccion({
          reclamoId: proceso.reclamo!.id,
          fecha,
          turno,
        });
        return resultado.exito
          ? { exito: true }
          : { exito: false, error: resultado.error };
      }, 'Reserva movida al nuevo día');
    },

    liberar: (proceso) => {
      if (!proceso.reclamo) {
        return Promise.resolve<ResultadoOperacion>({ exito: false, error: 'El proceso no tiene reserva' });
      }
      return ejecutar(proceso, async () => {
        const resultado = await liberarReclamoAccion({ reclamoId: proceso.reclamo!.id });
        return resultado.exito
          ? { exito: true }
          : { exito: false, error: resultado.error };
      }, 'Reserva liberada');
    },

    iniciar: async (proceso, fecha, turno) => {
      if (procesando !== null || !proceso.puedeIniciar) return;
      if (!(await prepararInicio(proceso, fecha, turno))) return;
      setProcesoSeleccionadoId(null);
      setInicioPendienteId(proceso.id);
    },

    reanudar: (proceso) => {
      if (!proceso.programacion) {
        return Promise.resolve<ResultadoOperacion>({
          exito: false,
          error: 'El proceso no tiene programación para reanudar',
        });
      }
      return ejecutar(proceso, async () => {
        const resultado = await reanudarSesionOperadorAccion({
          ordenId: proceso.ordenId,
          partidaId: proceso.partidaId,
          programacionId: proceso.programacion!.id,
          actualizadoEnEsperado: proceso.programacion!.actualizadoEn,
        });
        return resultado.exito
          ? { exito: true }
          : { exito: false, error: resultado.error };
      }, 'Sesión reanudada y recurso reservado');
    },

    cerrarPausa: (proceso) => {
      const sesion = proceso.ultimaSesion;
      if (!sesion || sesion.estadoSesion !== 'pausada' || sesion.recursoLiberado) {
        return Promise.resolve<ResultadoOperacion>({
          exito: false,
          error: 'El proceso no tiene una pausa vigente',
        });
      }
      return ejecutar(proceso, async () => {
        const resultado = await cerrarPausaOperadorAccion({ sesionId: sesion.id });
        return resultado.exito
          ? { exito: true }
          : { exito: false, error: resultado.error };
      }, 'Pausa cerrada sin producir. Las horas quedan registradas y la operación vuelve a estar disponible.');
    },

    actualizarAvance: (proceso, datos) => ejecutar(proceso, async () => {
      const resultado = await actualizarAvanceSesionAccion(datos);
      return resultado.exito
        ? { exito: true, estadoSesion: resultado.datos?.estadoSesion }
        : { exito: false, error: resultado.error, ...(resultado.codigo ? { codigo: resultado.codigo } : {}) };
    }, 'Avance y hora real actualizados'),

    cerrar: (proceso, datos) => ejecutar(proceso, async () => {
      const resultado = await cerrarSesionOperadorAccion({
        ...datos,
        ...(proceso.metaProcesoId ? { metaProcesoId: proceso.metaProcesoId } : {}),
      });
      if (!resultado.exito) {
        return {
          exito: false,
          error: resultado.error,
          ...(resultado.codigo ? { codigo: resultado.codigo } : {}),
        };
      }
      if (!resultado.datos) {
        return { exito: false, error: 'El cierre no devolvió una confirmación' };
      }
      return { exito: true, datos: resultado.datos };
    }, 'Sesión registrada y recurso liberado'),
  };

  /**
   * Obs. 2026-11-30: «Iniciar proceso» del panel abre directamente el
   * checklist. «Gestionar proceso» sigue abriendo la ficha completa. Si el
   * equipo está ocupado, el botón dice «Ocupado · Ver detalles» y se mantiene
   * ese comportamiento de ficha.
   */
  async function iniciarDesdePanel(proceso: ProcesoEspacioOperador): Promise<void> {
    if (proceso.equipoOcupadoPor) {
      setProcesoSeleccionadoId(proceso.id);
      return;
    }
    if (procesando !== null || !proceso.puedeIniciar) return;
    const listo = await prepararInicio(
      proceso,
      fechaInicioSugerida(proceso, hoy),
      turnoInicioSugerido(proceso),
    );
    if (!listo) return;
    setProcesoSeleccionadoId(null);
    setInicioPendienteId(proceso.id);
  }

  async function abrirLote(lote: LoteTablero, fecha: string, turno: string): Promise<void> {
    const nombres = new Set([lote.procesoNombre.trim().toLowerCase()]);
    const procesosLote = lote.items
      .map((item) => misProcesos
        .map(({ proceso: actual }) => actual)
        .find((actual) => actual.partidaId === item.partidaId
          && actual.secuencia === 1
          && nombres.has(actual.procesoNombre.trim().toLowerCase())))
      .filter((actual): actual is ProcesoEspacioOperador => actual !== undefined);
    const bloqueado = procesosLote.find((actual) => !actual.puedeIniciar);
    if (procesosLote.length !== lote.items.length || bloqueado) {
      setAviso({
        tipo: 'error',
        texto: bloqueado
          ? `${bloqueado.codigoPieza}: ${bloqueado.motivoNoInicia ?? 'no se puede iniciar'}. Revisa los ítems del lote.`
          : 'No se pudieron ubicar todos los ítems del lote desde tu panel.',
      });
      return;
    }
    const proceso = procesosLote[0]!;
    if (!(await prepararInicio(proceso, fecha, turno))) return;
    setLoteAbierto(null);
    setCorridaInicioId(lote.id);
    setInicioPendienteId(proceso.id);
  }

  async function pausarLote(
    lote: LoteTablero,
    datos: { motivoPausa: string; piezasProducidas: number; notas?: string },
  ): Promise<void> {
    if (!lote.sesion) {
      setAviso({ tipo: 'error', texto: 'No hay una sesión de este lote que se pueda pausar.' });
      return;
    }
    if (lote.sesion.operadorId !== operadorId) {
      setAviso({
        tipo: 'error',
        texto: `Esta sesión la está llevando ${lote.sesion.operadorNombre ?? 'otro operador'}. Solo esa persona puede pausarla.`,
      });
      return;
    }
    setProcesando(lote.sesion.sesionId);
    const resultado = await (async () => {
      try {
        return await cerrarSesionOperadorAccion({
          sesionId: lote.sesion!.sesionId,
          piezasProducidas: datos.piezasProducidas,
          estadoDestino: 'pausada',
          motivoPausa: datos.motivoPausa as 'DUDA',
          ...(datos.notas ? { notas: datos.notas } : {}),
        });
      } finally {
        setProcesando(null);
      }
    })();
    setAviso({
      tipo: resultado.exito ? 'ok' : 'error',
      texto: resultado.exito
        ? 'Sesión del lote pausada.'
        : resultado.error ?? 'No se pudo pausar la sesión.',
    });
    if (resultado.exito) {
      setLoteAbierto(null);
      enrutador.refresh();
    }
  }

  async function reanudarLote(lote: LoteTablero): Promise<void> {
    const sesion = lote.sesion;
    if (!sesion?.programacionId) {
      setAviso({ tipo: 'error', texto: 'El lote no tiene una programación válida para reanudar.' });
      return;
    }
    if (sesion.operadorId !== operadorId) {
      setAviso({
        tipo: 'error',
        texto: `Esta sesión la está llevando ${sesion.operadorNombre ?? 'otro operador'}. Solo esa persona puede reanudarla.`,
      });
      return;
    }
    setProcesando(sesion.sesionId);
    const resultado = await (async () => {
      try {
        return await reanudarSesionOperadorAccion({
          ordenId: lote.ordenId,
          partidaId: sesion.partidaId,
          programacionId: sesion.programacionId,
          actualizadoEnEsperado: sesion.actualizadoEnEsperado,
        });
      } finally {
        setProcesando(null);
      }
    })();
    setAviso({
      tipo: resultado.exito ? 'ok' : 'error',
      texto: resultado.exito ? 'Corrida reanudada.' : resultado.error ?? 'No se pudo reanudar.',
    });
    if (resultado.exito) enrutador.refresh();
  }

  function abrirItemDelLote(lote: LoteTablero, partidaId: string): void {
    const procesosDelPanel = misProcesos.map(({ proceso: actual }) => actual);
    const proceso = (partidaId
      ? procesosDelPanel.find((actual) => actual.partidaId === partidaId
        && lote.items.some((item) => item.partidaId === partidaId))
      : null)
      ?? procesosDelPanel.find((actual) => actual.partidaId === lote.sesion?.partidaId
        && lote.items.some((item) => item.partidaId === actual.partidaId));
    if (!proceso) {
      setAviso({ tipo: 'error', texto: 'No se pudo ubicar el ítem en tu panel.' });
      return;
    }
    setLoteAbierto(null);
    setProcesoSeleccionadoId(proceso.id);
  }

  async function confirmarInicio(verificacion: VerificacionInicio): Promise<ResultadoOperacion> {
    if (!inicioPendiente) {
      return { exito: false, error: 'Selecciona un proceso para iniciar' };
    }
    if (inicioFecha === '') {
      return { exito: false, error: 'Indica la fecha de la jornada antes de iniciar.' };
    }
    return ejecutar(inicioPendiente, async () => {
      // Obs. cliente: la reserva la crea la acción; el operador no reclama.
      const resultado = await iniciarProcesoDirectoAccion({
        ordenId: inicioPendiente.ordenId,
        partidaId: inicioPendiente.partidaId,
        metaProcesoId: inicioPendiente.metaProcesoId,
        fecha: inicioFecha,
        turno: inicioTurno as 'matutino' | 'vespertino' | 'nocturno',
        verificacion,
        ...(corridaInicioId ? { corridaId: corridaInicioId } : {}),
      });
      if (!resultado.exito) {
        return {
          exito: false,
          error: resultado.error,
          ...(resultado.codigo ? { codigo: resultado.codigo } : {}),
        };
      }
      limpiarInicio();
      return { exito: true };
    }, 'Sesión iniciada', { silenciarEquipoOcupado: true });
  }

  const indicadores = [
    { titulo: 'Reclamados', valor: resumen.reclamados, icono: ClipboardList },
    { titulo: 'En proceso', valor: resumen.enProceso, icono: Activity },
    { titulo: 'Pendientes', valor: resumen.pendientes, icono: Clock3 },
    { titulo: 'Pausados', valor: resumen.pausados, icono: PauseCircle },
    { titulo: 'Terminados', valor: resumen.terminados, icono: CheckCircle2 },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      {operadorId && recomendar && avisosPiso !== undefined && <GuiaSiguiente key={'guia-' + operadorId}
        procesos={procesos} lotes={lotes} operadorId={operadorId} recientes={recientes} ocupado={procesando !== null}
        abrirLote={setLoteAbierto} iniciar={p => void iniciarDesdePanel(p)} />}
      {operadorId && avisosPiso !== undefined && <BandejaPiso key={operadorId} avisos={avisosPiso}
        procesos={procesos} lotes={lotes} operadorId={operadorId} abrir={({ proceso, lote, avance }) => {
          if (lote) { if (avance) setLoteCierre(lote); else setLoteAbierto(lote); }
          else setProcesoSeleccionadoId(proceso.id);
        }} />}
      <div className="space-y-4">
        <Link
          href="/produccion-piso"
          className="inline-flex items-center gap-2 text-sm text-texto-secundario transition-colors hover:text-acento"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Volver a producción
        </Link>
        <div>
          <h2 className="text-2xl font-bold text-texto-primario">Mi panel</h2>
          <p className="mt-1 text-sm text-texto-secundario">
            Actividad y procesos personales de {nombreOperador}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {indicadores.map((indicador) => {
          const Icono = indicador.icono;
          return (
            <div key={indicador.titulo} className="rounded-lg border border-borde bg-superficie px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-texto-secundario">{indicador.titulo}</span>
                <Icono size={16} className="shrink-0 text-texto-secundario" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums text-texto-primario">
                {indicador.valor}
              </p>
            </div>
          );
        })}
      </div>

      <section aria-label="Jornada de hoy" data-testid="jornada-diaria-operador"
        className="space-y-3 rounded-xl border border-borde bg-superficie p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-texto-primario">Mi jornada de hoy</h3>
            <p className="text-xs text-texto-secundario">{hoy} · trabajo cerrado del día</p>
          </div>
          <p className="text-2xl font-bold tabular-nums text-texto-primario">
            {horasJornadaHoy > 0
              ? `${tiempoAcumuladoLegible(jornada.horasConsolidadas)} / ${tiempoAcumuladoLegible(horasJornadaHoy)}`
              : 'Cerrado'}
          </p>
        </div>
        {horasJornadaHoy > 0 ? (
          <div role="progressbar" aria-label="Horas registradas de la jornada"
            aria-valuemin={0} aria-valuemax={horasJornadaHoy}
            aria-valuenow={Math.min(jornada.horasConsolidadas, horasJornadaHoy)}
            className="h-3 overflow-hidden rounded-full bg-superficie-2">
            <div className="h-full rounded-full bg-acento transition-[width]"
              style={{ width: `${porcentajeJornada}%` }} />
          </div>
        ) : (
          <p className="text-sm text-texto-secundario">La empresa no labora hoy.</p>
        )}
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-texto-secundario">Trabajado hoy</dt>
            <dd className="font-semibold tabular-nums text-texto-primario">{tiempoAcumuladoLegible(jornada.horasConsolidadas)}</dd>
          </div>
          <div><dt className="text-texto-secundario">Reservado hoy (planeación)</dt>
            <dd className="font-semibold tabular-nums text-texto-primario">{tiempoAcumuladoLegible(horasReclamadasHoy)}</dd>
          </div>
          <div><dt className="text-texto-secundario">Libre para reservar</dt>
            <dd className="font-semibold tabular-nums text-texto-primario">{tiempoAcumuladoLegible(horasLibresReserva)}</dd>
          </div>
        </dl>
        {jornada.sesionesActivas > 0 ? (
          <p className="text-xs text-texto-secundario">
            {jornada.sesionesActivas} sesión(es) iniciada(s) hoy aún en curso: su tiempo no está consolidado.
          </p>
        ) : null}
        {jornada.sesionesEntreDias > 0 ? (
          <p className="text-xs text-advertencia-texto">
            {jornada.sesionesEntreDias} sesión(es) que cruzan medianoche no se incluyen en este total parcial.
          </p>
        ) : null}
        <p className="text-xs text-texto-secundario">
          Indicador informativo sobre órdenes visibles, en horario del taller (Tijuana).
          No incluye órdenes archivadas. La reserva es planificación, no tiempo trabajado.
        </p>
      </section>

      {aviso ? (
        <p
          role={aviso.tipo === 'error' ? 'alert' : 'status'}
          className={aviso.tipo === 'error'
            ? 'rounded-lg bg-peligro-suave p-3 text-sm text-peligro-texto'
            : 'rounded-lg bg-exito-suave p-3 text-sm text-exito-texto'}
        >
          {aviso.texto}
        </p>
      ) : null}

      {lotes.length > 0 ? (
        <section
          aria-label="Lotes activos"
          data-testid="lotes-nuevos-mi-panel"
          className="space-y-3 rounded-xl border border-acento/40 bg-acento-suave/20 p-4"
        >
          <div>
            <h3 className="text-base font-semibold text-texto-primario">Lotes activos</h3>
            <p className="text-xs text-texto-secundario">
              Lotes creados que esperan en Bandeja o que ya están en curso.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {agruparLotesPorOrden(lotes).map((grupo) => (
              <GrupoLotesOrden
                key={grupo.ordenId}
                grupo={grupo}
                testIdPrefijo="tarjeta-lote-mi-panel"
                onAbrirLote={(lote) => setLoteAbierto(lote)}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-borde bg-superficie">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-3">
          <div>
            <h3 className="text-base font-semibold text-texto-primario">Mis procesos</h3>
            <p className="text-xs text-texto-secundario">
              {visibles.length} proceso(s) en la vista actual
            </p>
          </div>
          <select
            aria-label="Filtrar mis procesos por estado"
            value={filtro}
            onChange={(evento) => setFiltro(evento.target.value as FiltroEstado)}
            className="min-h-10 rounded-lg border border-borde bg-superficie-2 px-3 text-sm text-texto-primario"
          >
            <option value="todos">Todos los estados</option>
            <option value="en_proceso">En proceso</option>
            <option value="pendiente">Pendientes</option>
            <option value="pausado">Pausados</option>
            <option value="terminado">Terminados</option>
          </select>
        </div>

        {visibles.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <ClipboardList size={32} className="mx-auto text-texto-secundario" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-texto-primario">No hay procesos para mostrar</p>
            <p className="mt-1 text-xs text-texto-secundario">
              Los procesos vinculados a tu actividad aparecerán aquí.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-2">
            {ordenesVisibles.map(({ grupo, procesos }) => (
              <TarjetaOrdenMisProcesos
                key={grupo.ordenId}
                grupo={grupo}
                procesos={procesos}
                hoy={hoy}
                procesando={procesando}
                onIniciar={(proceso) => void iniciarDesdePanel(proceso)}
                onReanudar={(proceso) => void accionesDetalle.reanudar(proceso)}
                onLiberar={(proceso) => void accionesDetalle.liberar(proceso)}
                onGestionar={(proceso) => setProcesoSeleccionadoId(proceso.id)}
              />
            ))}
          </div>
        )}
      </section>

      <Dialog
  open={procesoSeleccionado !== null}
  onOpenChange={(abierto) => {
    if (!abierto && procesando === null) {
      setProcesoSeleccionadoId(null);
    }
  }}
>
    {procesoSeleccionado ? (
      <DialogContent
        className="flex max-h-[92vh] w-[calc(100vw-1rem)] max-w-5xl flex-col gap-4 overflow-y-auto"
        aria-label={`Gestión del proceso ${procesoSeleccionado.folioOrden}`}
      >
        <DialogHeader>
          <DialogTitle>
            Gestionar proceso — {procesoSeleccionado.folioOrden}
          </DialogTitle>
          <DialogDescription>
            {procesoSeleccionado.procesoNombre} · Pieza{' '}
            {procesoSeleccionado.codigoPieza}
          </DialogDescription>
        </DialogHeader>

        <DetalleProcesoOperador
          key={procesoSeleccionado.id}
          proceso={procesoSeleccionado}
          mensajeEquipoOcupado={mensajeOcupado}
          onValidarOcupacion={async (fecha, turno) => {
            if (!procesoSeleccionado) return null;
            const respuesta = await consultarOcupacionInicioAccion({
              ordenId: procesoSeleccionado.ordenId,
              partidaId: procesoSeleccionado.partidaId,
              ...(procesoSeleccionado.metaProcesoId
                ? { metaProcesoId: procesoSeleccionado.metaProcesoId }
                : {}),
              fecha,
              turno: turno as 'matutino' | 'vespertino' | 'nocturno',
            });
            return respuesta.exito ? respuesta.datos ?? null : null;
          }}
          onIniciarSiguiente={async (metaProcesoId) => {
            if (!procesoSeleccionado) return;
            const siguiente = procesos.find((actual) => (
              actual.partidaId === procesoSeleccionado.partidaId
              && actual.metaProcesoId === metaProcesoId
            ));
            if (!siguiente) {
              setAviso({ tipo: 'error', texto: 'No se pudo ubicar la siguiente operación del ítem.' });
              return;
            }
            // Cada operación tiene su propia jornada programada: no arrastrar
            // la fecha de la operación que se acaba de terminar.
            if (!(await prepararInicio(
              siguiente,
              fechaInicioSugerida(siguiente, hoy),
              turnoInicioSugerido(siguiente),
            ))) return;
            setProcesoSeleccionadoId(null);
            setInicioPendienteId(siguiente.id);
          }}
          hoy={hoy}
          soloLectura={false}
          procesando={procesando !== null}
          motivosPausa={motivosPausa}
          acciones={accionesDetalle}
          onCerrar={() => {
            if (procesando === null) setProcesoSeleccionadoId(null);
          }}
          onPausaAutomatica={() => enrutador.refresh()}
          presentacion="integrado"
          materiales={materiales}
          consumos={consumos}
          sugerenciaLote={sugerenciaSeleccionada}
          motivoSinLote={motivoSinLote}
          procesoSiguiente={procesoSiguiente}
          onAbrirSiguiente={procesoSiguiente
            && misProcesos.some((item) => item.proceso.id === procesoSiguiente.id)
            ? () => setProcesoSeleccionadoId(procesoSiguiente.id)
            : undefined}
          onCrearLote={setSugerenciaPorConfirmar}
          creandoLote={creandoLote !== null}
          onIniciarCorridaLote={procesoSeleccionado.loteId
            ? () => {
              const lote = lotes.find((actual) => actual.id === procesoSeleccionado.loteId);
              if (lote) setLoteAbierto(lote);
            }
            : undefined}
        />

        {ordenesDelProceso.length > 0 ? (
          <ControlPisoPanel
            key={`materiales-${procesoSeleccionado.id}`}
            operadorId={operadorId}
            nombreOperador={nombreOperador}
            ordenes={ordenesDelProceso}
            materiales={materiales}
            areas={areas}
            modo="proceso"
            mostrarConsumoMaterial={false}
          />
        ) : (
          <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-secundario">
            Este proceso no tiene una partida operativa disponible para registrar materiales.
          </p>
        )}
      </DialogContent>
    ) : null}
  </Dialog>

      <DialogoDetalleLote
        key={loteAbierto?.id ?? 'sin-lote'}
        lote={loteActual}
        puedeOperar
        operadorId={operadorId}
        procesando={procesando !== null}
        motivosPausa={motivosPausa}
        mensajeEquipoOcupado={loteActual?.estado === 'PLANIFICADA' ? (ocupacionLote.data ?? null) : null}
        onIniciar={abrirLote}
        onPausar={pausarLote}
        onReanudar={reanudarLote}
        onFinalizar={(lote) => {
          setLoteAbierto(null);
          setLoteCierre(lote);
        }}
        onAbrirItem={(partidaId) => {
          if (loteActual) abrirItemDelLote(loteActual, partidaId);
        }}
        onCerrar={() => setLoteAbierto(null)}
      />

      <DialogoCierreLote
        lote={loteCierre
          ? lotes.find((lote) => lote.id === loteCierre.id) ?? loteCierre
          : null}
        onCerrar={() => setLoteCierre(null)}
        onCerrado={(texto) => {
          recordar(loteCierre?.items.map(item => item.partidaId) ?? []);
          setAviso({ tipo: 'ok', texto });
          enrutador.refresh();
        }}
      />

      <DialogoChecklistInicio
        abierto={inicioPendiente !== null}
        procesando={procesando !== null}
        titulo={inicioPendiente
          ? `${inicioPendiente.folioOrden} · ${inicioPendiente.codigoPieza} · ${inicioPendiente.procesoNombre}`
          : 'Inicio de proceso'}
        procesoNombre={inicioPendiente?.procesoNombre}
        areaMacro={inicioPendiente?.areaMacro}
        fecha={inicioFecha || null}
        turno={inicioTurno}
        onAbiertoCambiar={(abierto) => {
          if (!abierto && procesando === null) limpiarInicio();
        }}
        onConfirmar={confirmarInicio}
      />

      <DialogoConfirmarLote
        sugerencia={sugerenciaPorConfirmar}
        procesando={creandoLote !== null}
        onCancelar={() => setSugerenciaPorConfirmar(null)}
        onConfirmar={(sugerencia) => void crearLote(sugerencia)}
      />

      <DialogoErrorCierre
        error={equipoOcupadoMensaje ? {
          titulo: 'No se pudo completar la acción',
          mensaje: equipoOcupadoMensaje,
          etiquetaCerrar: 'Entendido',
        } : null}
        descripcion="Revisa el mensaje para saber cómo continuar."
        testId="error-equipo-ocupado"
        onCerrar={() => setEquipoOcupadoMensaje(null)}
      />

      <DialogoErrorCierre
        error={errorDisponibilidad}
        descripcion="No se abrió el checklist: revisa la configuración indicada antes de iniciar."
        testId="error-disponibilidad-inicio"
        onCerrar={() => setErrorDisponibilidad(null)}
      />

      <p className="text-xs text-texto-secundario">
        Esta vista muestra la actividad disponible en las órdenes actuales.
        El historial de órdenes archivadas aún no está incluido.
      </p>
    </div>
  );
}
