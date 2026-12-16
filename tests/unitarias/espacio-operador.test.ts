import { describe, expect, it } from 'vitest';
import { estimarHorasProceso, sesionResumen } from '@/modulos/produccion/servicios/espacio-operador-servicio';
import {
  HORAS_JORNADA_SABADO,
  HORAS_JORNADA_SEMANA,
} from '@/modulos/planeacion/utilidades/horario-laboral';
import {
  accionPrincipal,
  agruparProcesosPorArea,
  agruparProcesosPorOrden,
  agruparProcesosPorOrdenYColumna,
  calcularDisponibilidadProcesos,
  derivarColumnaOrden,
  construirDiasCalendario,
  derivarColumnaProceso,
  derivarUrgenciaProceso,
  diasEntreFechas,
  etiquetaMotivoPausa,
  etiquetasProceso,
  inicioSemana,
  mensajeProcesoNoInicia,
  resumirEspacioOperador,
  resolverAreaRaiz,
  siguientePasoRuteo,
  sumarDias,
  type AreaEspacioOperador,
  type ProcesoEspacioOperador,
  type ReclamoProcesoOperador,
} from '@/modulos/produccion/tipos/indice';

function crearReclamo(
  sobrescribir: Partial<ReclamoProcesoOperador> = {},
): ReclamoProcesoOperador {
  return {
    id: 'reclamo-1',
    ordenId: 'orden-1',
    partidaId: 'partida-1',
    metaProcesoId: 'meta-1',
    programacionId: null,
    reasignacionCorrelationId: null,
    operadorId: 'operador-1',
    fecha: '2026-10-26',
    turno: 'matutino',
    horasEstimadas: 2,
    estado: 'activo',
    creadoEn: '2026-10-25T10:00:00.000Z',
    actualizadoEn: '2026-10-25T10:00:00.000Z',
    ...sobrescribir,
  };
}

function crearProceso(
  sobrescribir: Partial<ProcesoEspacioOperador> = {},
): ProcesoEspacioOperador {
  return {
    id: 'partida-1:meta-1',
    ordenId: 'orden-1',
    folioOrden: 'OP-0001',
    folioSii: 'SII-0001',
    estadoOrden: 'programada',
    estadoSii: 'PLANIFICADA',
    prioridad: 'normal',
    clienteNombre: 'Cliente Uno',
    fechaCompromiso: '2026-10-28',
    fechaOperativa: '2026-10-26',
    notas: null,
    partidaId: 'partida-1',
    codigoPieza: 'PZ-001',
    descripcion: 'Charola',
    cantidadSolicitada: 10,
    cantidadProducida: 0,
    unidadMedida: 'pza',
    esExterno: false,
    proveedorExterno: null,
    material: null,
    areaCodigo: 'CNC',
    areaNombre: 'Corte CNC',
    areaMacro: 'METAL_MECANICA',
    areaColor: '#3b82f6',
    metaProcesoId: 'meta-1',
    procesoNombre: 'Corte',
    secuencia: 1,
    metaPiezas: 10,
    hechoPiezas: 0,
    pendientePiezas: 10,
    porcentaje: 0,
    procesoCompleto: false,
    esFinal: false,
    piezasDisponibles: null,
    procesoPrevioNombre: null,
    horasEstimadas: 2,
    horasAcumuladas: 0,
    programacion: null,
    reclamo: null,
    reclamadoPorMi: false,
    nombreReclamante: null,
    sesionActiva: null,
    ultimaSesion: null,
    sesiones: [],
    avisoSupervision: null,
    motivoBloqueo: null,
    pendienteActualizacionAvance: false,
    procesosRuteo: [],
    archivos: [],
    comentariosOrden: [],
    columna: 'bandeja',
    urgencia: 'normal',
    etiquetas: [],
    puedeIniciar: false,
    puedeReanudar: false,
    motivoNoInicia: null,
    ...sobrescribir,
  };
}

