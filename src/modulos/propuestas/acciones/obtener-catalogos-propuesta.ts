'use server';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { esMaterialVendible } from '@/modulos/catalogos/utilidades/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import {
  esEstacionTarifa,
  tarifaEfectivaDeGrupo,
} from '@/modulos/catalogos/utilidades/tarifa-estacion';
import { obtenerConfiguracionGeneral } from '@/modulos/configuracion/servicios/configuracion-servicio';

export type CatalogosPropuesta = {
  /** Obs. cliente 2026-10-12 (4b): el grupo de equipo/planeado del proceso se autocompleta en el ruteo. */
  procesos: {
    id: string;
    codigo: string;
    nombre: string;
    grupoEquipoId: string | null;
    grupoPlaneadoId: string | null;
    areaTrabajoCodigo: string | null;
  }[];
  /**
   * Tarifario único (obs. cliente 2026-10-13): la tarifa del grupo es la propia
   * o, si no tiene, la de la estación de Tarifas / TC vinculada. `sinTarifa`:
   * ninguna de las dos existe. `tarifaHora`/`tarifaMoneda` solo viajan con
   * permiso `propuesta_editar_costo`; para el resto van en null (nunca se expone
   * el monto). `origenTarifa` indica de dónde sale (para rotularla).
   */
  gruposEquipo: {
    id: string;
    codigo: string;
    nombre: string;
    /** true si el grupo no tiene tarifa propia ni estación vinculada. */
    sinTarifa: boolean;
    /** true si el costeo de este grupo caería en la tarifa de respaldo. */
    advertenciaTarifa: boolean;
    tarifaHora: number | null;
    tarifaMoneda: 'MXN' | 'USD' | null;
    origenTarifa: string | null;
  }[];
  gruposPlaneados: { id: string; codigo: string; nombre: string }[];
  /**
   * Máquinas activas para el ruteo (C3.3). `tarifaHora`/`tarifaMoneda` son el
   * override efectivo de la máquina y solo viajan con `propuesta_editar_costo`.
   */
  recursos: {
    id: string;
    nombre: string;
    grupoEquipoId: string | null;
    tarifaHora: number | null;
    tarifaMoneda: 'MXN' | 'USD' | null;
  }[];
  proximasAcciones: { codigo: string; nombre: string; esOtro: boolean }[];
  /**
   * DC-02: canales configurados (compartidos con RFQ). `esOtro` exige detalle;
   * `activo` permite ocultar retirados sin romper seguimientos históricos.
   */
  canales: { codigo: string; nombre: string; esOtro: boolean; activo: boolean }[];
  /** Áreas de trabajo activas: rotulan el proceso en el ruteo. */
  areasTrabajo: { codigo: string; nombre: string }[];
  /**
   * C3.1: materiales activos para el alta de un ítem propio de la revisión.
   * El costo vigente viaja solo con `propuesta_editar_costo`; `costo_vigente` no
   * es legible por `authenticated`, así que se lee con admin. Nunca se usa para
   * revaluar costos ya guardados: es una sugerencia para capturas futuras.
   */
  materiales: {
    id: string;
    codigo: string;
    nombre: string;
    costoVigente?: number | null;
    monedaCosto?: 'MXN' | 'USD' | null;
    fechaVigenciaCosto?: string | null;
  }[];
  /**
   * Materiales seleccionables en un ítem vendible: sin consumibles
   * (`metadata.categoria = 'insumo'`). `materiales` conserva todos los nombres.
   */
  materialesVendibles?: { id: string; codigo: string; nombre: string }[];
  /** C3.1: espesores activos; `materialId` permite filtrarlos en el formulario. */
  espesores: { id: string; materialId: string; etiqueta: string; espesorMm: number }[];
  /** Error acotado al alta de ítems; no inutiliza ruteo/seguimiento existentes. */
  errorItems: string | null;
  errorRuteo?: string | null;
};

/**
 * Catálogos que alimentan el editor DRAFT: procesos, grupos, próxima acción y
 * (C3.1) materiales/espesores activos para el alta de ítems por revisión.
 */
