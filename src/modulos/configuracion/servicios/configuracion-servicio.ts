import type { SupabaseClient } from '@supabase/supabase-js';
import { cache } from 'react';
import { invalidarCatalogosEnCache } from '@/compartido/cache/kv-cache';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import type { Database, Json } from '@/compartido/tipos/supabase';
import {
  filaAAreaTrabajo,
  filaAConfiguracionSistema,
  filaACuentaBancaria,
  tipoCambioDiarioDesdeFila,
  type AreaTrabajoConfig,
  type ConfiguracionSistema,
  type CuentaBancaria,
  type FilaAreaTrabajoConfig,
  type FilaConfiguracionSistema,
  type FilaCuentaBancaria,
  type FilaTipoCambioDiario,
} from '@/modulos/configuracion/tipos/indice';
import type {
  AreaTrabajoInput,
  GuardarCuentaBancariaInput,
} from '@/modulos/configuracion/validaciones/indice';
import {
  CATALOGO_CATEGORIAS_GASTO_DEFECTO,
  CONFIGURACION_EMPRESA_DEFECTO,
  IVA_PORCENTAJE_DEFECTO,
  PLANTILLA_DOCUMENTO_DEFECTO,
  TARIFAS_COTIZADOR_DEFECTO,
  TIPO_CAMBIO_USD_DEFECTO,
} from '@/modulos/configuracion/tipos/indice';
import { CATALOGO_TIERS_DEFECTO } from '@/modulos/clientes/tipos/indice';
import {
  evaluarTipoCambioDiario,
  type EstadoTipoCambioDiario,
} from '@/modulos/configuracion/utilidades/tipo-cambio-diario';

export type ClienteConfiguracion = SupabaseClient<Database>;
export type SeccionConfiguracion = 'empresa' | 'tarifas' | 'plantillas' | 'tiers' | 'categorias' | 'tipo_cambio' | 'iva';

const FECHA_EPOCA = new Date(0).toISOString();

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/**
 * Combina la fila del singleton con valores seguros para instalaciones que
 * aún no tienen todos los campos JSONB de la versión vigente.
 */
export function combinarConfiguracion(
  fila: FilaConfiguracionSistema | null | undefined,
): ConfiguracionSistema {
  if (!fila) {
    return {
      id: 'main',
      empresa: { ...CONFIGURACION_EMPRESA_DEFECTO },
      tarifas: { ...TARIFAS_COTIZADOR_DEFECTO },
      plantillasDoc: { T1: { ...PLANTILLA_DOCUMENTO_DEFECTO } },
      tiers: CATALOGO_TIERS_DEFECTO,
      categoriasGasto: CATALOGO_CATEGORIAS_GASTO_DEFECTO,
      tipoCambioUsd: TIPO_CAMBIO_USD_DEFECTO,
      tipoCambioActualizadoEn: null,
      tipoCambioActualizadoPor: null,
      ivaPorcentajeDefault: IVA_PORCENTAJE_DEFECTO,
      actualizadoPor: null,
      actualizadoEn: FECHA_EPOCA,
    };
  }

  return filaAConfiguracionSistema(fila);
}

function filaDesdeRpc(valor: Json): FilaConfiguracionSistema {
  if (!esObjeto(valor)) throw new Error('La RPC devolvió una configuración inválida');
  const esJson = (campo: unknown): campo is Json => {
    try {
      JSON.stringify(campo);
      return true;
    } catch {
      return false;
    }
  };
  if (
    typeof valor.id !== 'string'
    || !esJson(valor.empresa_json)
    || !esJson(valor.tarifas_json)
    || !esJson(valor.plantillas_doc_json)
    || (typeof valor.tipo_cambio_usd !== 'number' && typeof valor.tipo_cambio_usd !== 'string')
    || (typeof valor.iva_porcentaje_default !== 'number' && typeof valor.iva_porcentaje_default !== 'string')
    || (valor.actualizado_por !== null && typeof valor.actualizado_por !== 'string')
    || typeof valor.actualizado_en !== 'string'
  ) {
    throw new Error('La RPC devolvió campos de configuración inválidos');
  }
  return {
    id: valor.id,
    empresa_json: valor.empresa_json,
    tarifas_json: valor.tarifas_json,
    plantillas_doc_json: valor.plantillas_doc_json,
    tiers_json: esJson(valor.tiers_json) ? valor.tiers_json : {},
    categorias_gasto_json: esJson(valor.categorias_gasto_json) ? valor.categorias_gasto_json : {},
    tipo_cambio_usd: valor.tipo_cambio_usd,
    tipo_cambio_actualizado_en: typeof valor.tipo_cambio_actualizado_en === 'string'
      ? valor.tipo_cambio_actualizado_en
      : null,
    tipo_cambio_actualizado_por: typeof valor.tipo_cambio_actualizado_por === 'string'
      ? valor.tipo_cambio_actualizado_por
      : null,
    iva_porcentaje_default: valor.iva_porcentaje_default,
    actualizado_por: valor.actualizado_por,
    actualizado_en: valor.actualizado_en,
  };
}

