import { describe, expect, it } from 'vitest';
import {
  filaANotaEntrega,
  filaAPartidaNotaEntrega,
  filaASesionTrabajo,
  type FilaNotaEntrega,
  type FilaPartidaNotaEntrega,
  type FilaSesionTrabajo,
} from '@/modulos/produccion/tipos/indice';
import {
  esquemaCerrarSesion,
  esquemaCrearNotaEntrega,
  esquemaIniciarSesion,
} from '@/modulos/produccion/validaciones/indice';

const uuidOrden = '11111111-1111-4111-8111-111111111111';
const uuidPartida = '22222222-2222-4222-8222-222222222222';
const uuidProgramacion = '33333333-3333-4333-8333-333333333333';
const uuidSesion = '44444444-4444-4444-8444-444444444444';
const uuidOperador = '55555555-5555-4555-8555-555555555555';
const uuidMaterial = '77777777-7777-4777-8777-777777777777';
const uuidNota = '66666666-6666-4666-8666-666666666666';

describe('esquemas de Producción', () => {
  it('acepta el inicio vinculado a una programación concreta', () => {
    expect(esquemaIniciarSesion.safeParse({
      ordenId: uuidOrden,
      partidaId: uuidPartida,
      programacionId: uuidProgramacion,
    }).success).toBe(true);
  });

  it('rechaza un inicio con UUID inválido o datos no declarados', () => {
    expect(esquemaIniciarSesion.safeParse({
      ordenId: uuidOrden,
      partidaId: 'partida-invalida',
      programacionId: uuidProgramacion,
    }).success).toBe(false);
    expect(esquemaIniciarSesion.safeParse({
      ordenId: uuidOrden,
      partidaId: uuidPartida,
      programacionId: uuidProgramacion,
      operadorId: uuidOperador,
    }).success).toBe(false);
  });

  it('acepta un cierre final con consumo válido', () => {
    const resultado = esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 2,
      estadoDestino: 'finalizada',
      notas: 'Piezas inspeccionadas',
      consumo: {
        materialId: uuidMaterial,
        cantidadUsada: 2,
        cantidadScrap: 0.5,
        motivo: 'Consumo de producción',
      },
    });

    expect(resultado.success).toBe(true);
  });

  it('rechaza piezas fraccionarias: la producción se cuenta en piezas enteras', () => {
    const resultado = esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 2.5,
      estadoDestino: 'finalizada',
      consumo: {
        materialId: uuidMaterial,
        cantidadUsada: 2,
        cantidadScrap: 0.5,
        motivo: 'Consumo de producción',
      },
    });

    expect(resultado.success).toBe(false);
  });

  it('permite finalizar sin consumo propio y sigue rechazando consumo al pausar', () => {
    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'finalizada',
    }).success).toBe(true);

    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'pausada',
      motivoPausa: 'MATERIAL',
    }).success).toBe(true);
  });

  it('rechaza un consumo vacío o un consumo enviado al pausar', () => {
    const consumoVacio = {
      materialId: uuidMaterial,
      cantidadUsada: 0,
      cantidadScrap: 0,
      motivo: 'Consumo de producción',
    };

    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'finalizada',
      consumo: consumoVacio,
    }).success).toBe(false);

    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'pausada',
      motivoPausa: 'MATERIAL',
      consumo: {
        materialId: uuidMaterial,
        cantidadUsada: 1,
        cantidadScrap: 0,
        motivo: 'Consumo de producción',
      },
    }).success).toBe(false);
  });

  it('acepta hasta 200 ítems al cerrar una corrida integrada', () => {
    const items = Array.from({ length: 200 }, (_, indice) => ({
      partidaId: `00000000-0000-4000-8000-${String(indice + 1).padStart(12, '0')}`,
      piezas: 1,
      minutos: 10,
    }));
    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 1,
      estadoDestino: 'finalizada',
      itemsIntegrados: items,
    }).success).toBe(true);
  });

  it('exige los minutos de cada ítem y un consumo válido cuando se declara', () => {
    const base = {
      sesionId: uuidSesion,
      piezasProducidas: 1,
      estadoDestino: 'finalizada' as const,
    };
    expect(esquemaCerrarSesion.safeParse({
      ...base,
      itemsIntegrados: [
        { partidaId: uuidSesion, piezas: 1, minutos: null },
        { partidaId: uuidMaterial, piezas: 1, minutos: 5 },
      ],
    }).success).toBe(false);
    expect(esquemaCerrarSesion.safeParse({
      ...base,
      itemsIntegrados: [
        {
          partidaId: uuidSesion,
          piezas: 1,
          minutos: 5,
          consumo: {
            materialId: uuidMaterial,
            cantidadUsada: 1,
            cantidadScrap: 0,
            motivo: 'Corte del lote',
          },
        },
        { partidaId: uuidMaterial, piezas: 1, minutos: 5 },
      ],
    }).success).toBe(true);
  });

  it('rechaza un PIN de confirmación como campo no declarado', () => {
    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'finalizada',
      pinConfirmacion: '4826',
    }).success).toBe(false);
  });

  it('requiere motivo al pausar y rechaza piezas negativas', () => {
    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: 0,
      estadoDestino: 'pausada',
    }).success).toBe(false);
    expect(esquemaCerrarSesion.safeParse({
      sesionId: uuidSesion,
      piezasProducidas: -1,
      estadoDestino: 'pausada',
      motivoPausa: 'mantenimiento',
    }).success).toBe(false);
  });

  it('acepta una nota parcial sin campos controlados por el servidor', () => {
    const resultado = esquemaCrearNotaEntrega.safeParse({
      ordenId: uuidOrden,
      recibidoPor: 'María López',
      firmaClienteUrl: 'https://ejemplo.test/firmas/nota.png',
      partidas: [{ partidaId: uuidPartida, cantidadEntregada: 1 }],
    });

    expect(resultado.success).toBe(true);
  });

  it('rechaza notas sin partidas, cantidades inválidas o campos de servidor', () => {
    expect(esquemaCrearNotaEntrega.safeParse({
      ordenId: uuidOrden,
      recibidoPor: 'María López',
      partidas: [],
    }).success).toBe(false);
    expect(esquemaCrearNotaEntrega.safeParse({
      ordenId: uuidOrden,
      recibidoPor: 'María López',
      partidas: [{ partidaId: uuidPartida, cantidadEntregada: -1 }],
    }).success).toBe(false);
    expect(esquemaCrearNotaEntrega.safeParse({
      ordenId: uuidOrden,
      recibidoPor: 'María López',
      partidas: [{ partidaId: uuidPartida, cantidadEntregada: 1 }],
      creadoPor: uuidOperador,
    }).success).toBe(false);
  });
});

