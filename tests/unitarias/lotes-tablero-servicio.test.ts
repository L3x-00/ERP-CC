import { describe, expect, it } from 'vitest';

import {
  agruparLotesPorOrden,
  claveLotePartida,
  mapaLotesPorOperacion,
  obtenerLotesTableroServicio,
  obtenerReferenciasCorridaPorPartida,
} from '@/modulos/produccion/servicios/lotes-tablero-servicio';

const ORDEN = '11111111-1111-4111-8111-111111111111';
const CORRIDA = '22222222-2222-4222-8222-222222222222';
const PROCESO = '33333333-3333-4333-8333-333333333333';
const ITEM1 = '44444444-4444-4444-8444-444444444444';
const ITEM2 = '55555555-5555-4555-8555-555555555555';
const CLIENTE = '66666666-6666-4666-8666-666666666666';

function consulta(datos: Record<string, unknown>[]) {
  let campo: string | null = null;
  let valores: unknown[] = [];
  const objeto = {
    select: () => objeto,
    eq: (nombre: string, valor: unknown) => {
      if (campo === null || campo === nombre) { campo = nombre; valores = [valor]; }
      return objeto;
    },
    in: (nombre: string, lista: unknown[]) => {
      if (campo === null || campo === nombre) { campo = nombre; valores = lista; }
      return objeto;
    },
    neq: () => objeto,
    order: () => objeto,
    range: () => objeto,
    then: (resolver: (valor: unknown) => unknown, rechazar?: (error: unknown) => unknown) => {
      const filas = campo
        ? datos.filter((fila) => valores.includes(fila[campo!]))
        : datos;
      return Promise.resolve({ data: filas, error: null }).then(resolver, rechazar);
    },
  };
  return objeto;
}

function admin(datosPorTabla: Record<string, Record<string, unknown>[]>) {
  return {
    from: (tabla: string) => consulta(datosPorTabla[tabla] ?? []),
  } as never;
}

function adminConRpc(
  datosPorTabla: Record<string, Record<string, unknown>[]>,
  resumen: Record<string, unknown>[],
) {
  return {
    from: (tabla: string) => consulta(datosPorTabla[tabla] ?? []),
    rpc: () => Promise.resolve({ data: resumen, error: null }),
  } as never;
}

const DATOS = {
  corridas: [{
    id: CORRIDA,
    codigo: 'LAS02',
    estado: 'PLANIFICADA',
    orden_id: ORDEN,
    proceso_id: PROCESO,
    cantidad_planificada: '180.0000',
    creado_en: '2026-11-26T00:09:00.000Z',
  }],
  ordenes_produccion: [{
    id: ORDEN,
    folio: 'O-1126_02',
    folio_sii: null,
    cliente_id: CLIENTE,
  }],
  corrida_items: [
    { corrida_id: CORRIDA, partida_id: ITEM1, codigo_item: 'IT01', cantidad: '60.0000' },
    { corrida_id: CORRIDA, partida_id: ITEM2, codigo_item: 'IT02', cantidad: '120.0000' },
  ],
  catalogo_procesos: [{ id: PROCESO, nombre: 'CORTE LASER' }],
  clientes: [{ id: CLIENTE, razon_social: 'Manufacturing Group', nombre_comercial: null }],
  partidas_orden_produccion: [
    { id: ITEM1, area_trabajo_codigo: 'LASER' },
    { id: ITEM2, area_trabajo_codigo: 'LASER' },
  ],
};