/**
 * Columnas que `filaAConfiguracionSistema` consume. La tabla tiene exactamente
 * estas 12: no hay `*` que recortar sin perder bloques que los fallbacks
 * necesitan. La lectura ligera del layout va aparte (H6).
 */
const COLUMNAS_CONFIGURACION_GENERAL = [
  'id',
  'empresa_json',
  'tarifas_json',
  'plantillas_doc_json',
  'tiers_json',
  'categorias_gasto_json',
  'tipo_cambio_usd',
  'tipo_cambio_actualizado_en',
  'tipo_cambio_actualizado_por',
  'iva_porcentaje_default',
  'actualizado_por',
  'actualizado_en',
].join(', ');

/** Columnas estrictas del encabezado: solo el estado del TC diario (H6). */
const COLUMNAS_TIPO_CAMBIO_DIARIO = 'tipo_cambio_usd, tipo_cambio_actualizado_en';

/** Lee el singleton y aplica fallbacks de contrato en un único punto. */
export async function obtenerConfiguracionGeneral(
  cliente: ClienteConfiguracion = crearClienteSupabaseAdmin(),
): Promise<ConfiguracionSistema> {
  const { data, error } = await cliente
    .from('configuracion_sistema')
    .select(COLUMNAS_CONFIGURACION_GENERAL)
    .eq('id', 'main')
    .maybeSingle();

  if (error) throw error;
  return combinarConfiguracion(data as FilaConfiguracionSistema | null);
}

/**
 * Lectura del singleton compartida por el layout y la página de la MISMA
 * petición.
 *
 * `cache()` memoriza por identidad de argumentos, y el cliente admin por
 * defecto es un objeto nuevo en cada llamada: por eso la función cacheada no
 * recibe argumentos y crea el cliente por dentro. No se comparte entre
 * peticiones (vive en el almacén del render), así que una configuración recién
 * guardada se lee fresca en la siguiente petición. Dentro de la misma petición,
 * quien necesite el valor posterior a una escritura debe leer con su propio
 * cliente (`obtenerConfiguracionGeneral(cliente)`), que no pasa por aquí.
 */
const configuracionDeLaPeticion = cache(async () => obtenerConfiguracionGeneral());

/** Consulta de dos columnas para el encabezado (H6); no trae ningún JSONB. */
async function consultarFilaTipoCambioDiario(
  cliente: ClienteConfiguracion,
): Promise<FilaTipoCambioDiario | null> {
  const { data, error } = await cliente
    .from('configuracion_sistema')
    .select(COLUMNAS_TIPO_CAMBIO_DIARIO)
    .eq('id', 'main')
    .maybeSingle();

  if (error) throw error;
  return (data ?? null) as FilaTipoCambioDiario | null;
}

/**
 * Lectura ligera del mismo singleton para el layout. Se cachea por petición
 * para que el encabezado no repita la consulta al navegar dentro del shell.
 */
const tipoCambioDiarioDeLaPeticion = cache(async () =>
  consultarFilaTipoCambioDiario(crearClienteSupabaseAdmin()),
);

/**
 * Actualiza solo una sección bajo el lock de la RPC. `datos` es JSON para
 * secciones estructuradas y un número para tipo de cambio/IVA.
 */
