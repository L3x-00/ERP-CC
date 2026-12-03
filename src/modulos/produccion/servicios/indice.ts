export {
  ZONA_HORARIA_TALLER,
  calcularHorasComida,
  calcularHorasSesion,
  fechaHoraLocalTallerAIso,
} from '@/modulos/produccion/servicios/calculo-tiempos-servicio';

export type { CalculoHorasSesion } from '@/modulos/produccion/servicios/calculo-tiempos-servicio';

export {
  notificarInicioProcesoServicio,
  notificarSolicitudProgramacionServicio,
} from '@/modulos/produccion/servicios/notificaciones-produccion-servicio';

export {
  ErrorProduccion,
  actualizarAvanceSesionServicio,
  registrarHoraFinSesionServicio,
  declararHoraFinAhoraServicio,
  limpiarHoraFinSesionServicio,
  iniciarSesionTrabajoServicio,
  reanudarSesionTrabajoServicio,
  cerrarSesionTrabajoServicio,
  cerrarPausaSinProducirServicio,
  lanzarErrorProduccion,
  mensajeErrorSesion,
  registrarConsumoPiezasSesionServicio,
} from '@/modulos/produccion/servicios/sesiones-servicio';

export type {
  ActualizarAvanceSesionInput,
  CodigoErrorProduccion,
  CierreSesionRegistrado,
  ConsumoPiezasRegistrado,
  PausaCerradaRegistrada,
  SesionIniciada,
} from '@/modulos/produccion/servicios/sesiones-servicio';

export {
  autorizarExcesoEstimadoServicio,
  autorizarHorasExtraServicio,
  cambiarEstadoCorridaServicio,
  cerrarJornadaServicio,
  crearCorridaServicio,
  justificarHorasExtraOperadorServicio,
  pausarSesionesJornadaExcedidaServicio,
  registrarJustificacionCierreSesionServicio,
  reclamarRecursoLiberadoServicio,
  resolverExcesoEstimadoServicio,
  resolverSolicitudHorasExtraServicio,
  solicitarAprobacionExcesoEstimadoServicio,
  solicitarHorasExtraOperadorServicio,
} from '@/modulos/produccion/servicios/corridas-servicio';

export type {
  AutorizacionHorasExtraRegistrada,
  JustificacionCierreRegistrada,
  ReclamacionRecurso,
  ResultadoCerrarJornada,
  ResultadoEstadoCorrida,
  SesionJornadaPausada,
} from '@/modulos/produccion/servicios/corridas-servicio';

export { registrarInspeccionServicio } from '@/modulos/produccion/servicios/calidad-servicio';

export {
  obtenerRetrabajosOrdenServicio,
  registrarRetrabajoServicio,
} from '@/modulos/produccion/servicios/retrabajos-servicio';

export {
  obtenerMaterialClienteOrdenServicio,
  obtenerMaterialClienteRevisionServicio,
  registrarConsumoMaterialClienteServicio,
  reemplazarMaterialClienteItemServicio,
} from '@/modulos/produccion/servicios/material-cliente-servicio';

export {
  obtenerItemsCorridaServicio,
  obtenerTiemposIntegradosOrdenServicio,
} from '@/modulos/produccion/servicios/corrida-integrada-servicio';

export {
  obtenerAutorizacionesHoraExtraServicio,
  obtenerCorridasOrdenServicio,
  obtenerInspeccionesOrdenServicio,
  obtenerMotivosPausaServicio,
  obtenerProcesosPisoServicio,
  obtenerRecursosLiberablesServicio,
} from '@/modulos/produccion/servicios/consultas-b6-servicio';

export type {
  AutorizacionHoraExtraDetalle,
  CorridaDetalle,
  InspeccionDetalle,
  RecursoLiberable,
} from '@/modulos/produccion/servicios/consultas-b6-servicio';