describe('derivarColumnaProceso', () => {
  const base = {
    estadoOrden: 'programada' as const,
    estadoSii: 'PLANIFICADA' as const,
    procesoCompleto: false,
    sesionActiva: false,
    sesionPausada: false,
    pendienteActualizacionAvance: false,
    programacionEstado: null,
    reclamoReasignado: false,
  };

  it('manda a Lista el proceso terminado o la orden completada', () => {
    expect(derivarColumnaProceso({ ...base, procesoCompleto: true })).toBe('lista');
    expect(derivarColumnaProceso({ ...base, estadoOrden: 'completada' })).toBe('lista');
  });

  it('manda a En proceso la sesión activa o la programación en marcha', () => {
    expect(derivarColumnaProceso({ ...base, sesionActiva: true })).toBe('en_proceso');
    expect(derivarColumnaProceso({ ...base, programacionEstado: 'en_proceso' })).toBe('en_proceso');
  });

  it('manda a Pausada la sesión pausada o la programación bloqueada', () => {
    expect(derivarColumnaProceso({ ...base, sesionPausada: true })).toBe('pausada');
    expect(derivarColumnaProceso({ ...base, programacionEstado: 'bloqueada' })).toBe('pausada');
    expect(derivarColumnaProceso({ ...base, estadoOrden: 'pausada' })).toBe('pausada');
  });

  it('C20: manda a Actualizar avance la pausa automática pendiente', () => {
    expect(derivarColumnaProceso({
      ...base,
      sesionPausada: true,
      programacionEstado: 'bloqueada',
      pendienteActualizacionAvance: true,
    })).toBe('actualizar_avance');
  });

  it('manda a Aprobada la orden en borrador o confirmada por el SII', () => {
    expect(derivarColumnaProceso({ ...base, estadoOrden: 'borrador' })).toBe('aprobada');
    expect(derivarColumnaProceso({ ...base, estadoSii: 'CONFIRMADA' })).toBe('aprobada');
  });

  it('deja en Bandeja el resto, sin inventar columnas', () => {
    expect(derivarColumnaProceso(base)).toBe('bandeja');
  });

  it('pone en Bandeja una orden en borrador reservada por reasignación', () => {
    expect(derivarColumnaProceso({
      ...base,
      estadoOrden: 'borrador',
      estadoSii: 'CONFIRMADA',
      reclamoReasignado: true,
    })).toBe('bandeja');
  });

  it('no mueve a Bandeja una reserva que no viene de reasignación', () => {
    expect(derivarColumnaProceso({ ...base, estadoOrden: 'borrador' })).toBe('aprobada');
  });
});

describe('calcularDisponibilidadProcesos', () => {
  it('no restringe la primera operación del ruteo', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 100 },
      { id: 'doblado', secuencia: 2, nombre: 'Doblado', hechoPiezas: 0 },
    ]);

    expect(disponible.get('corte')).toEqual({ disponiblePiezas: null, procesoPrevioNombre: null });
  });

  it('deja avanzar por lotes aunque el proceso anterior siga en curso', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 100 },
      { id: 'doblado', secuencia: 2, nombre: 'Doblado', hechoPiezas: 0 },
    ]);

    expect(disponible.get('doblado')).toEqual({
      disponiblePiezas: 100,
      procesoPrevioNombre: 'Corte',
    });
  });

  it('descuenta las piezas que el proceso actual ya consumió del previo', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 100 },
      { id: 'doblado', secuencia: 2, nombre: 'Doblado', hechoPiezas: 40 },
    ]);

    expect(disponible.get('doblado')?.disponiblePiezas).toBe(60);
  });

  it('descuenta el consumo real y no solo las piezas producidas (C17)', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 100 },
      {
        id: 'doblado',
        secuencia: 2,
        nombre: 'Doblado',
        hechoPiezas: 58,
        consumidoPiezas: 60,
      },
      { id: 'punzonado', secuencia: 3, nombre: 'Punzonado', hechoPiezas: 0 },
    ]);

    // 100 cortadas - 60 tomadas por Doblado (58 buenas + 2 de merma).
    expect(disponible.get('doblado')?.disponiblePiezas).toBe(40);
    // Punzonado ve las 58 piezas buenas que produjo Doblado.
    expect(disponible.get('punzonado')?.disponiblePiezas).toBe(58);
  });

  it('bloquea con cero cuando el proceso previo no ha terminado piezas', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 0 },
      { id: 'doblado', secuencia: 2, nombre: 'Doblado', hechoPiezas: 0 },
    ]);

    expect(disponible.get('doblado')?.disponiblePiezas).toBe(0);
  });

  it('no devuelve disponibilidad negativa si el actual ya consumió el lote', () => {
    const disponible = calcularDisponibilidadProcesos([
      { id: 'corte', secuencia: 1, nombre: 'Corte', hechoPiezas: 100 },
      { id: 'doblado', secuencia: 2, nombre: 'Doblado', hechoPiezas: 100 },
    ]);

    expect(disponible.get('doblado')?.disponiblePiezas).toBe(0);
  });
});

