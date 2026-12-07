import { horasJornadaDia } from '@/modulos/planeacion/utilidades/horario-laboral';

/**
 * C31/A11: traducción de errores de Producción a lenguaje de piso.
 *
 * Ningún mensaje muestra códigos técnicos. Cada entrada dice qué está mal y
 * qué debe revisar el operador. La acción se usa para llevarlo al campo exacto.
 */
export interface DescripcionError {
  mensaje: string;
  campo?: string;
  accion: string;
}

const PALABRAS: Readonly<Record<string, string>> = {
  cantidad: 'La cantidad capturada no es válida',
  consumo: 'El consumo registrado no es válido',
  material: 'El material seleccionado no es válido',
  hora: 'La hora capturada no es válida',
  fecha: 'La fecha capturada no es válida',
  sesion: 'La sesión ya no está disponible para esta operación',
  piezas: 'La cantidad de piezas no es válida',
  primera: 'Falta liberar la primera pieza antes de producir',
  extras: 'La jornada del día ya se completó',
  autorizacion: 'Esta operación necesita autorización',
  permiso: 'No tienes permiso para esta acción',
  vecina: 'Otro operador tiene este recurso ocupado',
  corrida: 'La corrida seleccionada no es válida',
  orden: 'La orden ya no permite esta operación',
};