export async function actualizarConfiguracionSeccion(
  cliente: ClienteConfiguracion,
  seccion: SeccionConfiguracion,
  datos: Json | null,
  actualizadoPor: string,
): Promise<ConfiguracionSistema> {
  const esSeccionNumerica = seccion === 'tipo_cambio' || seccion === 'iva';
  const valor = esSeccionNumerica && typeof datos === 'number' ? datos : null;
  const json = esSeccionNumerica ? null : datos;
  const { data, error } = await cliente.rpc('actualizar_configuracion_seccion', {
    p_seccion: seccion,
    p_datos: json,
    // El parámetro SQL es nullable (la RPC valida cada sección y exige valor
    // solo en las numéricas); los tipos generados no lo expresan sin DEFAULT.
    p_valor: valor as number,
    p_actualizado_por: actualizadoPor,
  });

  if (error) throw error;
  if (!data) throw new Error('La RPC no devolvió la configuración actualizada');
  return filaAConfiguracionSistema(filaDesdeRpc(data));
}

/** Obtiene el tipo de cambio vigente con fallback defensivo. */
export async function obtenerTipoCambioVigente(
  cliente?: ClienteConfiguracion,
): Promise<number> {
  const configuracion = cliente
    ? await obtenerConfiguracionGeneral(cliente)
    : await configuracionDeLaPeticion();
  return configuracion.tipoCambioUsd;
}

/**
 * Estado del TC diario (ACC-06): usa la fecha dedicada de captura, no
 * `actualizado_en`, que cambia con cualquier sección de configuración.
 */
export async function obtenerEstadoTipoCambioDiario(
  cliente?: ClienteConfiguracion,
  ahora: Date = new Date(),
): Promise<EstadoTipoCambioDiario> {
  const fila = cliente
    ? await consultarFilaTipoCambioDiario(cliente)
    : await tipoCambioDiarioDeLaPeticion();
  return evaluarTipoCambioDiario({
    ...tipoCambioDiarioDesdeFila(fila),
    ahora,
  });
}

/** Lista cuentas ordenadas sin permitir que el cliente elija columnas sensibles. */
export async function listarCuentasBancarias(
  cliente: ClienteConfiguracion = crearClienteSupabaseAdmin(),
  soloActivas = true,
): Promise<CuentaBancaria[]> {
  let consulta = cliente
    .from('cuentas_bancarias')
    .select('id, banco, numero_cuenta, clabe, moneda, titular, activa, creado_en, actualizado_en')
    .order('banco', { ascending: true })
    .order('numero_cuenta', { ascending: true });
  if (soloActivas) consulta = consulta.eq('activa', true);

  const { data, error } = await consulta;
  if (error) throw error;
  return (data ?? []).map((fila) => filaACuentaBancaria(fila as FilaCuentaBancaria));
}

/** Lista las áreas de producción por orden administrativo y nombre. */
export async function listarAreasTrabajoConfig(
  cliente: ClienteConfiguracion = crearClienteSupabaseAdmin(),
): Promise<AreaTrabajoConfig[]> {
  const { data, error } = await cliente
    .from('areas_trabajo_config')
    .select(
      'id, codigo, nombre, color_hex, costo_hora_interno, tarifa_hora_venta, es_externo, activo, orden, tipo, padre_codigo, area_planeacion, creado_en, actualizado_en',
    )
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true });

  if (error) throw error;
  return (data ?? []).map((fila) => filaAAreaTrabajo(fila as FilaAreaTrabajoConfig));
}

/** Alta o actualización atómica de una cuenta mediante una sola sentencia. */
export async function guardarCuentaBancariaServicio(
  cliente: ClienteConfiguracion,
  entrada: GuardarCuentaBancariaInput,
): Promise<CuentaBancaria> {
  const payload: Database['public']['Tables']['cuentas_bancarias']['Insert'] = {
    banco: entrada.banco,
    numero_cuenta: entrada.numeroCuenta,
    clabe: entrada.clabe || null,
    moneda: entrada.moneda,
    titular: entrada.titular,
    activa: entrada.activa,
  };

  const consulta = entrada.id
    ? cliente
        .from('cuentas_bancarias')
        .update(payload)
        .eq('id', entrada.id)
        .select('id, banco, numero_cuenta, clabe, moneda, titular, activa, creado_en, actualizado_en')
        .single()
    : cliente
        .from('cuentas_bancarias')
        .insert(payload)
        .select('id, banco, numero_cuenta, clabe, moneda, titular, activa, creado_en, actualizado_en')
        .single();
  const { data, error } = await consulta;
  if (error) throw error;
  return filaACuentaBancaria(data as FilaCuentaBancaria);
}

