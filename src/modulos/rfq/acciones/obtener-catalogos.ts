'use server';

import { z } from 'zod';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { CLAVE_RFQ, conCacheKV } from '@/compartido/cache/kv-cache';
import { esMaterialVendible } from '@/modulos/catalogos/utilidades/indice';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';

/** Catálogos y actores que consume la ficha RFQ (ítems y seguimiento). */
export type CatalogosRfq = {
  materiales: { id: string; codigo: string; nombre: string }[];
  /**
   * Materiales seleccionables en un ítem vendible: excluye consumibles
   * (`metadata.categoria = 'insumo'`, p. ej. discos de corte o alambre).
   * `materiales` se mantiene completo para resolver nombres históricos.
   */
  materialesVendibles?: { id: string; codigo: string; nombre: string }[];
  espesores: { id: string; materialId: string; etiqueta: string; espesorMm: number }[];
  procesos: {
    id: string;
    codigo: string;
    nombre: string;
    requiereArchivoTecnico: boolean;
    /** Obs. cliente 2026-10-12 (5): área configurada del proceso (TI autocompleta). */
    areaTrabajoCodigo?: string | null;
  }[];
  canales: { codigo: string; nombre: string; esOtro: boolean; activo: boolean }[];
  proximasAcciones: { codigo: string; nombre: string; esOtro: boolean }[];
  usuarios: { id: string; nombre: string; rol: string }[];
  /**
   * El aviso de «sin procesos» puede enlazar a Configuración solo si el actor
   * tiene acceso al módulo. Un vendedor sin `configuracion` ve una instrucción
   * para pedir apoyo al administrador.
   */
  puedeConfigurarProcesos?: boolean;
  /** Distingue acceso de solo lectura de edición de catálogos. */
  puedeEditarProcesos?: boolean;
};

/**
 * Server Action: catálogos activos (materiales, espesores, procesos, próximas
 * acciones) y usuarios activos para los selectores de la ficha RFQ.
 */
export async function obtenerCatalogosRfqAccion(): Promise<RespuestaAccion<CatalogosRfq>> {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) {
    return { exito: false, error: 'No autorizado' };
  }
  if (!(await can(usuario, 'rfq_vista'))) {
    return { exito: false, error: 'Sin permiso para ver RFQ' };
  }

  const admin = crearClienteSupabaseAdmin();
  const [tieneAccesoConfiguracion, puedeVerProcesos, puedeEditarProcesos] = await Promise.all([
    can(usuario, 'configuracion'),
    can(usuario, 'catalogo_ver'),
    can(usuario, 'catalogo_editar'),
  ]);
  const puedeConfigurarProcesos = tieneAccesoConfiguracion && (puedeVerProcesos || puedeEditarProcesos);

  let catalogos: CatalogosRfqEnCache;
  try {
    catalogos = await conCacheKV(CLAVE_RFQ, () => cargarCatalogosRfq(admin));
  } catch (error) {
    console.error('[RFQ] Error al cargar catálogos:', error instanceof Error ? error.message : error);
    return { exito: false, error: 'No se pudieron cargar los catálogos' };
  }

  // Los usuarios activos dependen de altas y bajas de personal: nunca se cachean.
  const { data: usuarios, error: errorUsuarios } = await admin
    .from('usuarios')
    .select('id, nombre_completo, rol')
    .eq('activo', true)
    .order('nombre_completo');
  if (errorUsuarios) {
    console.error('[RFQ] Error al cargar usuarios:', errorUsuarios.message);
    return { exito: false, error: 'No se pudieron cargar los catálogos' };
  }

  return {
    exito: true,
    datos: {
      materiales: catalogos.materiales.map((fila) => ({
        id: fila.id,
        codigo: fila.codigo,
        nombre: fila.nombre,
      })),
      materialesVendibles: catalogos.materiales
        .filter((fila) => esMaterialVendible(fila.metadata))
        .map((fila) => ({
          id: fila.id,
          codigo: fila.codigo,
          nombre: fila.nombre,
        })),
      espesores: catalogos.espesores.map((fila) => ({
        id: fila.id,
        materialId: fila.material_id,
        etiqueta: fila.etiqueta,
        espesorMm: Number(fila.espesor_mm),
      })),
      procesos: catalogos.procesos.map((fila) => ({
        id: fila.id,
        codigo: fila.codigo,
        nombre: fila.nombre,
        requiereArchivoTecnico: fila.requiere_archivo_tecnico,
        areaTrabajoCodigo: fila.area_trabajo_codigo,
      })),
      canales: catalogos.canales.map((fila) => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
        esOtro: fila.es_otro,
        activo: fila.activo,
      })),
      proximasAcciones: catalogos.proximasAcciones.map((fila) => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
        esOtro: fila.es_otro,
      })),
      usuarios: (usuarios ?? []).map((fila) => ({
        id: fila.id,
        nombre: fila.nombre_completo,
        rol: fila.rol,
      })),
      puedeConfigurarProcesos,
      puedeEditarProcesos,
    },
  };
}