describe('agruparProcesosPorOrden', () => {
  it('junta los ítems y procesos de una misma orden en un solo grupo', () => {
    const grupos = agruparProcesosPorOrden([
      crearProceso({
        id: 'partida-1:meta-1', partidaId: 'partida-1', codigoPieza: 'IT01',
        secuencia: 1, procesoNombre: 'Corte',
      }),
      crearProceso({
        id: 'partida-1:meta-2', partidaId: 'partida-1', codigoPieza: 'IT01',
        secuencia: 2, procesoNombre: 'Doblado',
      }),
      crearProceso({
        id: 'partida-2:meta-1', partidaId: 'partida-2', codigoPieza: 'IT02',
        secuencia: 1, procesoNombre: 'Láser',
      }),
    ]);

    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.items.map((item) => item.codigoPieza)).toEqual(['IT01', 'IT02']);
    expect(grupos[0]?.procesos).toHaveLength(3);
    expect(grupos[0]?.items[0]?.procesos.map((proceso) => proceso.procesoNombre))
      .toEqual(['Corte', 'Doblado']);
  });

  it('separa órdenes distintas y ordena primero la más urgente', () => {
    const grupos = agruparProcesosPorOrden([
      crearProceso({
        ordenId: 'orden-2', folioOrden: 'OP-0002', partidaId: 'partida-3',
        urgencia: 'normal', fechaCompromiso: '2026-11-30',
      }),
      crearProceso({
        ordenId: 'orden-1', folioOrden: 'OP-0001', partidaId: 'partida-1',
        urgencia: 'urgente', fechaCompromiso: '2026-10-26',
      }),
    ]);

    expect(grupos.map((grupo) => grupo.folioOrden)).toEqual(['OP-0001', 'OP-0002']);
  });

  it('el porcentaje del kanban usa el mismo avance que el detalle del proceso', () => {
    const grupos = agruparProcesosPorOrden([
      crearProceso({
        partidaId: 'partida-1', cantidadProducida: 4, cantidadSolicitada: 10,
        hechoPiezas: 4, metaPiezas: 10,
      }),
    ]);

    expect(grupos[0]?.items[0]?.cantidadProducida).toBe(4);
    expect(grupos[0]?.items[0]?.porcentaje).toBe(40);
    expect(grupos[0]?.porcentaje).toBe(40);
  });

  it('si el contador de la partida diverge, manda el avance real del proceso', () => {
    const grupos = agruparProcesosPorOrden([
      crearProceso({
        partidaId: 'partida-1', cantidadProducida: 10, cantidadSolicitada: 10,
        hechoPiezas: 9, metaPiezas: 10,
      }),
    ]);

    expect(grupos[0]?.items[0]?.cantidadProducida).toBe(9);
    expect(grupos[0]?.items[0]?.porcentaje).toBe(90);
    expect(grupos[0]?.porcentaje).toBe(90);
  });

  it('no inventa ítems sin procesos en el conjunto recibido', () => {
    const grupos = agruparProcesosPorOrden([
      crearProceso({ id: 'a', partidaId: 'partida-1', codigoPieza: 'IT01' }),
    ]);

    expect(grupos[0]?.items).toHaveLength(1);
    expect(grupos[0]?.items[0]?.procesos).toHaveLength(1);
  });
});

