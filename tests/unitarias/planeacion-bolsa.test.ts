import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import {
  elegirHueco,
  esRecursoCompatibleBolsa,
  horasOperacionSugeridas,
  horasRuteoValidas,
  horasSugeridas,
  obtenerBolsaPlaneacionServicio,
  resolverGrupoRequeridoBolsa,
  siguienteSecuencia,
} from '@/modulos/planeacion/servicios/indice';
import type { CargaCapacidadDiaria } from '@/modulos/planeacion/tipos/indice';

function carga(parcial: Partial<CargaCapacidadDiaria> & {
  recursoId: string;
  fechaProgramada: string;
  turno: CargaCapacidadDiaria['turno'];
  horasDisponibles: number;
}): CargaCapacidadDiaria {
  return {
    area: 'taller',
    horasCapacidad: 8,
    horasProgramadas: 8 - parcial.horasDisponibles,
    horasReales: 0,
    horasExceso: 0,
    porcentajeOcupacion: 0,
    sobrecargado: false,
    ...parcial,
  };
}

type RespuestaLectura = { data: unknown; error: null };

interface ConsultaDeSoloLectura extends PromiseLike<RespuestaLectura> {
  select(columnas: string): ConsultaDeSoloLectura;
  in(campo: string, valores: readonly string[]): ConsultaDeSoloLectura;
  eq(campo: string, valor: unknown): ConsultaDeSoloLectura;
  order(campo: string, opciones: { ascending: boolean }): ConsultaDeSoloLectura;
  maybeSingle(): ConsultaDeSoloLectura;
  insert(datos: unknown): never;
  update(datos: unknown): never;
  upsert(datos: unknown): never;
  delete(): never;
}

function crearClienteDeSoloLectura(
  filasPorTabla: Readonly<Record<string, unknown>>,
): { cliente: SupabaseClient<Database>; operaciones: string[] } {
  const operaciones: string[] = [];

  function consulta(tabla: string): ConsultaDeSoloLectura {
    const respuesta: RespuestaLectura = { data: filasPorTabla[tabla] ?? [], error: null };
    const promesa = Promise.resolve(respuesta);
    const mutacionProhibida = (operacion: string): never => {
      operaciones.push(`${operacion}:${tabla}`);
      throw new Error(`La bolsa no puede ejecutar ${operacion}`);
    };
    const siguiente: ConsultaDeSoloLectura = {
      select(columnas) {
        operaciones.push(`select:${tabla}:${columnas}`);
        return siguiente;
      },
      in(campo) {
        operaciones.push(`in:${tabla}:${campo}`);
        return siguiente;
      },
      eq(campo) {
        operaciones.push(`eq:${tabla}:${campo}`);
        return siguiente;
      },
      order(campo) {
        operaciones.push(`order:${tabla}:${campo}`);
        return siguiente;
      },
      maybeSingle() {
        operaciones.push(`maybeSingle:${tabla}`);
        return siguiente;
      },
      insert() {
        return mutacionProhibida('insert');
      },
      update() {
        return mutacionProhibida('update');
      },
      upsert() {
        return mutacionProhibida('upsert');
      },
      delete() {
        return mutacionProhibida('delete');
      },
      then: promesa.then.bind(promesa),
    };
    return siguiente;
  }

  const cliente = {
    from(tabla: string) {
      operaciones.push(`from:${tabla}`);
      return consulta(tabla);
    },
    rpc(nombre: string) {
      operaciones.push(`rpc:${nombre}`);
      if (nombre !== 'obtener_carga_capacidad_diaria') {
        throw new Error(`La bolsa no puede invocar ${nombre}`);
      }
      return Promise.resolve({
        data: [{
          recurso_id: 'recurso-1',
          area: 'taller',
          fecha_programada: '2026-10-18',
          turno: 'jornada',
          horas_capacidad: 40,
          horas_programadas: 0,
          horas_reales: 0,
          horas_exceso: 0,
          horas_disponibles: 40,
          porcentaje_ocupacion: 0,
          sobrecargado: false,
        }],
        error: null,
      });
    },
  } as unknown as SupabaseClient<Database>;

  return { cliente, operaciones };
}