export {
  generarNotaEntregaServicio,
  mensajeErrorEntrega,
} from '@/modulos/produccion/servicios/entrega-servicio';

export type { NotaEntregaGenerada } from '@/modulos/produccion/servicios/entrega-servicio';

export {
  codigosAreaFiltrada,
  obtenerDatosTableroProduccionServicio,
  obtenerEstadoKanbanProduccion,
  partidaProduccionCompleta,
} from '@/modulos/produccion/servicios/tablero-produccion-servicio';

export {
  obtenerEspacioOperadorServicio,
  operacionBloqueadaSinSesion,
  estimarHorasProceso,
  etiquetaUrgencia,
  diasParaCompromiso,
} from '@/modulos/produccion/servicios/espacio-operador-servicio';

export type { DatosEspacioOperador } from '@/modulos/produccion/servicios/espacio-operador-servicio';

export {
  agruparLotesPorOrden,
  claveLotePartida,
  mapaLotesPorOperacion,
  obtenerLotesTableroServicio,
  obtenerReferenciasCorridaPorPartida,
} from '@/modulos/produccion/servicios/lotes-tablero-servicio';

export type { GrupoLotesOrden } from '@/modulos/produccion/servicios/lotes-tablero-servicio';

export {
  iniciarProcesoReclamadoServicio,
  liberarReclamoOperadorServicio,
  moverReclamoOperadorServicio,
  reclamarProcesoOperadorServicio,
} from '@/modulos/produccion/servicios/reclamos-operador-servicio';

export type {
  AreaCatalogoProduccion,
  DatosTableroProduccion,
  MetaProcesoAvance,
  OrdenTableroProduccion,
  PartidaTableroProduccion,
} from '@/modulos/produccion/servicios/tablero-produccion-servicio';

export { reabrirOperacionBloqueadaServicio } from '@/modulos/produccion/servicios/reabrir-operacion-servicio';
export type { ReaperturaOperacion } from '@/modulos/produccion/servicios/reabrir-operacion-servicio';

export { registrarMotivoExcesoSesionServicio } from '@/modulos/produccion/servicios/registrar-motivo-exceso-servicio';
export type { MotivoExcesoRegistrado } from '@/modulos/produccion/servicios/registrar-motivo-exceso-servicio';

export { reasignarPartidaServicio } from '@/modulos/produccion/servicios/reasignar-partida-servicio';
export type { ReasignacionPartida } from '@/modulos/produccion/servicios/reasignar-partida-servicio';

export { obtenerConsumosMaterialOrdenServicio } from '@/modulos/produccion/servicios/consumos-orden-servicio';
export type { ConsumoMaterialOrden } from '@/modulos/produccion/servicios/consumos-orden-servicio';

export {
  cerrarPausaHuerfanaServicio,
  obtenerDiagnosticoOrdenServicio,
} from '@/modulos/produccion/servicios/diagnostico-servicio';
export type {
  DiagnosticoOrdenItem,
  PausaHuerfanaCerrada,
} from '@/modulos/produccion/servicios/diagnostico-servicio';

export {
  EXTENSIONES_DOCUMENTO_ORDEN,
  TAMANO_MAXIMO_DOCUMENTO_ORDEN,
  listarDocumentosOrden,
  nombreDocumentoSeguro,
  obtenerOrdenDocumental,
  validarRutaDocumento,
} from '@/modulos/produccion/servicios/documentos-orden-servicio';

export type { OrdenDocumental } from '@/modulos/produccion/servicios/documentos-orden-servicio';

export {
  listarNotasEntregaOrden,
  obtenerDocumentoNotaEntrega,
  resumirLineasNota,
} from '@/modulos/produccion/servicios/nota-entrega-documento-servicio';

export type {
  DocumentoNotaEntrega,
  LineaNotaEntrega,
  NotaEntregaResumen,
  RenglonNotaCrudo,
} from '@/modulos/produccion/servicios/nota-entrega-documento-servicio';