describe('agruparProcesosPorOrdenYColumna', () => {
  const sesionPausada = {
    id: 'sesion-pausada',
    operadorId: 'operador-1',
    operadorNombre: 'Ana Operadora',
    estadoSesion: 'pausada' as const,
    fechaInicio: '2026-10-26T08:00:00.000Z',
    fechaFin: '2026-10-26T16:00:00.000Z',
    pendienteActualizacionAvance: false,
    sesionInvalida: false,
    recursoLiberado: false,
    recursoLiberadoPor: null,
    recursoLiberadoEn: null,
    recursoLiberadoReclamosCount: null,
    piezasProducidas: 0,
    horasBrutas: 9,
    horasNetas: 8,
    motivoPausa: 'FIN_JORNADA',
    motivoPausaNota: 'Pausa automática al cumplir la jornada del turno.',
    motivoExceso: null,
    motivoExcesoDetalle: null,
    notas: null,
    verificacionCompleta: true,
  };

  it('C31/A15: expone las horas brutas de la sesión para explicar el bloque', () => {
    const resumen = sesionResumen(
      {
        ...sesionPausada,
        horasBrutas: 0.55,
        corridaId: null,
      } as unknown as Parameters<typeof sesionResumen>[0],
      {},
      new Map(),
    );
    expect(resumen.horasBrutas).toBe(0.55);
  });

  it('separa la operación pausada de la que sigue en proceso', () => {
    const grupos = agruparProcesosPorOrdenYColumna([
      crearProceso({
        id: 'partida-1:meta-1',
        partidaId: 'partida-1',
        codigoPieza: 'IT01',
        secuencia: 1,
        procesoNombre: 'Corte',
        columna: 'en_proceso',
        sesionActiva: { ...sesionPausada, id: 'sesion-activa', estadoSesion: 'activa', fechaFin: null, motivoPausa: null },
      }),
      crearProceso({
        id: 'partida-1:meta-2',
        partidaId: 'partida-1',
        codigoPieza: 'IT01',
        secuencia: 2,
        procesoNombre: 'Doblado',
        columna: 'pausada',
        ultimaSesion: sesionPausada,
        puedeReanudar: true,
      }),
    ]);

    expect(grupos).toHaveLength(2);
    expect(grupos.map((grupo) => grupo.columna).sort()).toEqual(['en_proceso', 'pausada']);
    const pausado = grupos.find((grupo) => grupo.columna === 'pausada');
    expect(pausado?.procesos.map((proceso) => proceso.id)).toEqual(['partida-1:meta-2']);
    expect(pausado?.items).toHaveLength(1);
  });

  it('mantiene un solo grupo cuando toda la orden comparte columna', () => {
    const grupos = agruparProcesosPorOrdenYColumna([
      crearProceso({ id: 'partida-1:meta-1', columna: 'bandeja' }),
      crearProceso({ id: 'partida-1:meta-2', secuencia: 2, columna: 'bandeja' }),
    ]);

    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.procesos).toHaveLength(2);
  });
});

describe('etiquetaMotivoPausa', () => {
  it('traduce el código de sistema de la pausa automática', () => {
    expect(etiquetaMotivoPausa('FIN_JORNADA')).toBe('Fin de jornada');
    expect(etiquetaMotivoPausa('material_pendiente')).toBe('material_pendiente');
    expect(etiquetaMotivoPausa('PAUSA_ADMIN')).toBe('Pausa administrativa');
    expect(etiquetaMotivoPausa(null)).toBeNull();
  });
});