type ClienteAdmin = ReturnType<typeof crearClienteSupabaseAdmin>;

/** Filas crudas de catálogo que consume la ficha; se cachean como un solo valor. */
type CatalogosRfqEnCache = {
  materiales: { id: string; codigo: string; nombre: string; metadata: unknown }[];
  espesores: { id: string; material_id: string; etiqueta: string; espesor_mm: number }[];
  procesos: {
    id: string;
    codigo: string;
    nombre: string;
    requiere_archivo_tecnico: boolean;
    area_trabajo_codigo: string | null;
  }[];
  canales: { codigo: string; nombre: string; es_otro: boolean; activo: boolean }[];
  proximasAcciones: { codigo: string; nombre: string; es_otro: boolean }[];
};

/**
 * Lectura única de los catálogos activos del RFQ. Lanza si Supabase falla: la
 * capa de caché no guarda fallos.
 */
async function cargarCatalogosRfq(admin: ClienteAdmin): Promise<CatalogosRfqEnCache> {
  const [materiales, espesores, procesos, canales, proximasAcciones] = await Promise.all([
    admin
      .from('catalogo_materiales')
      .select('id, codigo, nombre, metadata')
      .eq('activo', true)
      .order('orden'),
    admin
      .from('catalogo_espesores')
      .select('id, material_id, etiqueta, espesor_mm')
      .eq('activo', true)
      .order('orden'),
    admin
      .from('catalogo_procesos')
      .select('id, codigo, nombre, requiere_archivo_tecnico, area_trabajo_codigo')
      .eq('activo', true)
      .order('orden'),
    admin
      .from('catalogo_canales')
      .select('codigo, nombre, es_otro, activo')
      .order('orden'),
    admin
      .from('catalogo_proximas_acciones')
      .select('codigo, nombre, es_otro')
      .eq('activo', true)
      .order('orden'),
  ]);

  const error =
    materiales.error ??
    espesores.error ??
    procesos.error ??
    canales.error ??
    proximasAcciones.error;
  if (error) throw error;

  return {
    materiales: (materiales.data ?? []) as CatalogosRfqEnCache['materiales'],
    espesores: (espesores.data ?? []) as CatalogosRfqEnCache['espesores'],
    procesos: (procesos.data ?? []) as CatalogosRfqEnCache['procesos'],
    canales: (canales.data ?? []) as CatalogosRfqEnCache['canales'],
    proximasAcciones: (proximasAcciones.data ?? []) as CatalogosRfqEnCache['proximasAcciones'],
  };
}

/** Contacto vigente de un cliente para los selectores del RFQ. */
export type ContactoRfq = { id: string; nombre: string; correo: string | null; telefono: string | null };

const esquemaContactosCliente = z.object({ clienteId: z.uuid() }).strict();

/** Server Action: contactos activos de un cliente (ficha RFQ). */
export async function obtenerContactosClienteRfqAccion(
  entrada: unknown,
): Promise<RespuestaAccion<ContactoRfq[]>> {
  const resultado = esquemaContactosCliente.safeParse(entrada);
  if (!resultado.success) {
    return { exito: false, error: 'Datos inválidos' };
  }
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) {
    return { exito: false, error: 'No autorizado' };
  }
  if (!(await can(usuario, 'rfq_vista'))) {
    return { exito: false, error: 'Sin permiso para ver RFQ' };
  }

  const { data, error } = await crearClienteSupabaseAdmin()
    .from('contactos_cliente')
    .select('id, nombre, correo, telefono')
    .eq('cliente_id', resultado.data.clienteId)
    .eq('activo', true)
    .order('es_principal', { ascending: false })
    .order('nombre');

  if (error) {
    return { exito: false, error: 'No se pudieron cargar los contactos' };
  }

  return {
    exito: true,
    datos: (data ?? []).map((fila) => ({
      id: fila.id,
      nombre: fila.nombre,
      correo: fila.correo,
      telefono: fila.telefono,
    })),
  };
}
