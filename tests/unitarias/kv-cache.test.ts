import { beforeEach, describe, expect, it, vi } from 'vitest';

const almacen = {
  datos: new Map<string, string>(),
  get: vi.fn(async (clave: string) => almacen.datos.get(clave) ?? null),
  put: vi.fn(async (clave: string, valor: string) => {
    almacen.datos.set(clave, valor);
  }),
  delete: vi.fn(async (clave: string) => {
    almacen.datos.delete(clave);
  }),
};

let hayBinding = true;

vi.mock('@opennextjs/cloudflare/cloudflare-context', () => ({
  getCloudflareContext: () => {
    if (!hayBinding) throw new Error('sin contexto de Cloudflare');
    return { env: { ERP_KV: almacen } };
  },
}));

import { alternarActivoServicio, type ClienteCatalogos } from '@/modulos/catalogos/servicios/indice';
import {
  CLAVE_RFQ,
  claveCatalogo,
  clavesCatalogo,
  conCacheKV,
  invalidarCatalogosEnCache,
  TTL_CATALOGOS_SEGUNDOS,
} from '@/compartido/cache/kv-cache';

/** Doble mínimo de PostgREST para la ruta `update → eq → select → maybeSingle`. */
function clienteQueActualiza(): ClienteCatalogos {
  return {
    from: () => ({
      update: () => ({
        eq: () => ({
          select: () => ({
            maybeSingle: async () => ({ data: { id: 'material-1' }, error: null }),
          }),
        }),
      }),
    }),
  } as unknown as ClienteCatalogos;
}

beforeEach(() => {
  almacen.datos.clear();
  almacen.get.mockClear();
  almacen.put.mockClear();
  almacen.delete.mockClear();
  hayBinding = true;
});

describe('claves de catálogo', () => {
  it('separa la variante activos de la variante todos', () => {
    expect(claveCatalogo('materiales', 'activos')).toBe('catalogo:v1:lista:materiales:activos');
    expect(claveCatalogo('materiales', 'todos')).toBe('catalogo:v1:lista:materiales:todos');
    expect(claveCatalogo('materiales', 'activos')).not.toBe(claveCatalogo('materiales', 'todos'));
  });

  it('la lista de invalidación es única e incluye el conjunto del RFQ', () => {
    const claves = clavesCatalogo();
    expect(new Set(claves).size).toBe(claves.length);
    expect(claves).toContain(CLAVE_RFQ);
    expect(claves).toContain('catalogo:v1:lista:areas-trabajo:todos');
    expect(claves).toContain('catalogo:v1:lista:materiales:activos');
  });
});

describe('conCacheKV', () => {
  it('sin binding ejecuta el cargador y no escribe en KV', async () => {
    hayBinding = false;
    const cargador = vi.fn(async () => ({ valor: 1 }));

    await expect(conCacheKV('catalogo:v1:lista:materiales:activos', cargador)).resolves.toEqual({
      valor: 1,
    });
    expect(cargador).toHaveBeenCalledTimes(1);
    expect(almacen.put).not.toHaveBeenCalled();
  });

  it('en el miss ejecuta el cargador y guarda con el TTL de catálogos', async () => {
    const cargador = vi.fn(async () => [{ id: 'm1' }]);

    await expect(conCacheKV('clave-miss', cargador)).resolves.toEqual([{ id: 'm1' }]);
    expect(cargador).toHaveBeenCalledTimes(1);
    expect(almacen.put).toHaveBeenCalledWith('clave-miss', '[{"id":"m1"}]', {
      expirationTtl: TTL_CATALOGOS_SEGUNDOS,
    });
  });

  it('en el hit devuelve lo guardado sin llamar al cargador', async () => {
    almacen.datos.set('clave-hit', JSON.stringify({ cacheado: true }));
    const cargador = vi.fn(async () => ({ cacheado: false }));

    await expect(conCacheKV('clave-hit', cargador)).resolves.toEqual({ cacheado: true });
    expect(cargador).not.toHaveBeenCalled();
  });

  it('si el cargador falla no escribe nada y propaga el error', async () => {
    const cargador = vi.fn(async () => {
      throw new Error('supabase caído');
    });

    await expect(conCacheKV('clave-error', cargador)).rejects.toThrow('supabase caído');
    expect(almacen.put).not.toHaveBeenCalled();
  });

  it('una entrada ilegible se descarta y se vuelve a leer', async () => {
    almacen.datos.set('clave-rota', '{no es json');
    const cargador = vi.fn(async () => ({ ok: true }));

    await expect(conCacheKV('clave-rota', cargador)).resolves.toEqual({ ok: true });
    expect(cargador).toHaveBeenCalledTimes(1);
  });
});

describe('invalidarCatalogosEnCache', () => {
  it('borra todas las claves conocidas', async () => {
    for (const clave of clavesCatalogo()) almacen.datos.set(clave, '{}');

    await invalidarCatalogosEnCache('prueba');

    expect(almacen.delete).toHaveBeenCalledTimes(clavesCatalogo().length);
    expect(almacen.datos.size).toBe(0);
  });

  it('sin binding no falla ni intenta borrar', async () => {
    hayBinding = false;
    await expect(invalidarCatalogosEnCache('prueba')).resolves.toBeUndefined();
    expect(almacen.delete).not.toHaveBeenCalled();
  });

  it('un borrado fallido no lanza (la escritura ya está confirmada)', async () => {
    almacen.delete.mockRejectedValueOnce(new Error('kv caído'));
    await expect(invalidarCatalogosEnCache('prueba')).resolves.toBeUndefined();
  });
});

describe('mutaciones de catálogo', () => {
  it('alternarActivoServicio invalida el caché tras confirmar el cambio', async () => {
    const resultado = await alternarActivoServicio(clienteQueActualiza(), {
      entidad: 'catalogo_materiales',
      id: 'material-1',
      activo: false,
    });

    expect(resultado).toEqual({ id: 'material-1', activo: false });
    expect(almacen.delete).toHaveBeenCalledTimes(clavesCatalogo().length);
  });
});
