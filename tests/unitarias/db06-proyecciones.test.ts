import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * DB-06: las lecturas calientes no deben pedir todas las columnas.
 *
 * `select('*')` trae columnas que ninguna vista lee (metadata, auditoría,
 * campos económicos) y engorda cada respuesta del Worker. Las columnas se
 * declaran junto al mapper `filaA*` que las consume (`COLUMNAS_*`).
 *
 * `configuracion-servicio.ts` se deja fuera mientras T3/H6 la toca; su
 * `configuracion_sistema` es una fila única y no aporta el mismo ahorro.
 */
const ARCHIVOS_PROYECTADOS = [
  'src/modulos/autenticacion/acciones/cerrar-sesion.ts',
  'src/modulos/catalogos/servicios/catalogos-servicio.ts',
  'src/modulos/clientes/componentes/contactos-cliente.tsx',
  'src/modulos/clientes/servicios/obtener-cliente-por-id.ts',
  'src/modulos/cobranza/componentes/estado-cuenta-cliente-boton.tsx',
  'src/modulos/cobranza/servicios/cobranza-servicio.ts',
  'src/modulos/cobranza/servicios/historial-cobranza-servicio.ts',
  'src/modulos/comentarios/servicios/comentarios-servicio.ts',
  'src/modulos/compras/servicios/obtener-compras.ts',
  'src/modulos/entregas/servicios/obtener-entregas.ts',
  'src/modulos/facturacion/servicios/obtener-facturas.ts',
  'src/modulos/inventario/servicios/inventario-servicio.ts',
  'src/modulos/inventario/servicios/proveedores-servicio.ts',
  'src/modulos/ordenes/servicios/ficha-orden-servicio.ts',
  'src/modulos/ordenes/servicios/ordenes-servicio.ts',
  'src/modulos/pipeline/servicios/obtener-oportunidad-por-id.ts',
  'src/modulos/produccion/servicios/espacio-operador-servicio.ts',
  'src/modulos/produccion/servicios/tablero-produccion-servicio.ts',
  'src/modulos/propuestas/acciones/generar-pdf-revision.ts',
  'src/modulos/propuestas/servicios/obtener-propuesta.ts',
  'src/nucleo/autenticacion/pin-operador.ts',
];

describe('DB-06: proyección de columnas en lecturas calientes', () => {
  it('no vuelve a pedir columnas con select(*)', () => {
    const conSelectEstrella: string[] = [];
    for (const relativo of ARCHIVOS_PROYECTADOS) {
      const codigo = readFileSync(join(process.cwd(), relativo), 'utf8');
      if (/\.select\(\s*['"]\*['"]\s*\)/.test(codigo)) conSelectEstrella.push(relativo);
    }
    expect(conSelectEstrella).toEqual([]);
  });
});
