import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import { COLUMNAS_RECURSO_PLANEACION_OPERATIVO } from '@/modulos/planeacion/tipos/indice';
import {
  obtenerCatalogoProcesosPlaneacionServicio,
  obtenerGruposEquipoPlaneacionServicio,
  obtenerRecursosActivosPlaneacionServicio,
} from '@/modulos/planeacion/servicios/indice';

type Fila = Record<string, unknown>;

function crearClienteFalso(
  filas: Readonly<Record<string, Fila[]>>,
  fallos: Readonly<Record<string, { message: string }>> = {},
): { cliente: SupabaseClient<Database>; operaciones: string[] } {
  const operaciones: string[] = [];

  function consulta(tabla: string) {
    const respuesta = { data: filas[tabla] ?? [], error: fallos[tabla] ?? null };
    const cadena = {
      select(columnas: string) {
        operaciones.push(`select:${tabla}:${columnas}`);
        return cadena;
      },
      eq(campo: string) {
        operaciones.push(`eq:${tabla}:${campo}`);
        return cadena;
      },
      in(campo: string) {
        operaciones.push(`in:${tabla}:${campo}`);
        return cadena;
      },
      order(campo: string) {
        operaciones.push(`order:${tabla}:${campo}`);
        return cadena;
      },
      then(
        resolver: (valor: typeof respuesta) => unknown,
        rechazar?: (motivo: unknown) => unknown,
      ) {
        return Promise.resolve(respuesta).then(resolver, rechazar);
      },
    };
    return cadena;
  }

  const cliente = {
    from(tabla: string) {
      operaciones.push(`from:${tabla}`);
      return consulta(tabla);
    },
  } as unknown as SupabaseClient<Database>;

  return { cliente, operaciones };
}

describe('catálogos compartidos de Planeación', () => {
  it('los grupos se piden con su proyección mínima', async () => {
    const { cliente, operaciones } = crearClienteFalso({
      grupos_equipo: [{ id: 'g1', nombre: 'Grupo 1' }],
    });

    const lectura = await obtenerGruposEquipoPlaneacionServicio(cliente);

    expect(lectura).toEqual({ data: [{ id: 'g1', nombre: 'Grupo 1' }], error: null });
    expect(operaciones).toEqual(['from:grupos_equipo', 'select:grupos_equipo:id, nombre']);
  });

  it('el catálogo de procesos se pide con su proyección mínima', async () => {
    const { cliente, operaciones } = crearClienteFalso({
      catalogo_procesos: [{ codigo: 'corte', nombre: 'Corte', grupo_equipo_id: 'g1' }],
    });

    const lectura = await obtenerCatalogoProcesosPlaneacionServicio(cliente);

    expect(lectura.data).toEqual([
      { codigo: 'corte', nombre: 'Corte', grupo_equipo_id: 'g1' },
    ]);
    expect(operaciones).toEqual([
      'from:catalogo_procesos',
      'select:catalogo_procesos:codigo, nombre, grupo_equipo_id',
    ]);
  });

  it('los recursos activos usan la proyección operativa, el filtro y el orden', async () => {
    const { cliente, operaciones } = crearClienteFalso({
      recursos_planeacion: [{ id: 'r1', codigo: 'R-01', activo: true }],
    });

    const lectura = await obtenerRecursosActivosPlaneacionServicio(cliente);

    expect(lectura.data).toEqual([{ id: 'r1', codigo: 'R-01', activo: true }]);
    expect(operaciones).toEqual([
      'from:recursos_planeacion',
      `select:recursos_planeacion:${COLUMNAS_RECURSO_PLANEACION_OPERATIVO}`,
      'eq:recursos_planeacion:activo',
      'order:recursos_planeacion:codigo',
    ]);
  });

  it('normaliza el error a texto y devuelve datos vacíos', async () => {
    const { cliente } = crearClienteFalso({}, { grupos_equipo: { message: 'sin conexión' } });

    await expect(obtenerGruposEquipoPlaneacionServicio(cliente)).resolves.toEqual({
      data: [],
      error: 'sin conexión',
    });
  });
});
