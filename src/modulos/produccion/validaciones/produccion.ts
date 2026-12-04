import { z } from 'zod';
import { TURNOS_PLANEACION } from '@/modulos/planeacion/tipos/indice';
import {
  ESTADOS_KANBAN_PRODUCCION,
  MOTIVOS_PAUSA_CATALOGO,
  MOTIVOS_PAUSA_SESION,
} from '@/modulos/produccion/tipos/produccion';
import { esquemaVerificacionInicio } from '@/modulos/produccion/validaciones/corridas';

const ESTADOS_DESTINO_SESION = ['pausada', 'finalizada'] as const;
const MOTIVOS_PAUSA_VALIDOS = [...MOTIVOS_PAUSA_SESION, ...MOTIVOS_PAUSA_CATALOGO] as const;

/**
 * SII-B6.2: la pausa acepta el código del catálogo nuevo o el valor legacy
 * (grandfathering); el checklist de eventos críticos viaja al inicio.
 */
export const esquemaIniciarSesion = z.object({
  ordenId: z.uuid('ID de orden inválido'),
  partidaId: z.uuid('ID de partida inválido'),
  programacionId: z.uuid('ID de programación inválido'),
  verificacion: esquemaVerificacionInicio.optional(),
  corridaId: z.uuid('ID de corrida inválido').nullish(),
}).strict();

export const esquemaReanudarSesion = z.object({
  ordenId: z.uuid('ID de orden inválido'),
  partidaId: z.uuid('ID de partida inválido'),
  programacionId: z.uuid('ID de programación inválido'),
  actualizadoEnEsperado: z.iso.datetime({ offset: true }),
}).strict();

/**
 * Cierre de lote: ítems con piezas y minutos de la sesión. Lo comparten el
 * cierre del operador y el cierre administrativo.
 */
const esquemaItemsIntegrados = z.array(z.object({
  partidaId: z.uuid('ID de partida inválido'),
  piezas: z
    .number()
    .int('Las piezas deben ser un número entero')
    .min(0),
  minutos: z.number().finite().positive('Indica los minutos por ítem').max(1440),
  /** Cierre de lote: consumo del material propio de este ítem. */
  consumo: z.object({
    materialId: z.uuid('ID de material inválido').nullish(),
    cantidadUsada: z.number().finite().min(0),
    cantidadScrap: z.number().finite().min(0),
    motivo: z.string().trim().min(3, 'Indica el motivo del consumo').max(200),
  }).strict().refine(
    (valor) => valor.cantidadUsada + valor.cantidadScrap > 0,
    { message: 'Registra consumo o merma mayor a cero' },
  ).optional(),
}).strict()).min(2, 'La corrida integrada requiere al menos dos ítems').max(200);