describe('PLA-05: bolsa de trabajo y huecos', () => {
  it('sugiere horas con mínimo de un cuarto y redondeo a dos decimales', () => {
    expect(horasSugeridas(0)).toBe(0.25);
    expect(horasSugeridas(7)).toBe(0.25);
    expect(horasSugeridas(60)).toBe(1);
    expect(horasSugeridas(90)).toBe(1.5);
    expect(horasSugeridas(95)).toBe(1.58);
  });

  it('usa la duración de la operación del ruteo, no el total de la partida (O-1126_09)', () => {
    // Corte láser 4 h + doblado 3 h: el total de la partida son 7 h, pero cada
    // máquina debe recibir solo su operación.
    expect(horasOperacionSugeridas({
      horasRuteo: 4,
      estimadoMinutos: 420,
      cantidadOperaciones: 2,
    })).toBe(4);
    expect(horasOperacionSugeridas({
      horasRuteo: 3,
      estimadoMinutos: 420,
      cantidadOperaciones: 2,
    })).toBe(3);
    expect(horasRuteoValidas(0)).toBeNull();
    expect(horasRuteoValidas(25)).toBeNull();
    expect(horasRuteoValidas(null)).toBeNull();
  });

  it('solo cae al estimado total cuando la partida tiene una única operación', () => {
    expect(horasOperacionSugeridas({
      horasRuteo: null,
      estimadoMinutos: 120,
      cantidadOperaciones: 1,
    })).toBe(2);
    expect(horasOperacionSugeridas({
      horasRuteo: null,
      estimadoMinutos: 420,
      cantidadOperaciones: 2,
    })).toBeNull();
  });

  it('calcula la siguiente secuencia libre de la partida', () => {
    expect(siguienteSecuencia([])).toBe(1);
    expect(siguienteSecuencia([1, 3, 2])).toBe(4);
  });

  it('elige el primer hueco por fecha y código de recurso', () => {
    const codigos = new Map([['r2', 'B'], ['r1', 'A']]);
    const hueco = elegirHueco(2, [
      carga({ recursoId: 'r2', fechaProgramada: '2026-10-02', turno: 'jornada', horasDisponibles: 3 }),
      carga({ recursoId: 'r1', fechaProgramada: '2026-10-01', turno: 'jornada', horasDisponibles: 4 }),
      carga({ recursoId: 'r1', fechaProgramada: '2026-10-01', turno: 'jornada', horasDisponibles: 1.5 }),
    ], codigos);
    expect(hueco?.carga.recursoId).toBe('r1');
    expect(hueco?.carga.fechaProgramada).toBe('2026-10-01');
    expect(hueco?.horasDisponibles).toBe(4);
  });

  it('descarta huecos saturados o sin capacidad suficiente', () => {
    const codigos = new Map([['r1', 'A'], ['r2', 'B']]);
    expect(elegirHueco(3, [
      carga({ recursoId: 'r1', fechaProgramada: '2026-10-01', turno: 'matutino', horasDisponibles: 2 }),
      carga({
        recursoId: 'r2', fechaProgramada: '2026-10-01', turno: 'matutino',
        horasDisponibles: 6, sobrecargado: true,
      }),
    ], codigos)).toBeNull();
  });

  it('prefiere la fecha más próxima aunque el recurso tenga otro código', () => {
    const codigos = new Map([['r1', 'Z'], ['r2', 'A']]);
    const hueco = elegirHueco(1, [
      carga({ recursoId: 'r2', fechaProgramada: '2026-10-05', turno: 'matutino', horasDisponibles: 5 }),
      carga({ recursoId: 'r1', fechaProgramada: '2026-10-01', turno: 'vespertino', horasDisponibles: 5 }),
    ], codigos);
    expect(hueco?.carga.fechaProgramada).toBe('2026-10-01');
  });

  it('prefiere la fecha compromiso si ese día tiene hueco', () => {
    const codigos = new Map([['r1', 'A'], ['r2', 'B']]);
    const hueco = elegirHueco(2, [
      carga({ recursoId: 'r1', fechaProgramada: '2026-10-21', turno: 'matutino', horasDisponibles: 5 }),
      carga({ recursoId: 'r2', fechaProgramada: '2026-11-28', turno: 'matutino', horasDisponibles: 5 }),
    ], codigos, '2026-11-28');
    expect(hueco?.carga.fechaProgramada).toBe('2026-11-28');
  });

  it('incluye órdenes CONFIRMADA (propuesta aceptada) con su fecha compromiso', async () => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-confirmada',
        folio: 'OP-000042',
        estado: 'borrador',
        estado_sii: 'CONFIRMADA',
        fecha_compromiso_comercial: '2026-11-28T08:00:00Z',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-confirmada',
        codigo_pieza: 'PZA-1',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte'],
        tiempo_estimado_minutos: 120,
      }],
      programacion_areas: [],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01' }],
      metas_proceso_partida: [],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(1);
    expect(bolsa.sugerencias[0]).toMatchObject({
      folio: 'OP-000042',
      fechaCompromiso: '2026-11-28',
    });
  });

  it('solo lee y usa la RPC de capacidad; limita la bolsa a 12 sugerencias (C9.4/P-18)', async () => {    const partidas = Array.from({ length: 30 }, (_, indice) => ({
      id: `partida-${indice + 1}`,
      orden_id: 'orden-1',
      codigo_pieza: `PZA-${indice + 1}`,
      area_trabajo_codigo: 'taller',
      procesos: ['Corte'],
      tiempo_estimado_minutos: 60,
    }));
    const { cliente, operaciones } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'OP-000001',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: partidas,
      programacion_areas: [],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01' }],
      metas_proceso_partida: [],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(12);
    expect(operaciones.filter((operacion) => operacion.startsWith('rpc:'))).toEqual([
      'rpc:obtener_carga_capacidad_diaria',
    ]);
    expect(operaciones.some((operacion) => /^(insert|update|upsert|delete):/.test(operacion))).toBe(false);
  });

  it('lee cada catálogo compartido una sola vez por cálculo', async () => {
    const { cliente, operaciones } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'OP-000001',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'PZA-1',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte'],
        tiempo_estimado_minutos: 60,
      }],
      programacion_areas: [],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01', grupo_equipo_id: null }],
      metas_proceso_partida: [],
    });

    await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    for (const tabla of ['grupos_equipo', 'catalogo_procesos', 'recursos_planeacion']) {
      expect(operaciones.filter((operacion) => operacion === `from:${tabla}`)).toHaveLength(1);
    }
  });

  it('resuelve el grupo de la operación con el mismo orden que la RPC (ruteo → catálogo → estación)', () => {
    const grupoPorProceso = new Map([['corte', 'grupo-proceso']]);
    const grupoPorCodigoRecurso = new Map([['cnc-01', 'grupo-maquina']]);
    const ruteoPorClave = new Map([['item-1:1', 'grupo-ruteo']]);
    const partida = {
      propuesta_item_id: 'item-1',
      procesos: ['Corte'],
      maquina_asignada: 'CNC-01',
    };

    expect(resolverGrupoRequeridoBolsa({
      fila: { id: 'meta-1', partida_id: 'partida-1', secuencia: 1, nombre: 'Corte' },
      partida,
      ruteoPorClave,
      grupoPorProceso,
      grupoPorCodigoRecurso,
    })).toBe('grupo-ruteo');

    expect(resolverGrupoRequeridoBolsa({
      fila: { id: 'meta-2', partida_id: 'partida-1', secuencia: 2, nombre: 'Corte' },
      partida,
      ruteoPorClave,
      grupoPorProceso,
      grupoPorCodigoRecurso,
    })).toBe('grupo-proceso');

    expect(resolverGrupoRequeridoBolsa({
      fila: { id: 'meta-3', partida_id: 'partida-1', secuencia: 3, nombre: 'Doblez' },
      partida,
      ruteoPorClave,
      grupoPorProceso,
      grupoPorCodigoRecurso,
    })).toBe('grupo-maquina');
  });

  it('considera compatible la máquina sin grupo y rechaza sólo una de otro grupo conocido', () => {
    const grupoPorRecurso = new Map<string, string | null>([
      ['sin-grupo', null],
      ['del-grupo', 'grupo-A'],
      ['otro', 'grupo-B'],
    ]);

    expect(esRecursoCompatibleBolsa('sin-grupo', 'grupo-A', grupoPorRecurso)).toBe(true);
    expect(esRecursoCompatibleBolsa('del-grupo', 'grupo-A', grupoPorRecurso)).toBe(true);
    expect(esRecursoCompatibleBolsa('otro', 'grupo-A', grupoPorRecurso)).toBe(false);
    expect(esRecursoCompatibleBolsa('otro', null, grupoPorRecurso)).toBe(true);
  });

  it('punto 5b: no sugiere una máquina de otro grupo y explica el bloqueo con su grupo', async () => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'OP-000001',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'PZA-1',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte'],
        tiempo_estimado_minutos: 60,
        maquina_asignada: null,
        propuesta_item_id: 'item-1',
      }],
      programacion_areas: [],
      metas_proceso_partida: [{
        id: 'meta-1',
        partida_id: 'partida-1',
        secuencia: 1,
        nombre: 'Corte',
      }],
      propuesta_item_ruteo: [],
      catalogo_procesos: [{ codigo: 'Corte', nombre: 'Corte', grupo_equipo_id: 'grupo-A' }],
      grupos_equipo: [{ id: 'grupo-A', nombre: 'CNC' }],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01', grupo_equipo_id: 'grupo-B' }],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(0);
    expect(bolsa.bloqueadasPorEquipo).toHaveLength(1);
    expect(bolsa.bloqueadasPorEquipo[0]).toMatchObject({
      partidaId: 'partida-1',
      grupoRequeridoId: 'grupo-A',
      grupoRequeridoNombre: 'CNC',
    });
    expect(bolsa.bloqueadasPorEquipo[0].motivo).toContain('otro grupo');
  });

  it('punto 5b: sugiere la máquina cuando pertenece al grupo de la operación', async () => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'OP-000001',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'PZA-1',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte'],
        tiempo_estimado_minutos: 60,
        maquina_asignada: null,
        propuesta_item_id: 'item-1',
      }],
      programacion_areas: [],
      metas_proceso_partida: [{
        id: 'meta-1',
        partida_id: 'partida-1',
        secuencia: 1,
        nombre: 'Corte',
      }],
      propuesta_item_ruteo: [],
      catalogo_procesos: [{ codigo: 'Corte', nombre: 'Corte', grupo_equipo_id: 'grupo-A' }],
      grupos_equipo: [{ id: 'grupo-A', nombre: 'CNC' }],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01', grupo_equipo_id: 'grupo-A' }],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.bloqueadasPorEquipo).toHaveLength(0);
    expect(bolsa.sugerencias).toHaveLength(1);
    expect(bolsa.sugerencias[0]).toMatchObject({
      recursoId: 'recurso-1',
      metaProcesoId: 'meta-1',
    });
  });

  it('sugiere el corte con sus 4 h y no las 7 h totales de la partida (O-1126_09)', async () => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'O-1126_09',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'IT01',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte laser', 'Doblado'],
        tiempo_estimado_minutos: 420,
        maquina_asignada: null,
        propuesta_item_id: 'item-1',
      }],
      programacion_areas: [],
      metas_proceso_partida: [
        { id: 'meta-1', partida_id: 'partida-1', secuencia: 1, nombre: 'Corte laser' },
        { id: 'meta-2', partida_id: 'partida-1', secuencia: 2, nombre: 'Doblado' },
      ],
      propuesta_item_ruteo: [
        { item_id: 'item-1', secuencia: 1, grupo_equipo_id: 'grupo-laser', total_horas: 4 },
        { item_id: 'item-1', secuencia: 2, grupo_equipo_id: 'grupo-doblez', total_horas: 3 },
      ],
      catalogo_procesos: [
        { codigo: 'Corte laser', nombre: 'Corte laser', grupo_equipo_id: 'grupo-laser' },
        { codigo: 'Doblado', nombre: 'Doblado', grupo_equipo_id: 'grupo-doblez' },
      ],
      grupos_equipo: [
        { id: 'grupo-laser', nombre: 'Láser' },
        { id: 'grupo-doblez', nombre: 'Doblez' },
      ],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'LASER-01', grupo_equipo_id: 'grupo-laser' }],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(1);
    expect(bolsa.sugerencias[0]).toMatchObject({
      folio: 'O-1126_09',
      metaProcesoId: 'meta-1',
      operacionNombre: 'Corte laser',
      secuencia: 1,
      horas: 4,
    });
  });

  it.each(['programado', 'terminado sin programación'])('con corte %s sugiere el doblado con sus propias horas', async (caso) => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'O-1126_09',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'IT01',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte laser', 'Doblado'],
        tiempo_estimado_minutos: 420,
        maquina_asignada: null,
        propuesta_item_id: 'item-1',
      }],
      programacion_areas: caso === 'programado' ? [{
        id: 'programacion-1',
        partida_id: 'partida-1',
        secuencia: 1,
        estado_planeacion: 'programada',
        fecha_programada: '2026-10-19',
        meta_proceso_id: 'meta-1',
      }] : [],
      registros_avance_partida: caso === 'programado' ? [] : [
        { meta_proceso_id: 'meta-1', cantidad_producida: 40 },
        { meta_proceso_id: 'meta-1', cantidad_producida: 20 },
      ],
      metas_proceso_partida: [
        { id: 'meta-1', meta_piezas: 60, partida_id: 'partida-1', secuencia: 1, nombre: 'Corte laser' },
        { id: 'meta-2', partida_id: 'partida-1', secuencia: 2, nombre: 'Doblado' },
      ],
      propuesta_item_ruteo: [
        { item_id: 'item-1', secuencia: 1, grupo_equipo_id: 'grupo-laser', total_horas: 4 },
        { item_id: 'item-1', secuencia: 2, grupo_equipo_id: 'grupo-doblez', total_horas: 3 },
      ],
      catalogo_procesos: [
        { codigo: 'Corte laser', nombre: 'Corte laser', grupo_equipo_id: 'grupo-laser' },
        { codigo: 'Doblado', nombre: 'Doblado', grupo_equipo_id: 'grupo-doblez' },
      ],
      grupos_equipo: [
        { id: 'grupo-laser', nombre: 'Láser' },
        { id: 'grupo-doblez', nombre: 'Doblez' },
      ],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'DOB-01', grupo_equipo_id: null }],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(1);
    expect(bolsa.sugerencias[0]).toMatchObject({
      metaProcesoId: 'meta-2',
      operacionNombre: 'Doblado',
      secuencia: 2,
      horas: 3,
    });
  });

  it('no reparte el total de la partida entre varias operaciones sin duración de ruteo', async () => {
    const { cliente } = crearClienteDeSoloLectura({
      ordenes_produccion: [{
        id: 'orden-1',
        folio: 'OP-000001',
        estado: 'programada',
        estado_sii: 'PLANIFICADA',
      }],
      partidas_orden_produccion: [{
        id: 'partida-1',
        orden_id: 'orden-1',
        codigo_pieza: 'PZA-1',
        area_trabajo_codigo: 'taller',
        procesos: ['Corte', 'Doblado'],
        tiempo_estimado_minutos: 420,
        maquina_asignada: null,
      }],
      programacion_areas: [],
      metas_proceso_partida: [
        { id: 'meta-1', partida_id: 'partida-1', secuencia: 1, nombre: 'Corte' },
        { id: 'meta-2', partida_id: 'partida-1', secuencia: 2, nombre: 'Doblado' },
      ],
      recursos_planeacion: [{ id: 'recurso-1', codigo: 'R-01', grupo_equipo_id: null }],
    });

    const bolsa = await obtenerBolsaPlaneacionServicio(cliente, cliente, '2026-10-18');

    expect(bolsa.sugerencias).toHaveLength(0);
  });
});