/** Alta o actualización de tarifas por área; el índice único evita duplicados. */
export async function guardarAreaTrabajoServicio(
  cliente: ClienteConfiguracion,
  entrada: AreaTrabajoInput,
): Promise<AreaTrabajoConfig> {
  const payload: Database['public']['Tables']['areas_trabajo_config']['Insert'] = {
    codigo: entrada.codigo,
    nombre: entrada.nombre,
    color_hex: entrada.colorHex,
    costo_hora_interno: entrada.costoHoraInterno,
    tarifa_hora_venta: entrada.tarifaHoraVenta,
    es_externo: entrada.esExterno,
    activo: entrada.activo,
    orden: entrada.orden,
    // OBS-14: jerarquía y mapeo a las áreas macro de Planeación.
    tipo: entrada.tipo,
    padre_codigo: entrada.padreCodigo ?? null,
    area_planeacion: entrada.areaPlaneacion ?? null,
  };

  const columnas =
    'id, codigo, nombre, color_hex, costo_hora_interno, tarifa_hora_venta, es_externo, activo, orden, tipo, padre_codigo, area_planeacion, creado_en, actualizado_en';
  const consulta = entrada.id
    ? cliente
        .from('areas_trabajo_config')
        .update(payload)
        .eq('id', entrada.id)
        .select(columnas)
        .single()
    : cliente.from('areas_trabajo_config').insert(payload).select(columnas).single();
  const { data, error } = await consulta;
  if (error) throw error;
  // Las áreas se leen desde caché de catálogos (RFQ, propuesta y Catálogos).
  await invalidarCatalogosEnCache('guardar-area-trabajo');
  return filaAAreaTrabajo(data as FilaAreaTrabajoConfig);
}

/** OBS-09/PRD-11: operador activo con las áreas que puede atender. */
export type OperadorAreaConfig = {
  id: string;
  nombre: string;
  areas: string[];
};

/** Lista operadores activos y sus áreas habilitadas (códigos del catálogo). */
export async function listarOperadoresAreasServicio(
  cliente: ClienteConfiguracion = crearClienteSupabaseAdmin(),
): Promise<OperadorAreaConfig[]> {
  const [respuestaUsuarios, respuestaAsignaciones] = await Promise.all([
    cliente
      .from('usuarios')
      .select('id, nombre_completo')
      .eq('rol', 'operador')
      .eq('activo', true)
      .order('nombre_completo'),
    cliente.from('operadores_areas').select('operador_id, area_codigo'),
  ]);
  if (respuestaUsuarios.error) throw respuestaUsuarios.error;
  if (respuestaAsignaciones.error) throw respuestaAsignaciones.error;

  const porOperador = new Map<string, string[]>();
  for (const fila of respuestaAsignaciones.data ?? []) {
    const lista = porOperador.get(fila.operador_id) ?? [];
    lista.push(fila.area_codigo);
    porOperador.set(fila.operador_id, lista);
  }

  return (respuestaUsuarios.data ?? []).map((usuario) => ({
    id: usuario.id,
    nombre: usuario.nombre_completo,
    areas: porOperador.get(usuario.id) ?? [],
  }));
}

/**
 * A05: reemplaza las áreas habilitadas de un operador en una sola RPC
 * transaccional. La RPC valida actor, operador y TODOS los códigos antes de
 * escribir y serializa por operador, así que un fallo conserva la asignación
 * anterior en vez de dejar al operador sin restricciones. La lista vacía sigue
 * siendo válida y explícita (transición); el rechazo real de trabajo vive en
 * las RPC de producción. Devuelve el conjunto que quedó almacenado.
 */
export async function actualizarAreasOperadorServicio(
  cliente: ClienteConfiguracion,
  entrada: { operadorId: string; areas: readonly string[] },
  creadoPor: string,
): Promise<string[]> {
  const { data, error } = await cliente.rpc('reemplazar_areas_operador', {
    p_operador_id: entrada.operadorId,
    p_areas: [...entrada.areas],
    p_actor_id: creadoPor,
  });
  if (error) throw error;
  return (data ?? []).map((fila) => fila.area_codigo);
}