export const esquemaCerrarSesion = z
  .object({
    sesionId: z.uuid('ID de sesión inválido'),
    piezasProducidas: z
      .number()
      .int('Las piezas producidas deben ser un número entero')
      .min(0, 'Las piezas producidas no pueden ser negativas'),
    estadoDestino: z.enum(ESTADOS_DESTINO_SESION),
    metaProcesoId: z.uuid('ID de proceso inválido').optional(),
    motivoPausa: z.enum(MOTIVOS_PAUSA_VALIDOS).optional(),
    /** C31/A12: motivo de la demora sobre el tiempo estimado de la operación. */
    motivoExceso: z.enum(['OLVIDE_CERRAR', 'OTRO']).optional(),
    detalleExceso: z.string().trim().min(3, 'Indica el detalle de la demora').max(270).optional(),
    notas: z.string().trim().max(1000, 'Las notas no pueden exceder 1000 caracteres').optional(),
    /** C20: hora real de finalización en formato `datetime-local` (AAAA-MM-DDTHH:mm). */
    horaFin: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Indica la hora real de finalización')
      .optional(),
    /**
     * Cierre sin captura de hora: el servidor registra su `now()` al recibir
     * la solicitud. Evita depender del reloj del equipo del operador.
     */
    usarHoraServidor: z.boolean().optional(),
    /** B7: identificación del setup dentro del tiempo real de la sesión. */
    minutosSetup: z.number().finite().min(0).max(1440).optional(),
    consumo: z.object({
      materialId: z.uuid('ID de material inválido'),
      cantidadUsada: z.number().finite().min(0),
      cantidadScrap: z.number().finite().min(0),
      motivo: z.string().trim().min(3, 'Indica el motivo del consumo').max(200),
    }).strict().refine(
      (valor) => valor.cantidadUsada + valor.cantidadScrap > 0,
      { message: 'Registra consumo o merma mayor a cero' },
    ).optional(),
    /** Cierre de lote: ítems con piezas y minutos de la sesión. */
    itemsIntegrados: esquemaItemsIntegrados.optional(),
  })
  .strict()
  .superRefine((valor, contexto) => {
    if (valor.estadoDestino === 'pausada' && !valor.motivoPausa) {
      contexto.addIssue({
        code: 'custom',
        path: ['motivoPausa'],
        message: 'El motivo de pausa es requerido',
      });
    }
    if (valor.estadoDestino === 'pausada' && valor.consumo) {
      contexto.addIssue({
        code: 'custom',
        path: ['consumo'],
        message: 'No se debe registrar consumo final al pausar',
      });
    }
    if (valor.motivoExceso && !valor.detalleExceso) {
      contexto.addIssue({
        code: 'custom',
        path: ['detalleExceso'],
        message: 'Indica el detalle del motivo del exceso',
      });
    }
  });

/**
 * C17: consumo de piezas del proceso anterior al cerrar una operación posterior
 * al corte. `cantidadUsada` son piezas buenas; `cantidadMerma` las dañadas.
 */
export const esquemaRegistrarConsumoPiezas = z
  .object({
    sesionId: z.uuid('ID de sesión inválido'),
    cantidadUsada: z
      .number()
      .int('Las piezas usadas deben ser un número entero')
      .min(0, 'Las piezas usadas no pueden ser negativas'),
    cantidadMerma: z
      .number()
      .int('La merma debe ser un número entero')
      .min(0, 'La merma no puede ser negativa'),
    motivo: z.string().trim().min(3, 'Indica el motivo del consumo').max(200),
  })
  .strict()
  .refine(
    (valor) => valor.cantidadUsada + valor.cantidadMerma > 0,
    { message: 'Registra piezas usadas o merma mayor a cero', path: ['cantidadUsada'] },
  );

export type RegistrarConsumoPiezasInput = z.infer<typeof esquemaRegistrarConsumoPiezas>;

/**
 * Cierre excepcional por administrador. El servidor resuelve el operador dueño
 * de la sesión; el navegador nunca lo elige y no se pide PIN ajeno.
 */