describe('mappers de Producción', () => {
  const filaSesion: FilaSesionTrabajo = {
    id: uuidSesion,
    orden_id: uuidOrden,
    partida_id: uuidPartida,
    programacion_id: uuidProgramacion,
    operador_id: uuidOperador,
    fecha_inicio: '2026-08-14T15:00:00.000Z',
    fecha_fin: '2026-08-14T22:00:00.000Z',
    fecha_fin_declarada: null,
    pendiente_actualizacion_avance: false,
    sesion_invalida: false,
    costo_hora_interno: 0,
    horas_brutas: 7,
    horas_netas: 6,
    minutos_setup: null,
    piezas_producidas: 4,
    motivo_pausa: 'mantenimiento',
    motivo_pausa_codigo: 'FALLA',
    motivo_pausa_nota: null,
    motivo_exceso: null,
    motivo_exceso_detalle: null,
    recurso_liberado: false,
    recurso_liberado_por: null,
    recurso_liberado_en: null,
    recurso_liberado_correlation_id: null,
    recurso_liberado_reclamos_count: null,
    verificacion_inicio: null,
    corrida_id: null,
    notas: 'Cambio de herramienta',
    estado_sesion: 'pausada',
    creado_en: '2026-08-14T15:00:00.000Z',
    actualizado_en: '2026-08-14T22:00:00.000Z',
  };
  const filaNota: FilaNotaEntrega = {
    id: uuidNota,
    orden_id: uuidOrden,
    folio: 'NE-001001',
    recibido_por: 'María López',
    firma_cliente_url: null,
    es_parcial: true,
    creado_por: uuidOperador,
    creado_en: '2026-08-14T22:00:00.000Z',
    // SII-B7: columnas nuevas de la nota de entrega.
    folio_sii: null,
    entregado_por_id: null,
    recibido_por_id: null,
    solicitud_id: null,
    actualizado_en: '2026-08-14T22:00:00.000Z',
    // B3/AUD-14: anulación administrativa.
    estado: 'VIGENTE',
    motivo_anulacion: null,
    anulada_en: null,
    anulada_por: null,
    anulacion_solicitud_id: null,
    nota_sustituta_id: null,
    fecha_entrega: '2026-08-14T22:00:00.000Z',
  };
  const filaPartidaNota: FilaPartidaNotaEntrega = {
    id: uuidNota,
    nota_entrega_id: uuidNota,
    partida_id: uuidPartida,
    cantidad_solicitada: 10,
    cantidad_entregada: 4,
    // SII-B7: ITxx heredado de la partida.
    codigo_item: null,
  };

  it('mapea sesiones y cantidades numéricas a camelCase', () => {
    expect(filaASesionTrabajo(filaSesion)).toMatchObject({
      programacionId: uuidProgramacion,
      estadoSesion: 'pausada',
      motivoPausa: 'mantenimiento',
      horasNetas: 6,
      piezasProducidas: 4,
    });
  });

  it('mapea una nota y sus renglones sin campos económicos', () => {
    expect(filaANotaEntrega(filaNota)).toMatchObject({
      folio: 'NE-001001',
      esParcial: true,
      recibidoPor: 'María López',
    });
    expect(filaAPartidaNotaEntrega(filaPartidaNota)).toMatchObject({
      cantidadSolicitada: 10,
      cantidadEntregada: 4,
    });
  });

  it('rechaza enumeraciones corruptas en la base', () => {
    expect(() => filaASesionTrabajo({ ...filaSesion, estado_sesion: 'abierta' })).toThrow(
      /estado de sesión: abierta/,
    );
    expect(() => filaASesionTrabajo({ ...filaSesion, motivo_pausa: 'sin_motivo' })).toThrow(
      /motivo de pausa: sin_motivo/,
    );
  });
});