export const MENSAJES_ERROR_PRODUCCION: Readonly<Record<string, DescripcionError>> = {
  // Cierre y consumo
  cierre_sesion_invalido: { mensaje: 'Faltan datos para cerrar la sesión. Revisa las piezas y el consumo antes de intentarlo.', campo: 'piezas-cierre', accion: 'Revisar piezas' },
  cierre_consumo_invalido: { mensaje: 'El consumo capturado no es válido para este cierre. Revisa el material y las cantidades.', campo: 'material-cierre', accion: 'Revisar material' },
  motivo_exceso_invalido: { mensaje: 'El motivo de la demora no es válido. Elige una opción y escribe el detalle antes de cerrar.', accion: 'Revisar demora' },
  consumo_material_requerido: { mensaje: 'Este proceso necesita registrar el consumo de material antes de finalizar. Captura el material usado y la merma.', campo: 'material-cierre', accion: 'Registrar consumo' },
  consumo_piezas_invalido: { mensaje: 'Captura cuántas piezas usaste del proceso anterior, cuántas salieron mal y el motivo.', campo: 'usado-cierre', accion: 'Revisar consumo de piezas' },
  consumo_piezas_menor_produccion: { mensaje: 'Las piezas usadas del proceso anterior deben ser al menos las que produciste. Ajusta «Usado» o la merma.', campo: 'usado-cierre', accion: 'Corregir usado' },
  cantidad_consumo_invalida: { mensaje: 'La cantidad usada o la merma no son válidas. Deben ser números mayores o iguales a cero y al menos una mayor a cero.', campo: 'usado-cierre', accion: 'Revisar cantidades' },
  motivo_consumo_requerido: { mensaje: 'Falta el motivo del consumo de material. Escríbelo para poder cerrar.', campo: 'motivo-consumo', accion: 'Escribir motivo' },
  material_no_corresponde_partida: { mensaje: 'El material elegido no corresponde a esta partida. Selecciona el material del ítem que aparece preseleccionado.', campo: 'material-cierre', accion: 'Cambiar material' },
  material_no_corresponde_corrida: { mensaje: 'El material elegido no pertenece a la corrida de esta orden. Selecciona el material del ítem.', campo: 'material-cierre', accion: 'Cambiar material' },
  material_inexistente_o_inactivo: { mensaje: 'El material seleccionado ya no está disponible. Elige otro material activo.', campo: 'material-cierre', accion: 'Cambiar material' },
  costo_material_no_configurado: { mensaje: 'El material no tiene costo confirmado. Pide a administración que lo configure antes de cerrar.', accion: 'Avisar a administración' },
  tipo_cambio_no_configurado: { mensaje: 'Falta configurar el tipo de cambio. Pide a administración que lo registre antes de cerrar.', accion: 'Avisar a administración' },
  recurso_sin_equipos: { mensaje: 'No hay una máquina activa disponible para el equipo que pide este proceso en el área configurada. Configura un equipo activo del grupo indicado o corrige el equipo del proceso.', accion: 'Revisar equipos' },
  primera_pieza_pendiente: { mensaje: 'Falta liberar la primera pieza antes de declarar producción. Registra la inspección de la primera pieza.', accion: 'Liberar primera pieza' },
  primera_pieza_rechazada: { mensaje: 'La primera pieza fue rechazada. Corrige el problema y vuelve a liberarla antes de producir.', accion: 'Revisar primera pieza' },
  cantidad_excede_meta_proceso: { mensaje: 'Las piezas declaradas superan lo que falta en esta operación. Baja la cantidad y vuelve a intentarlo.', campo: 'piezas-cierre', accion: 'Corregir piezas' },
  cantidad_excede_disponible_proceso: { mensaje: 'No hay suficientes piezas terminadas por el proceso anterior. Declara solo las piezas que tienes disponibles.', campo: 'piezas-cierre', accion: 'Corregir piezas' },
  cantidad_producida_excede_solicitada: { mensaje: 'La producción superaría la cantidad solicitada de la orden. Baja la cantidad declarada.', campo: 'piezas-cierre', accion: 'Corregir piezas' },
  produccion_solo_ultima_secuencia: { mensaje: 'Este proceso no puede declarar piezas hasta que termine la operación anterior.', accion: 'Esperar proceso anterior' },
  proceso_previo_sin_piezas: { mensaje: 'El proceso anterior aún no ha terminado piezas. Espera a que libere piezas antes de continuar.', accion: 'Esperar proceso anterior' },
  // Hora y jornada
  hora_fin_invalida: { mensaje: 'La hora real de conclusión no es válida. Indica una hora correcta.', campo: 'hora-fin-cierre', accion: 'Corregir hora' },
  fecha_fin_futura: { mensaje: 'La hora de conclusión está adelantada. Ajusta la hora a un momento que ya haya pasado.', campo: 'hora-fin-cierre', accion: 'Corregir hora' },
  fecha_fin_anterior_inicio: { mensaje: 'La hora de conclusión es anterior a la hora en que iniciaste. Ajusta la hora de fin.', campo: 'hora-fin-cierre', accion: 'Corregir hora' },
  horas_reales_exceden_sesion: { mensaje: 'El tiempo declarado supera la duración de este bloque. Corrige la hora de conclusión.', campo: 'hora-fin-cierre', accion: 'Corregir hora' },
  horas_extra_sin_autorizacion: { mensaje: 'El tiempo de esta sesión más lo ya trabajado hoy supera la jornada. Si terminaste antes, corrige la hora de conclusión; si trabajaste de más, justifica el exceso o pide autorización.', campo: 'hora-fin-cierre', accion: 'Corregir hora o justificar' },
  hora_fin_requerida: { mensaje: 'El tiempo de la sesión supera el estimado en más de 1 h. Indica la hora real de conclusión para no cargar tiempo de más.', campo: 'hora-fin-cierre', accion: 'Indicar hora real' },
  motivo_exceso_requerido: { mensaje: 'El tiempo declarado supera el estimado de la operación. Indica el motivo de la demora antes de cerrar.', campo: 'motivo-exceso-cierre', accion: 'Indicar motivo' },
  aprobacion_supervisor_requerida: { mensaje: 'Este cierre supera el umbral de aprobación (más del doble del tiempo estimado y más de una hora de exceso). La solicitud de aprobación quedó enviada; la sesión sigue abierta hasta que un supervisor la apruebe.', accion: 'Esperar aprobación' },
  minutos_setup_exceden_sesion: { mensaje: 'Los minutos de preparación superan el tiempo de la sesión. Baja los minutos de setup.', accion: 'Corregir preparación' },
  preparacion_invalida: { mensaje: 'La preparación de esta operación ya no es válida. Actualiza la ficha y vuelve a intentarlo.', accion: 'Actualizar ficha' },
  // Sesión y orden
  sesion_no_activa: { mensaje: 'Esta sesión ya fue cerrada o no te pertenece. Actualiza la ficha para ver el estado real.', accion: 'Actualizar ficha' },
  sesion_partida_inconsistente: { mensaje: 'La sesión no corresponde a la partida abierta. Actualiza la ficha y vuelve a abrir el proceso.', accion: 'Actualizar ficha' },
  operador_no_asignado_partida: { mensaje: 'Esta partida ya no está asignada a tu operador. Actualiza la ficha; si sigue así, pide a administración que la reasigne.', accion: 'Actualizar ficha' },
  orden_no_en_proceso: { mensaje: 'La orden ya no está en producción, por eso no se puede cerrar la sesión aquí. Actualiza la ficha.', accion: 'Actualizar ficha' },
  programacion_no_en_proceso: { mensaje: 'La operación programada ya no está en marcha. Actualiza la ficha para ver su estado real.', accion: 'Actualizar ficha' },
  programacion_no_preparada: { mensaje: 'La operación primero debe prepararse antes de iniciar. Pide a Planeación que la prepare.', accion: 'Avisar a Planeación' },
  programa_ya_en_proceso: { mensaje: 'Esta operación ya tiene una sesión en marcha. Actualiza la ficha.', accion: 'Actualizar ficha' },
  operador_o_programacion_con_sesion_activa: { mensaje: 'Esta operación ya tiene una sesión activa. Actualiza la ficha antes de intentarlo de nuevo.', accion: 'Actualizar ficha' },
  recurso_no_disponible: { mensaje: 'El equipo asignado no está disponible. Actualiza la ficha o pide a Planeación que asigne otro equipo.', accion: 'Avisar a Planeación' },
  recurso_inexistente: { mensaje: 'El equipo de esta operación ya no existe. Pide a Planeación que reasigne el recurso.', accion: 'Avisar a Planeación' },
  verificacion_inicio_incompleta: { mensaje: 'Falta completar el checklist de inicio antes de operar.', accion: 'Completar checklist' },
  inspeccion_invalida: { mensaje: 'La inspección capturada no es válida. Revisa el resultado y la causa.', accion: 'Revisar inspección' },
  inspeccion_cierre_duplicada: { mensaje: 'La inspección de cierre ya fue registrada. Actualiza la ficha.', accion: 'Actualizar ficha' },
  retrabajo_invalido: { mensaje: 'Los datos del retrabajo no son válidos. Revisa el material y los minutos.', accion: 'Revisar retrabajo' },
  corrida_invalida: { mensaje: 'La corrida elegida no corresponde a esta operación. Abre de nuevo la ficha y selecciona la corrida correcta.', accion: 'Elegir corrida' },
  corrida_ambigua: { mensaje: 'Tienes más de una corrida abierta. Elige una en el panel antes de continuar.', accion: 'Elegir corrida' },
  corrida_no_corresponde: { mensaje: 'La corrida elegida no es de esta orden. Selecciona la correcta.', accion: 'Elegir corrida' },
  sin_permiso_corrida: { mensaje: 'No tienes permiso para crear lotes. Pide a administración que te habilite.', accion: 'Avisar a administración' },
  corrida_calibre_no_confirmable: { mensaje: 'No se pudo confirmar el calibre del material. Actualiza la ficha y vuelve a seleccionar los ítems.', accion: 'Actualizar ficha' },
  corrida_material_incompatible: { mensaje: 'Los ítems elegidos no usan el mismo material y calibre. Selecciona solo ítems compatibles.', accion: 'Elegir ítems' },
  corrida_proceso_inicial_incompatible: { mensaje: 'El proceso elegido no es el primero de todos los ítems. Selecciona el proceso inicial que comparten.', accion: 'Elegir proceso' },
  corrida_items_otra_orden: { mensaje: 'Los ítems elegidos no son de la misma orden. Selecciona ítems de una sola orden.', accion: 'Elegir ítems' },
  corrida_partida_ya_en_lote: { mensaje: 'Una de las piezas ya está en otro lote de este proceso. Abre ese lote para continuar o espera a que termine antes de crear uno nuevo.', accion: 'Ver lotes' },
  corrida_items_invalidos: { mensaje: 'Los ítems del lote no son válidos. Selecciona las piezas de nuevo.', accion: 'Elegir ítems' },
  corrida_item_duplicado: { mensaje: 'Una pieza quedó seleccionada dos veces. Quítala y vuelve a intentarlo.', accion: 'Elegir ítems' },
  corrida_partida_inexistente: { mensaje: 'Una pieza ya no existe en la orden. Actualiza la ficha antes de continuar.', accion: 'Actualizar ficha' },
  corrida_items_incompatibles: { mensaje: 'Los ítems no comparten el mismo equipo. Selecciona piezas compatibles.', accion: 'Elegir ítems' },
  corrida_cantidad_invalida: { mensaje: 'La cantidad de piezas del lote no es válida. Revisa la cantidad de cada ítem.', accion: 'Revisar cantidades' },
  orden_no_creable_corrida: { mensaje: 'La orden ya no permite crear lotes. Actualiza la ficha para ver su estado.', accion: 'Actualizar ficha' },
  proceso_invalido: { mensaje: 'El proceso elegido ya no está disponible. Selecciona otro proceso.', accion: 'Elegir proceso' },
  orden_inexistente: { mensaje: 'La orden ya no existe. Actualiza la ficha y vuelve a abrirla.', accion: 'Actualizar ficha' },
  inicio_sesion_invalido: { mensaje: 'La operación ya no se puede iniciar. Actualiza la ficha para ver por qué.', accion: 'Actualizar ficha' },
  orden_partida_inconsistente: { mensaje: 'La pieza no corresponde a la orden abierta. Actualiza la ficha.', accion: 'Actualizar ficha' },
  reanudacion_invalida: { mensaje: 'Esta pausa ya no se puede reanudar. Actualiza la ficha para ver su estado.', accion: 'Actualizar ficha' },
  orden_no_iniciable: { mensaje: 'La orden todavía no está lista para iniciar. Revisa la preparación y vuelve a intentarlo.', accion: 'Revisar preparación' },
  corrida_sin_proceso_disponible: { mensaje: 'La corrida no tiene un proceso disponible para esta operación. Actualiza la ficha.', accion: 'Actualizar ficha' },
  conflicto_idempotencia: { mensaje: 'Esta acción ya se registró para otra operación. Actualiza la ficha y vuelve a intentarlo desde el panel.', accion: 'Actualizar ficha' },
  desconocido: { mensaje: 'No pudimos completar la acción con los datos actuales. Actualiza la ficha y vuelve a intentarlo.', accion: 'Actualizar ficha' },
  sin_permiso_planeacion: { mensaje: 'No tienes permiso para preparar operaciones. Pide a Planeación que lo haga.', accion: 'Avisar a Planeación' },
  sin_permiso_cierre_integrado: { mensaje: 'No tienes permiso para cerrar esta corrida integrada. Pide ayuda a administración.', accion: 'Avisar a administración' },
};