describe('derivarColumnaOrden', () => {
  it('manda la orden completa a En proceso si algún ítem ya inició', () => {
    expect(derivarColumnaOrden([
      { columna: 'bandeja' },
      { columna: 'en_proceso' },
    ])).toBe('en_proceso');
  });

  it('la manda a Pausada si no hay trabajo activo pero sí una pausa', () => {
    expect(derivarColumnaOrden([
      { columna: 'bandeja' },
      { columna: 'pausada' },
    ])).toBe('pausada');
  });

  it('solo la manda a Lista cuando todos los procesos terminaron', () => {
    expect(derivarColumnaOrden([
      { columna: 'lista' },
      { columna: 'lista' },
    ])).toBe('lista');
    expect(derivarColumnaOrden([
      { columna: 'lista' },
      { columna: 'bandeja' },
    ])).toBe('bandeja');
  });
});

describe('derivarUrgenciaProceso', () => {
  const hoy = '2026-10-25';

  it('marca vencida la fecha ya pasada', () => {
    expect(derivarUrgenciaProceso('2026-10-24', 'normal', hoy)).toBe('vencida');
  });

  it('marca urgente la prioridad urgente o el compromiso de hoy/mañana', () => {
    expect(derivarUrgenciaProceso('2026-11-30', 'urgente', hoy)).toBe('urgente');
    expect(derivarUrgenciaProceso('2026-10-25', 'normal', hoy)).toBe('urgente');
    expect(derivarUrgenciaProceso('2026-10-26', 'normal', hoy)).toBe('urgente');
  });

  it('marca próxima la fecha dentro de 3 días o la prioridad alta', () => {
    expect(derivarUrgenciaProceso('2026-10-28', 'normal', hoy)).toBe('proxima');
    expect(derivarUrgenciaProceso('2026-11-30', 'alta', hoy)).toBe('proxima');
  });

  it('deja normal el resto', () => {
    expect(derivarUrgenciaProceso('2026-11-30', 'normal', hoy)).toBe('normal');
  });
});