export async function obtenerCatalogosPropuestaAccion(): Promise<
  RespuestaAccion<CatalogosPropuesta>
> {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (!(await can(usuario, 'propuesta_vista'))) {
    return { exito: false, error: 'Sin permiso para ver propuestas' };
  }
  // Las tarifas del ruteo solo viajan a quien puede ver el costo interno.
  const puedeVerCosto = await can(usuario, 'propuesta_editar_costo');

  const { crearClienteSupabaseServidor } = await import('@/nucleo/supabase/servidor');
  const servidor = await crearClienteSupabaseServidor();

  // Los recursos y las áreas se leen con admin (no financiero): el ruteo no
  // depende de permisos de planeación/configuración del usuario.
  const { crearClienteSupabaseAdmin } = await import('@/nucleo/supabase/admin');
  const admin = crearClienteSupabaseAdmin();
  // Tarifas / TC: la fuente maestra del ruteo es la tarifa del grupo. Aquí solo
  // se lee el respaldo (excepción V1).
  const tarifasConfig = await obtenerConfiguracionGeneral(admin)
    .then((configuracion) => configuracion.tarifas)
    .catch(() => undefined);
  const respaldo =
    typeof tarifasConfig?.costoHoraDefault === 'number' ? tarifasConfig.costoHoraDefault : null;
  const [recursos, areasTrabajo] = await Promise.all([
    admin
      .from('recursos_planeacion')
      .select(
        'id, nombre, grupo_equipo_id, tarifa_override_activa, tarifa_override_hora, tarifa_override_moneda',
      )
      .eq('activo', true)
      .order('codigo'),
    admin
      .from('areas_trabajo_config')
      .select('codigo, nombre')
      .eq('activo', true)
      .order('nombre'),
  ]);

  const [procesos, gruposEquipo, gruposPlaneados, acciones, materiales, espesores, canales] =
    await Promise.all([
      servidor
        .from('catalogo_procesos')
        .select('id, codigo, nombre, grupo_equipo_id, grupo_planeado_id, area_trabajo_codigo')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      servidor
        .from('grupos_equipo')
        .select('id, codigo, nombre, tarifa_hora, tarifa_moneda, estacion_tarifa')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      servidor
        .from('grupos_planeados')
        .select('id, codigo, nombre')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      servidor
        .from('catalogo_proximas_acciones')
        .select('codigo, nombre, es_otro')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      servidor
        .from('catalogo_materiales')
        .select('id, codigo, nombre, metadata')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      servidor
        .from('catalogo_espesores')
        .select('id, material_id, etiqueta, espesor_mm')
        .eq('activo', true)
        .order('orden', { ascending: true }),
      admin
        .from('catalogo_canales')
        .select('codigo, nombre, es_otro, activo')
        .order('orden', { ascending: true }),
    ]);

  // `costo_vigente` está fuera del alcance de `authenticated`. Se lee con admin
  // y se expone solo a quien puede ver el costo interno. No se concede GRANT.
  const materialesConCosto = puedeVerCosto
    ? await admin
        .from('catalogo_materiales')
        .select('id, costo_vigente, moneda_costo, fecha_vigencia_costo')
        .eq('activo', true)
    : null;
  const costoPorMaterial = new Map(
    (materialesConCosto?.data ?? []).map((fila) => [fila.id, fila]),
  );

  return {
    exito: true,
    datos: {
      procesos: (procesos.data ?? []).map((fila) => ({
        id: fila.id,
        codigo: fila.codigo,
        nombre: fila.nombre,
        grupoEquipoId: fila.grupo_equipo_id,
        grupoPlaneadoId: fila.grupo_planeado_id,
        areaTrabajoCodigo: fila.area_trabajo_codigo,
      })),
      gruposEquipo: (gruposEquipo.data ?? []).map((fila) => {
        const grupo = {
          tarifaHora: fila.tarifa_hora === null ? null : Number(fila.tarifa_hora),
          tarifaMoneda: (fila.tarifa_moneda === 'USD' ? 'USD' : 'MXN') as 'MXN' | 'USD',
          estacionTarifa: esEstacionTarifa(fila.estacion_tarifa) ? fila.estacion_tarifa : null,
        };
        // Sin respaldo: distingue un grupo realmente configurado del que solo
        // puede costearse con la tarifa de respaldo.
        const propia = tarifaEfectivaDeGrupo(grupo);
        const efectiva = propia ?? tarifaEfectivaDeGrupo(grupo, respaldo);
        return {
          id: fila.id,
          codigo: fila.codigo,
          nombre: fila.nombre,
          sinTarifa: propia === null,
          advertenciaTarifa: efectiva?.advertencia === true,
          tarifaHora: puedeVerCosto && efectiva !== null ? efectiva.tarifa : null,
          tarifaMoneda: puedeVerCosto && efectiva !== null ? efectiva.moneda : null,
          origenTarifa:
            efectiva === null
              ? null
              : efectiva.fuente === 'RESPALDO'
                ? `Tarifa de respaldo · ${fila.nombre} no tiene tarifa estándar`
                : efectiva.origen,
        };
      }),
      gruposPlaneados: (gruposPlaneados.data ?? []).map((fila) => ({
        id: fila.id,
        codigo: fila.codigo,
        nombre: fila.nombre,
      })),
      recursos: (recursos.data ?? []).map((fila) => ({
        id: fila.id,
        nombre: fila.nombre,
        grupoEquipoId: fila.grupo_equipo_id,
        tarifaHora:
          puedeVerCosto
          && fila.tarifa_override_activa
          && fila.tarifa_override_hora !== null
            ? Number(fila.tarifa_override_hora)
            : null,
        tarifaMoneda:
          puedeVerCosto && fila.tarifa_override_activa
            ? fila.tarifa_override_moneda === 'USD'
              ? 'USD'
              : 'MXN'
            : null,
      })),
      areasTrabajo: (areasTrabajo.data ?? []).map((fila) => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
      })),
      proximasAcciones: (acciones.data ?? []).map((fila) => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
        esOtro: fila.es_otro,
      })),
      canales: (canales.data ?? []).map((fila) => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
        esOtro: fila.es_otro,
        activo: fila.activo,
      })),
      materiales: (materiales.data ?? []).map((fila) => {
        const costo = costoPorMaterial.get(fila.id);
        const costoVigente =
          puedeVerCosto && costo?.costo_vigente != null ? Number(costo.costo_vigente) : null;
        return {
          id: fila.id,
          codigo: fila.codigo,
          nombre: fila.nombre,
          costoVigente,
          // Sin costo no hay moneda de costo: el catálogo conserva el default
          // 'MXN' aunque nunca se haya fijado un precio.
          monedaCosto:
            costoVigente !== null && costo?.moneda_costo === 'USD'
              ? 'USD'
              : costoVigente !== null
                ? 'MXN'
                : null,
          fechaVigenciaCosto: costoVigente !== null ? (costo?.fecha_vigencia_costo ?? null) : null,
        };
      }),
      materialesVendibles: (materiales.data ?? [])
        .filter((fila) => esMaterialVendible(fila.metadata))
        .map((fila) => ({
          id: fila.id,
          codigo: fila.codigo,
          nombre: fila.nombre,
        })),
      espesores: (espesores.data ?? []).map((fila) => ({
        id: fila.id,
        materialId: fila.material_id,
        etiqueta: fila.etiqueta,
        espesorMm: Number(fila.espesor_mm),
      })),
      errorRuteo: procesos.error || gruposEquipo.error || recursos.error || areasTrabajo.error || gruposPlaneados.error
        ? 'Faltan datos de los procesos o equipos. Vuelve a cargarlos antes de revisar las tarifas.'
        : null,
      errorItems:
        materiales.error || espesores.error
          ? 'No se pudieron cargar los materiales y espesores para agregar el ítem.'
          : null,
    },
  };
}
