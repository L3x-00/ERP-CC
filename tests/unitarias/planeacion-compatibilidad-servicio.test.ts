import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/compartido/tipos/supabase';
import { obtenerCompatibilidadRecursosServicio } from '@/modulos/planeacion/servicios/indice';

type Fila = Record<string, unknown>;

interface ClienteFalso {
  cliente: SupabaseClient<Database>;
  operaciones: string[];
}

function crearClienteFalso(
  filas: Readonly<Record<string, Fila[]>>,
  fallos: Readonly<Record<string, { message: string }>> = {},
): ClienteFalso {
  const operaciones: string[] = [];

  function consulta(tabla: string) {
    const respuesta = { data: filas[tabla] ?? [], error: fallos[tabla] ?? null };
    const cadena = {
      select(columnas: string) {
        operaciones.push(`select:${tabla}:${columnas}`);
        return cadena;
      },
      in(campo: string) {
        operaciones.push(`in:${tabla}:${campo}`);
        return cadena;
      },
      eq(campo: string) {
        operaciones.push(`eq:${tabla}:${campo}`);
        return cadena;
      },
      order(campo: string) {
        operaciones.push(`order:${tabla}:${campo}`);
        return cadena;
      },
      maybeSingle() {
        operaciones.push(`maybeSingle:${tabla}`);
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

const ENTRADA = {
  partidas: [
    {
      partidaId: 'p1',
      procesos: [] as string[],
      maquinaAsignada: 'MAQ-INACTIVA',
      operaciones: [],
    },
  ],
};

const GRUPOS = [{ id: 'g1', nombre: 'Grupo 1' }];
const PROCESOS = [{ codigo: 'corte', nombre: 'Corte', grupo_equipo_id: 'g1' }];
// La máquina está inactiva: compatibilidad debe verla igual para resolver su grupo.
const RECURSOS = [{ id: 'r1', codigo: 'MAQ-INACTIVA', grupo_equipo_id: 'g1', activo: false }];

describe('obtenerCompatibilidadRecursosServicio', () => {
  it('resuelve el grupo de una máquina inactiva (lectura sin filtro activo)', async () => {
    const { cliente, operaciones } = crearClienteFalso({
      grupos_equipo: GRUPOS,
      catalogo_procesos: PROCESOS,
      recursos_planeacion: RECURSOS,
    });

    const resultado = await obtenerCompatibilidadRecursosServicio(cliente, ENTRADA);

    expect(resultado.gruposRequeridosPorPartida.p1).toEqual(['g1']);
    expect(resultado.grupoPorRecurso.r1).toEqual({ id: 'g1', nombre: 'Grupo 1' });
    expect(operaciones).not.toContain('eq:recursos_planeacion:activo');
    expect(operaciones.filter((operacion) => operacion === 'from:recursos_planeacion')).toHaveLength(1);
    expect(operaciones.filter((operacion) => operacion === 'from:grupos_equipo')).toHaveLength(1);
    expect(operaciones.filter((operacion) => operacion === 'from:catalogo_procesos')).toHaveLength(1);
  });

  it('si fallan los grupos devuelve la forma sin compatibilidad', async () => {
    const { cliente } = crearClienteFalso(
      { catalogo_procesos: PROCESOS, recursos_planeacion: RECURSOS },
      { grupos_equipo: { message: 'sin conexión' } },
    );

    await expect(obtenerCompatibilidadRecursosServicio(cliente, ENTRADA)).resolves.toEqual({
      grupoPorRecurso: {},
      gruposRequeridosPorPartida: {},
      gruposRequeridosPorOperacion: {},
      nombrePorGrupo: {},
    });
  });

  it('si falla la lectura de recursos también degrada sin lanzar', async () => {
    const { cliente } = crearClienteFalso(
      { grupos_equipo: GRUPOS, catalogo_procesos: PROCESOS },
      { recursos_planeacion: { message: 'sin conexión' } },
    );

    const resultado = await obtenerCompatibilidadRecursosServicio(cliente, ENTRADA);

    expect(resultado.grupoPorRecurso).toEqual({});
    expect(resultado.nombrePorGrupo).toEqual({});
  });
});