describe('utilidades de fecha', () => {
  it('suma días cruzando mes y año sin zonas horarias', () => {
    expect(sumarDias('2026-10-31', 1)).toBe('2026-11-01');
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('calcula el lunes de la semana (domingo cuenta como cierre)', () => {
    expect(inicioSemana('2026-10-25')).toBe('2026-10-19');
    expect(inicioSemana('2026-10-26')).toBe('2026-10-26');
  });

  it('cuenta días entre fechas ISO', () => {
    expect(diasEntreFechas('2026-10-25', '2026-10-28')).toBe(3);
    expect(diasEntreFechas('2026-10-28', '2026-10-25')).toBe(-3);
  });
});

describe('construirDiasCalendario', () => {
  it('suma solo horas reclamadas, ordena y calcula el saldo de la jornada laboral', () => {
    const procesos = [
      crearProceso({ id: 'a', reclamo: crearReclamo({ fecha: '2026-10-26', horasEstimadas: 3 }) }),
      crearProceso({ id: 'b', reclamo: crearReclamo({ id: 'reclamo-2', fecha: '2026-10-26', horasEstimadas: 2.5 }) }),
      crearProceso({ id: 'c', reclamo: crearReclamo({ id: 'reclamo-3', fecha: '2026-10-27', horasEstimadas: 8 }) }),
      crearProceso({ id: 'd', reclamo: null }),
    ];

    const dias = construirDiasCalendario(['2026-10-26', '2026-10-27'], procesos, '2026-10-27');

    expect(dias[0].horasReclamadas).toBe(5.5);
    expect(dias[0].horasJornada).toBe(HORAS_JORNADA_SEMANA);
    expect(dias[0].horasLibres).toBe(2.5);
    expect(dias[0].esHoy).toBe(false);
    expect(dias[0].procesos.map((proceso) => proceso.id)).toEqual(['a', 'b']);
    expect(dias[1].horasReclamadas).toBe(8);
    expect(dias[1].horasJornada).toBe(HORAS_JORNADA_SEMANA);
    expect(dias[1].horasLibres).toBe(0);
    expect(dias[1].esHoy).toBe(true);
  });

  it('aplica la jornada del sábado (4 h) y el domingo cerrado', () => {
    const procesos = [
      crearProceso({ id: 'a', reclamo: crearReclamo({ fecha: '2026-10-31', horasEstimadas: 1 }) }),
    ];

    const dias = construirDiasCalendario(['2026-10-31', '2026-11-01'], procesos, '2026-10-26');

    expect(dias[0].horasJornada).toBe(HORAS_JORNADA_SABADO);
    expect(dias[0].horasLibres).toBe(3);
    expect(dias[1].horasJornada).toBe(0);
    expect(dias[1].horasLibres).toBe(0);
  });

  it('nunca devuelve horas libres negativas', () => {
    const procesos = [
      crearProceso({ id: 'a', reclamo: crearReclamo({ fecha: '2026-10-26', horasEstimadas: 6 }) }),
      crearProceso({ id: 'b', reclamo: crearReclamo({ id: 'reclamo-2', fecha: '2026-10-26', horasEstimadas: 6 }) }),
    ];

    const [dia] = construirDiasCalendario(['2026-10-26'], procesos, '2026-10-25');

    expect(dia.horasReclamadas).toBe(12);
    expect(dia.horasLibres).toBe(0);
  });
});

describe('áreas y etiquetas', () => {
  const areas: AreaEspacioOperador[] = [
    { codigo: 'METAL_MECANICA', nombre: 'Metal mecánica', padreCodigo: null, areaPlaneacion: 'METAL_MECANICA', colorHex: '#111111' },
    { codigo: 'CNC', nombre: 'Corte CNC', padreCodigo: 'METAL_MECANICA', areaPlaneacion: 'METAL_MECANICA', colorHex: '#222222' },
    { codigo: 'LASER', nombre: 'Corte láser', padreCodigo: 'METAL_MECANICA', areaPlaneacion: 'METAL_MECANICA', colorHex: '#333333' },
  ];

  it('resuelve el área raíz caminando la cadena de ancestros', () => {
    expect(resolverAreaRaiz(areas, 'CNC')?.codigo).toBe('METAL_MECANICA');
    expect(resolverAreaRaiz(areas, 'METAL_MECANICA')?.codigo).toBe('METAL_MECANICA');
    expect(resolverAreaRaiz(areas, 'INEXISTENTE')).toBeNull();
    expect(resolverAreaRaiz(areas, null)).toBeNull();
  });

  it('no entra en bucle si el catálogo tiene un ciclo', () => {
    const ciclo: AreaEspacioOperador[] = [
      { codigo: 'A', nombre: 'A', padreCodigo: 'B', areaPlaneacion: null, colorHex: null },
      { codigo: 'B', nombre: 'B', padreCodigo: 'A', areaPlaneacion: null, colorHex: null },
    ];

    expect(resolverAreaRaiz(ciclo, 'A')).not.toBeNull();
  });

  it('agrupa por área macro, suma horas y cuenta urgentes', () => {
    const procesos = [
      crearProceso({ id: 'a', areaMacro: 'METAL_MECANICA', horasEstimadas: 2, urgencia: 'urgente' }),
      crearProceso({ id: 'b', areaMacro: 'METAL_MECANICA', horasEstimadas: 1.5, urgencia: 'normal' }),
      crearProceso({ id: 'c', areaMacro: null, areaCodigo: 'SUELDA', areaNombre: 'Suelda', horasEstimadas: 1, urgencia: 'vencida' }),
    ];

    const grupos = agruparProcesosPorArea(procesos, areas);

    expect(grupos).toHaveLength(2);
    expect(grupos[0]).toMatchObject({
      codigo: 'METAL_MECANICA',
      nombre: 'Metal mecánica',
      horas: 3.5,
      urgentes: 1,
    });
    // «Sin área» siempre queda al final.
    expect(grupos[1]).toMatchObject({ codigo: null, nombre: 'Suelda', horas: 1, urgentes: 1 });
  });

  it('etiqueta urgencia, externo y proceso tomado sin duplicar', () => {
    const vencido = crearProceso({
      urgencia: 'vencida',
      esExterno: true,
      reclamo: crearReclamo({ operadorId: 'otro' }),
      reclamadoPorMi: false,
    });

    expect(etiquetasProceso(vencido)).toEqual(['Vencida', 'Externo', 'Tomado']);
  });
});

describe('resumirEspacioOperador', () => {
  it('cuenta columnas, urgentes y horas reservadas para hoy', () => {
    const procesos = [
      crearProceso({ id: 'a', columna: 'aprobada', urgencia: 'urgente', reclamo: crearReclamo({ fecha: '2026-10-25', horasEstimadas: 1.25 }) }),
      crearProceso({ id: 'b', columna: 'bandeja' }),
      crearProceso({ id: 'c', columna: 'en_proceso', urgencia: 'vencida' }),
      crearProceso({ id: 'd', columna: 'pausada' }),
      crearProceso({ id: 'e', columna: 'lista', urgencia: 'vencida' }),
    ];

    expect(resumirEspacioOperador(procesos, '2026-10-25')).toEqual({
      total: 5,
      aprobadas: 1,
      enBandeja: 1,
      enProceso: 1,
      pausadas: 1,
      pendientesActualizacion: 0,
      listas: 1,
      urgentes: 2,
      horasReclamadasHoy: 1.25,
    });
  });

  it('C20: cuenta las pausas pendientes de actualizar avance', () => {
    const procesos = [
      crearProceso({ id: 'a', columna: 'actualizar_avance', pendienteActualizacionAvance: true }),
      crearProceso({ id: 'b', columna: 'pausada' }),
    ];
    expect(resumirEspacioOperador(procesos, '2026-10-25').pendientesActualizacion).toBe(1);
  });
});

describe('estimarHorasProceso', () => {
  it('usa las horas ya programadas por Planeación', () => {
    expect(estimarHorasProceso({ tiempo_estimado_minutos: 600 }, { horasEstimadas: 3.5 }, 2, true)).toBe(3.5);
  });

  it('reparte el tiempo estimado de la partida entre sus procesos', () => {
    expect(estimarHorasProceso({ tiempo_estimado_minutos: 600 }, null, 4, true)).toBe(2.5);
  });

  it('deja el mínimo de 0.25 h para no reservar fracciones imposibles', () => {
    expect(estimarHorasProceso({ tiempo_estimado_minutos: 1 }, null, 10, true)).toBe(0.25);
  });
});

describe('siguientePasoRuteo', () => {
  const ruta: ProcesoEspacioOperador['procesosRuteo'] = [
    { id: 'meta-1', secuencia: 1, nombre: 'CORTE LASER', metaPiezas: 10, hechoPiezas: 10, completado: true },
    { id: 'meta-2', secuencia: 2, nombre: 'DOB', metaPiezas: 10, hechoPiezas: 0, completado: false },
  ];

  it('devuelve el primer paso pendiente cuando el proceso concluyó', () => {
    const paso = siguientePasoRuteo(crearProceso({
      procesoCompleto: true,
      procesosRuteo: ruta,
    }));
    expect(paso?.id).toBe('meta-2');
  });

  it('no propone un paso si el proceso sigue abierto o ya está en un lote', () => {
    expect(siguientePasoRuteo(crearProceso({ procesoCompleto: false, procesosRuteo: ruta }))).toBeNull();
    expect(siguientePasoRuteo(crearProceso({
      procesoCompleto: true,
      loteId: 'corrida-1',
      procesosRuteo: ruta,
    }))).toBeNull();
  });
  it('no propone un paso anterior al actual aunque haya quedado incompleto', () => {
    const paso = siguientePasoRuteo(crearProceso({
      procesoCompleto: true,
      secuencia: 2,
      procesosRuteo: [
        { id: 'meta-1', secuencia: 1, nombre: 'CORTE LASER', metaPiezas: 10, hechoPiezas: 4, completado: false },
        { id: 'meta-2', secuencia: 2, nombre: 'DOB', metaPiezas: 4, hechoPiezas: 4, completado: true },
        { id: 'meta-3', secuencia: 3, nombre: 'ACABADO', metaPiezas: 4, hechoPiezas: 0, completado: false },
      ],
    }));
    expect(paso?.id).toBe('meta-3');
  });
});

describe('mensajeProcesoNoInicia', () => {
  it('no devuelve aviso cuando el proceso puede iniciarse', () => {
    expect(mensajeProcesoNoInicia(crearProceso({ puedeIniciar: true }))).toBeNull();
  });

  it('nombra al reclamante y ofrece pedir la liberación o reprogramar', () => {
    const mensaje = mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: false,
      reclamo: crearReclamo({ operadorId: 'otro' }),
      nombreReclamante: 'alex',
      motivoNoInicia: 'Otro operador tiene el proceso',
    }));
    expect(mensaje).toContain('alex');
    expect(mensaje).toContain('libere');
    expect(mensaje).toContain('reprograma');
  });

  it('explica una sesión en marcha e indica continuarla o pedir que la cierren', () => {
    const mensaje = mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: false,
      sesionActiva: {
        id: 'sesion-1',
        operadorId: 'operador-2',
        operadorNombre: 'María',
        estadoSesion: 'activa',
      } as never,
    }));
    expect(mensaje).toContain('María');
    expect(mensaje).toContain('Continúala');
  });

  it('reutiliza el aviso de equipo ocupado y cubre una pausa con avance pendiente', () => {
    const ocupado = 'DOB-01 está ocupado por otra orden. Pide que lo cierren.';
    // El servicio deja `puedeIniciar` en true cuando el equipo lo ocupa otro
    // proceso: el aviso debe salir igual.
    expect(mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: true,
      equipoOcupadoPor: ocupado,
    }))).toBe(ocupado);
    expect(mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: false,
      equipoOcupadoPor: ocupado,
    }))).toBe(ocupado);

    const pendiente = mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: false,
      pendienteActualizacionAvance: true,
      motivoNoInicia: 'Actualiza el avance y la hora real antes de continuar',
    }));
    expect(pendiente).toContain('avance');
  });

  it('conserva el motivo real del servicio cuando el ítem está en un lote', () => {
    const mensaje = mensajeProcesoNoInicia(crearProceso({
      puedeIniciar: false,
      loteId: 'corrida-1',
      loteCodigo: 'LAS09',
      pendienteActualizacionAvance: true,
      motivoNoInicia: 'Actualiza el avance y la hora real antes de continuar',
    }));
    expect(mensaje).toContain('avance pendiente');
    expect(mensaje).toContain('LAS09');
  });
});