export const esquemaCerrarSesionSupervisor = z
  .object({
    sesionId: z.uuid('ID de sesión inválido'),
    piezasProducidas: z
      .number()
      .int('Las piezas producidas deben ser un número entero')
      .min(0, 'Las piezas producidas no pueden ser negativas'),
    estadoDestino: z.enum(ESTADOS_DESTINO_SESION),
    metaProcesoId: z.uuid('ID de proceso inválido').optional(),
    motivoPausa: z.enum(MOTIVOS_PAUSA_VALIDOS).optional(),
    /** C31/A12: motivo de la demora sobre el tiempo estimado de la operación. */
    motivoExceso: z.enum(['OLVIDE_CERRAR', 'OTRO']).optional(),
    detalleExceso: z.string().trim().min(3, 'Indica el detalle de la demora').max(270).optional(),
    notas: z.string().trim().max(1000, 'Las notas no pueden exceder 1000 caracteres').optional(),
    minutosSetup: z.number().finite().min(0).max(1440).optional(),
    /** C20: hora real de finalización en formato `datetime-local` (AAAA-MM-DDTHH:mm). */
    horaFin: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Indica la hora real de finalización')
      .optional(),
    /**
     * Cierre sin captura de hora: el servidor registra su `now()` al recibir
     * la solicitud. Evita depender del reloj del equipo del operador.
     */
    usarHoraServidor: z.boolean().optional(),
    /** Cierre administrativo de lote: ítems con piezas y minutos de la sesión. */
    itemsIntegrados: esquemaItemsIntegrados.optional(),
    consumo: z.object({
      materialId: z.uuid('ID de material inválido'),
      cantidadUsada: z.number().finite().min(0),
      cantidadScrap: z.number().finite().min(0),
      motivo: z.string().trim().min(3, 'Indica el motivo del consumo').max(200),
    }).strict().refine(
      (valor) => valor.cantidadUsada + valor.cantidadScrap > 0,
      { message: 'Registra consumo o merma mayor a cero' },
    ).optional(),
  })
  .strict()
  .superRefine((valor, contexto) => {
    if (valor.estadoDestino === 'pausada' && !valor.motivoPausa) {
      contexto.addIssue({
        code: 'custom',
        path: ['motivoPausa'],
        message: 'El motivo de pausa es requerido',
      });
    }
    if (valor.estadoDestino === 'pausada' && valor.consumo) {
      contexto.addIssue({
        code: 'custom',
        path: ['consumo'],
        message: 'No se debe registrar consumo final al pausar',
      });
    }
    if (valor.motivoExceso && !valor.detalleExceso) {
      contexto.addIssue({
        code: 'custom',
        path: ['detalleExceso'],
        message: 'Indica el detalle del motivo del exceso',
      });
    }
  });

export const esquemaPartidaNotaEntrega = z.object({
  partidaId: z.uuid('ID de partida inválido'),
  cantidadEntregada: z.number().positive('La cantidad entregada debe ser mayor a 0'),
}).strict();

export const esquemaCrearNotaEntrega = z.object({
  ordenId: z.uuid('ID de orden inválido'),
  recibidoPor: z.string().trim().min(3, 'El nombre de quien recibe debe tener al menos 3 caracteres'),
  firmaClienteUrl: z.url('La URL de firma no es válida').max(2048).optional(),
  partidas: z.array(esquemaPartidaNotaEntrega).min(1, 'La nota requiere al menos una partida'),
  /** AUD-05: clave de idempotencia del intento de nota. */
  solicitudId: z.uuid('ID de solicitud inválido').optional(),
}).strict();

export const esquemaConsultarTableroProduccion = z.object({
  recursoId: z.uuid('ID de recurso inválido').optional(),
  // OBS-09: cola por área del catálogo de taller (código o su área macro).
  areaCodigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_-]{1,48}$/, 'Código de área inválido')
    .optional(),
  estados: z.array(z.enum(ESTADOS_KANBAN_PRODUCCION)).max(5).optional(),
  /** Lectura puntual de una orden concluida (ficha de solo lectura). */
  ordenId: z.uuid('ID de orden inválido').optional(),
}).strict();

/** Entrada compartida por la ficha concluida y su material utilizado. */
export const esquemaConsultarOrdenConcluida = z.object({
  ordenId: z.uuid('ID de orden inválido'),
}).strict();

/**
 * C23: cierre administrativo de una pausa atrapada en una orden terminada. El
 * administrador elige conservar el tiempo (opcionalmente con horas reales) o
 * descartarlo; las piezas no se tocan.
 */
export const esquemaCerrarPausaHuerfana = z
  .object({
    sesionId: z.uuid('ID de sesión inválido'),
    conservarTiempo: z.boolean({ error: 'Indica si conservas el tiempo de la pausa' }),
    horasReales: z
      .number()
      .finite('Indica las horas reales')
      .positive('Las horas reales deben ser mayores a cero')
      .max(24, 'Las horas reales no pueden superar un día')
      .optional(),
    motivo: z.string().trim().min(3, 'Indica el motivo del cierre').max(500).optional(),
  })
  .strict()
  .refine((valor) => valor.conservarTiempo || valor.horasReales === undefined, {
    message: 'No indiques horas reales si vas a descartar el tiempo',
    path: ['horasReales'],
  });

/**
 * C10: el operador reserva una operación (partida × proceso) para un día de su
 * jornada. La base vuelve a validar capacidad, área y propiedad de la partida.
 */