describe('lotes visibles en los tableros', () => {
  it('proyecta el lote creado con folio, proceso, ítems y área', async () => {
    const lotes = await obtenerLotesTableroServicio(admin(DATOS), [ORDEN]);

    expect(lotes).toHaveLength(1);
    const lote = lotes[0]!;
    expect(lote.codigo).toBe('LAS02');
    expect(lote.estado).toBe('PLANIFICADA');
    expect(lote.folioOrden).toBe('O-1126_02');
    expect(lote.clienteNombre).toBe('Manufacturing Group');
    expect(lote.procesoNombre).toBe('CORTE LASER');
    expect(lote.areaCodigo).toBe('LASER');
    expect(lote.cantidadPlanificada).toBe(180);
    expect(lote.items.map((item) => item.codigoItem)).toEqual(['IT01', 'IT02']);
  });

  it('relaciona cada ítem con su lote solo para ese proceso', async () => {
    const lotes = await obtenerLotesTableroServicio(admin(DATOS), [ORDEN]);
    const mapa = mapaLotesPorOperacion(lotes);

    expect(mapa.get(claveLotePartida(ITEM1, 'CORTE LASER'))?.codigo).toBe('LAS02');
    expect(mapa.get(claveLotePartida(ITEM2, 'corte laser'))?.codigo).toBe('LAS02');
    expect(mapa.has(claveLotePartida(ITEM1, 'DOB'))).toBe(false);
  });

  it('agrupa los lotes por orden sin perder ninguna corrida', async () => {
    const lotes = await obtenerLotesTableroServicio(admin(DATOS), [ORDEN]);
    const otroLote = { ...lotes[0]!, id: 'otra-corrida', codigo: 'LAS03' };
    const grupos = agruparLotesPorOrden([lotes[0]!, otroLote]);

    expect(grupos).toHaveLength(1);
    expect(grupos[0]!.folioOrden).toBe('O-1126_02');
    expect(grupos[0]!.lotes.map((lote) => lote.codigo)).toEqual(['LAS02', 'LAS03']);
  });

  it('conserva la referencia del lote terminado para etiquetar cada ítem', async () => {
    const referencias = await obtenerReferenciasCorridaPorPartida(admin({
      corrida_items: [
        { corrida_id: CORRIDA, partida_id: ITEM1 },
        { corrida_id: CORRIDA, partida_id: ITEM2 },
      ],
      corridas: [{
        id: CORRIDA, codigo: 'LAS02', estado: 'COMPLETADA',
        proceso_id: PROCESO, creado_en: '2026-11-26T01:00:00.000Z',
      }],
      catalogo_procesos: [{ id: PROCESO, nombre: 'CORTE LASER' }],
    }), [ITEM1, ITEM2]);

    expect(referencias.get(claveLotePartida(ITEM1, 'CORTE LASER'))).toMatchObject({
      codigo: 'LAS02', estado: 'COMPLETADA', cantidadItems: 2,
    });
    expect(referencias.get(claveLotePartida(ITEM2, 'corte laser'))?.codigo).toBe('LAS02');
    expect(referencias.get(claveLotePartida(ITEM1, 'DOB'))).toBeUndefined();
  });

  it('no consulta nada cuando no hay órdenes visibles', async () => {
    const lotes = await obtenerLotesTableroServicio(admin(DATOS), []);
    expect(lotes).toEqual([]);
  });

  it('no etiqueta la corrida terminada de un solo ítem del trabajo independiente', async () => {
    const referencias = await obtenerReferenciasCorridaPorPartida(admin({
      corrida_items: [{ corrida_id: CORRIDA, partida_id: ITEM1 }],
      corridas: [{
        id: CORRIDA, codigo: 'LAS03', estado: 'COMPLETADA',
        proceso_id: PROCESO, creado_en: '2026-11-28T05:59:00.000Z',
      }],
      catalogo_procesos: [{ id: PROCESO, nombre: 'CORTE LASER' }],
    }), [ITEM1]);

    expect(referencias.size).toBe(0);
    expect(referencias.get(claveLotePartida(ITEM1, 'CORTE LASER'))).toBeUndefined();
  });

  it('no muestra como lote la corrida de un solo ítem creada por el inicio independiente', async () => {
    const datos = {
      ...DATOS,
      corridas: [{
        id: CORRIDA, codigo: 'LAS06', estado: 'EN_PROCESO', orden_id: ORDEN,
        proceso_id: PROCESO, cantidad_planificada: '100.0000', creado_en: '2026-11-28T01:24:00.000Z',
      }],
      corrida_items: [
        { id: 'item-1', corrida_id: CORRIDA, partida_id: ITEM1, codigo_item: 'IT01', cantidad: '100.0000' },
      ],
    };
    const lotes = await obtenerLotesTableroServicio(admin(datos), [ORDEN]);
    expect(lotes).toEqual([]);
    // Sin lote, el mapa no marca la operación: la ficha ofrece «Iniciar proceso».
    expect(mapaLotesPorOperacion(lotes).size).toBe(0);

    const referencias = await obtenerReferenciasCorridaPorPartida(admin({
      corrida_items: [{ corrida_id: CORRIDA, partida_id: ITEM1 }],
      corridas: [{
        id: CORRIDA, codigo: 'LAS06', estado: 'EN_PROCESO',
        proceso_id: PROCESO, creado_en: '2026-11-28T01:24:00.000Z',
      }],
      catalogo_procesos: [{ id: PROCESO, nombre: 'CORTE LASER' }],
    }), [ITEM1]);
    expect(referencias.size).toBe(0);
  });

  it('estima el ítem sin programación con el reparto de su tiempo estimado', async () => {
    const datos = {
      ...DATOS,
      partidas_orden_produccion: [
        { id: ITEM1, area_trabajo_codigo: 'LASER', tiempo_estimado_minutos: '12.00' },
        { id: ITEM2, area_trabajo_codigo: 'LASER', tiempo_estimado_minutos: '10.20' },
      ],
      programacion_areas: [{
        id: 'prog-1', partida_id: ITEM1, horas_estimadas: '0.25',
        es_continuacion: false, actualizado_en: '2026-11-26T10:00:00.000Z',
      }],
      metas_proceso_partida: [
        { id: 'meta-1', partida_id: ITEM2 },
        { id: 'meta-2', partida_id: ITEM2 },
      ],
    };

    const [lote] = await obtenerLotesTableroServicio(admin(datos), [ORDEN]);

    // IT01 conserva su AR (0.25 h); IT02 reparte 10.2 min entre 2 metas y cae
    // en el piso de 0.25 h. El lote suma 0.50 h, no 0.25 h.
    expect(lote?.items.map((item) => item.horasEstimadas)).toEqual([0.25, 0.25]);
    expect(lote?.limiteHoras).toBeCloseTo(0.5, 2);
  });

  it('proyecta descripción, material, sesión y primera pieza pendiente de la ficha del lote', async () => {
    const datos = {
      corridas: [{
        id: CORRIDA, codigo: 'LAS05', estado: 'EN_PROCESO', orden_id: ORDEN,
        proceso_id: PROCESO, cantidad_planificada: '180.0000', creado_en: '2026-11-27T00:00:00.000Z',
      }],
      ordenes_produccion: DATOS.ordenes_produccion,
      clientes: DATOS.clientes,
      catalogo_procesos: [{ id: PROCESO, nombre: 'CORTE LASER', requiere_primera_pieza: true }],
      corrida_items: [
        { id: 'item-1', corrida_id: CORRIDA, partida_id: ITEM1, codigo_item: 'IT01', cantidad: '60.0000' },
        { id: 'item-2', corrida_id: CORRIDA, partida_id: ITEM2, codigo_item: 'IT02', cantidad: '120.0000' },
      ],
      partidas_orden_produccion: [
        {
          id: ITEM1, descripcion: 'Pieza A', cantidad_solicitada: '100.0000',
          cantidad_producida: '40.0000', material_id: 'material-1', area_trabajo_codigo: 'LASER',
        },
        {
          id: ITEM2, descripcion: 'Pieza B', cantidad_solicitada: '120.0000',
          cantidad_producida: '0', material_id: 'material-1', area_trabajo_codigo: 'LASER',
        },
      ],
      catalogo_materiales: [{
        id: 'material-1', codigo: 'LAM-CR-14', nombre: 'Acero calibre 14',
        ancho_mm: '1220.0000', largo_mm: '2440.0000',
      }],
      programacion_areas: [
        {
          id: 'prog-1', partida_id: ITEM1, horas_estimadas: '0.25',
          es_continuacion: false, actualizado_en: '2026-11-26T10:00:00.000Z',
        },
        {
          id: 'prog-2', partida_id: ITEM2, horas_estimadas: '0.33',
          es_continuacion: false, actualizado_en: '2026-11-26T11:00:00.000Z',
        },
        {
          id: 'prog-1b', partida_id: ITEM1, horas_estimadas: '0.25',
          es_continuacion: true, actualizado_en: '2026-11-27T10:00:00.000Z',
        },
      ],
      sesiones_trabajo: [{
        id: 'sesion-1', corrida_id: CORRIDA, partida_id: ITEM1, programacion_id: 'prog-1',
        fecha_inicio: '2026-11-27T15:00:00.000Z', fecha_fin: null, estado_sesion: 'activa',
        horas_netas: '0.5', operador_id: 'operador-1', motivo_pausa_codigo: null,
        actualizado_en: '2026-11-27T15:00:00.000Z', pendiente_actualizacion_avance: false,
      }],
      usuarios: [{ id: 'operador-1', nombre_completo: 'Jorge Ramírez' }],
      inspecciones_calidad: [],
    };

    const [lote] = await obtenerLotesTableroServicio(
      adminConRpc(datos, [{
        corrida_id: CORRIDA,
        jornada_horas: 8,
        horas_previas_dia: 2.5,
        horas_lote_dia: 1.25,
      }]),
      [ORDEN],
    );
    expect(lote?.estado).toBe('EN_PROCESO');
    expect(lote?.items[0]).toMatchObject({
      descripcion: 'Pieza A', materialCodigo: 'LAM-CR-14', materialNombre: 'Acero calibre 14',
      anchoMm: 1220, largoMm: 2440, pendientePiezas: 60, hechoPiezas: 40, horasEstimadas: 0.25,
      primeraPiezaPendiente: true,
    });
    expect(lote?.sesion).toMatchObject({
      sesionId: 'sesion-1', partidaId: ITEM1, programacionId: 'prog-1',
      actualizadoEnEsperado: '2026-11-26T10:00:00.000Z',
      estadoSesion: 'activa', operadorNombre: 'Jorge Ramírez', pendienteActualizacionAvance: false,
    });
    expect(lote?.limiteHoras).toBeCloseTo(0.58, 2);
    expect(lote?.jornadaHoras).toBe(8);
    expect(lote?.horasPreviasDia).toBe(2.5);
    expect(lote?.horasLoteDia).toBe(1.25);
  });
});