describe('accionPrincipal', () => {
  it('prioriza la sesión activa, luego reanudar e iniciar sin paso de reclamar', () => {
    expect(accionPrincipal(crearProceso({ sesionActiva: {} as never })).tipo).toBe('sesion');
    expect(accionPrincipal(crearProceso({ puedeReanudar: true })).tipo).toBe('reanudar');
    expect(accionPrincipal(crearProceso({ puedeIniciar: true })).tipo).toBe('iniciar');
    expect(accionPrincipal(crearProceso()).tipo).toBe('iniciar');
  });

  it('bloquea el proceso tomado por otro operador', () => {
    const accion = accionPrincipal(crearProceso({
      reclamo: crearReclamo({ operadorId: 'otro' }),
    }));

    expect(accion).toMatchObject({ tipo: 'bloqueada', etiqueta: 'Tomado', deshabilitada: true });
  });

  it('no ofrece registrar cierre ni reanudar una sesión ajena', () => {
    const reclamo = crearReclamo({ operadorId: 'otro' });

    expect(accionPrincipal(crearProceso({
      reclamo,
      sesionActiva: {} as never,
      puedeReanudar: true,
    }))).toMatchObject({ tipo: 'bloqueada', etiqueta: 'Tomado', deshabilitada: true });
  });

  it('no ofrece reclamar una operación ya completada', () => {
    const accion = accionPrincipal(crearProceso({ columna: 'lista', procesoNombre: 'Corte' }));

    expect(accion).toMatchObject({ tipo: 'bloqueada', etiqueta: 'Completado' });
  });
});