export const esquemaReclamarProceso = z.object({
  ordenId: z.uuid('ID de orden inválido'),
  partidaId: z.uuid('ID de partida inválido'),
  metaProcesoId: z.uuid('ID de proceso inválido').nullable(),
  fecha: z.iso.date('Fecha inválida'),
  turno: z.enum(TURNOS_PLANEACION).default('matutino'),
}).strict();

export const esquemaMoverReclamo = z.object({
  reclamoId: z.uuid('ID de reclamo inválido'),
  fecha: z.iso.date('Fecha inválida'),
  turno: z.enum(TURNOS_PLANEACION).default('matutino'),
}).strict();

export const esquemaLiberarReclamo = z.object({
  reclamoId: z.uuid('ID de reclamo inválido'),
}).strict();

export const esquemaIniciarProcesoReclamado = z.object({
  reclamoId: z.uuid('ID de reclamo inválido'),
  verificacion: esquemaVerificacionInicio.optional(),
  corridaId: z.uuid('ID de corrida inválido').nullish(),
}).strict();

/** Inicio directo: la reserva se crea dentro de la acción, sin paso de reclamo. */
export const esquemaIniciarProcesoDirecto = z.object({
  ordenId: z.uuid('ID de orden inválido'),
  partidaId: z.uuid('ID de partida inválido'),
  metaProcesoId: z.uuid('ID de proceso inválido').nullable(),
  fecha: z.iso.date('Fecha inválida'),
  turno: z.enum(TURNOS_PLANEACION).default('matutino'),
  verificacion: esquemaVerificacionInicio.optional(),
  corridaId: z.uuid('ID de corrida inválido').nullish(),
}).strict();

export type IniciarSesionInput = z.infer<typeof esquemaIniciarSesion>;
export type ReanudarSesionInput = z.infer<typeof esquemaReanudarSesion>;
/** C20: corrección de avance y hora real de una pausa automática por jornada. */
export const esquemaActualizarAvanceSesion = z.object({
  sesionId: z.uuid('ID de sesión inválido'),
  piezasProducidas: z
    .number()
    .int('Las piezas deben ser un número entero')
    .min(0, 'Las piezas no pueden ser negativas'),
  /** C21: tiempo real que tardó el proceso en este bloque. */
  horasReales: z
    .number()
    .finite('Indica el tiempo real de proceso')
    .min(0, 'El tiempo real no puede ser negativo')
    .max(24, 'El tiempo real no puede superar un día'),
  notas: z.string().trim().max(1000, 'Las notas no pueden exceder 1000 caracteres').optional(),
  materialId: z.uuid('ID de material inválido').nullish(),
  cantidadUsada: z.number().finite().min(0).default(0),
  cantidadScrap: z.number().finite().min(0).default(0),
  motivoConsumo: z.string().trim().min(3, 'Indica el motivo del consumo').max(200).nullish(),
}).strict();

export type CerrarSesionInput = z.infer<typeof esquemaCerrarSesion>;
export type ActualizarAvanceSesionInput = z.infer<typeof esquemaActualizarAvanceSesion>;
export type CerrarSesionSupervisorInput = z.infer<typeof esquemaCerrarSesionSupervisor>;
export type PartidaNotaEntregaInput = z.infer<typeof esquemaPartidaNotaEntrega>;
export type CrearNotaEntregaInput = z.infer<typeof esquemaCrearNotaEntrega>;
export type ConsultarTableroProduccionInput = z.infer<typeof esquemaConsultarTableroProduccion>;
export type ConsultarOrdenConcluidaInput = z.infer<typeof esquemaConsultarOrdenConcluida>;
export type ReclamarProcesoInput = z.infer<typeof esquemaReclamarProceso>;
export type MoverReclamoInput = z.infer<typeof esquemaMoverReclamo>;
export type LiberarReclamoInput = z.infer<typeof esquemaLiberarReclamo>;
export type IniciarProcesoReclamadoInput = z.infer<typeof esquemaIniciarProcesoReclamado>;