/** Convierte un código no previsto en una frase entendible, sin mostrar el código. */
function fraseDesdeCodigo(codigo: string): string {
  const palabras = codigo
    .toLowerCase()
    .split('_')
    .filter((palabra) => palabra.length > 0 && palabra !== 'sin' && palabra !== 'no');
  const primera = palabras[0] ?? 'operación';
  const raiz = PALABRAS[primera] ?? PALABRAS[palabras.find((palabra) => PALABRAS[palabra]) ?? ''] ?? primera;
  const detalle = palabras.slice(1).join(' ').replace(/\s+/g, ' ').trim();
  return detalle.length > 0
    ? `${raiz}: revisa ${detalle} y vuelve a intentarlo.`
    : `${raiz}. Revisa los datos y vuelve a intentarlo.`;
}

/**
 * Obs. 2026-11-30: `proceso_excede_jornada` se lanzaba incluso con operaciones
 * de 15 min porque la fecha caía en domingo (jornada 0). El texto genérico
 * hablaba de «más de 8 h» y daba una pista falsa. Se decide por la jornada real
 * del día, no por el código. `capacidad_diaria_insuficiente` es ambiguo entre
 * horas ajenas y duración propia, así que se responde con un texto neutro.
 */
export function describirErrorJornada(codigo: string, fecha?: string): string | null {
  if (!['proceso_excede_jornada', 'capacidad_diaria_insuficiente', 'jornada_cerrada'].includes(codigo)) {
    return null;
  }
  if (!fecha) {
    return 'Ese día no tiene jornada suficiente para esta operación. Revisa la fecha o pide a Planeación que la reprograme.';
  }
  const horas = horasJornadaDia(fecha);
  if (horas === 0) {
    return 'La empresa no labora el domingo. Si la operación ya tiene fecha asignada por Administración, pide que la reprograme; si no, elige un día de lunes a sábado.';
  }
  if (codigo === 'capacidad_diaria_insuficiente') {
    return 'No hay capacidad suficiente ese día para esta reserva. Elige otra fecha o pide a Planeación dividir la operación.';
  }
  if (horas === 4) {
    return 'El sábado hay solo 4 h de jornada y esta operación no cabe. Elige un día laboral o pide a Planeación dividirla.';
  }
  return 'Esta operación necesita más de 8 h y no cabe en un solo día. Pide a Planeación repartirla en varios días.';
}

export function describirErrorProduccion(codigo: string, fecha?: string): DescripcionError {
  const jornada = describirErrorJornada(codigo, fecha);
  if (jornada) return { mensaje: jornada, campo: 'fecha', accion: 'Revisar fecha' };
  return MENSAJES_ERROR_PRODUCCION[codigo] ?? {
    mensaje: fraseDesdeCodigo(codigo),
    accion: 'Revisar datos',
  };
}
