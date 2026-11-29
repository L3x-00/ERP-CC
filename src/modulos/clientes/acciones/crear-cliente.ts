'use server';

import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { registrarLog, nuevoCorrelationId } from '@/nucleo/auditoria/registrar-log';
import { esquemaCrearCliente } from '@/modulos/clientes/validaciones/cliente-schema';
import { resolverCredito } from '@/modulos/clientes/servicios/condiciones-comerciales';
import type {
  CampoDuplicadoCliente,
  ClienteEnConflicto,
  ConflictoAltaCliente,
  CondicionesPagoCliente,
  EstadoCliente,
  ResultadoCrearCliente,
} from '@/modulos/clientes/tipos/indice';
import type { Json } from '@/compartido/tipos/supabase';

const CAMPOS_DUPLICADO: readonly CampoDuplicadoCliente[] = ['rfc', 'correo', 'razon_social'];
const ESTADOS_CLIENTE: readonly EstadoCliente[] = ['prospecto', 'activo', 'inactivo'];
const CONDICIONES_PAGO: readonly CondicionesPagoCliente[] = [
  'contado',
  '15_dias',
  '30_dias',
  'credito',
];

/** Texto legible del valor capturado que chocó con un cliente existente. */
function valorDelCampo(
  campo: CampoDuplicadoCliente,
  datos: { rfc?: string; correo?: string; razonSocial: string },
): string {
  if (campo === 'rfc') return datos.rfc?.trim() || '(sin RFC)';
  if (campo === 'correo') return datos.correo?.trim() || '(sin correo)';
  return datos.razonSocial.trim();
}

/** Mensaje que nombra el campo exacto y el cliente que ya lo usa. */
function mensajeDuplicado(
  conflicto: ConflictoAltaCliente,
  datos: { rfc?: string; correo?: string; razonSocial: string },
): string {
  const referencia =
    [conflicto.cliente.folio, conflicto.cliente.razonSocial].filter(Boolean).join(' · ') ||
    conflicto.cliente.razonSocial;
  const valor = valorDelCampo(conflicto.campo, datos);
  if (conflicto.campo === 'rfc') {
    return `El RFC ${valor} ya está registrado en el cliente ${referencia}.`;
  }
  if (conflicto.campo === 'correo') {
    return `El correo ${valor} ya está registrado en el cliente ${referencia}.`;
  }
  return `La razón social ${valor} ya está registrada en el cliente ${referencia}.`;
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

/**
 * Lee el DETAIL que emite la RPC. Versiones anteriores solo mandaban el folio;
 * esta tolera ambos formatos para no romper si app y base se despliegan por
 * separado.
 */
function leerConflicto(detalles: string | null): ConflictoAltaCliente | null {
  if (!detalles) return null;
  let crudo: unknown;
  try {
    crudo = JSON.parse(detalles);
  } catch {
    return null;
  }
  if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) return null;

  const raiz = crudo as Record<string, unknown>;
  const campo = raiz.campo;
  if (typeof campo !== 'string' || !CAMPOS_DUPLICADO.includes(campo as CampoDuplicadoCliente)) {
    return null;
  }
  const clienteCrudo = raiz.cliente;
  if (!clienteCrudo || typeof clienteCrudo !== 'object' || Array.isArray(clienteCrudo)) {
    return null;
  }

  const c = clienteCrudo as Record<string, unknown>;
  const id = texto(c.id);
  const razonSocial = texto(c.razonSocial);
  if (!id || !razonSocial) return null;

  const estado = texto(c.estado);
  const condiciones = texto(c.condicionesPago);
  const cliente: ClienteEnConflicto = {
    id,
    folio: texto(c.folio),
    razonSocial,
    nombreComercial: texto(c.nombreComercial) ?? razonSocial,
    rfc: texto(c.rfc),
    contacto: texto(c.contacto),
    correo: texto(c.correo),
    telefono: texto(c.telefono),
    condicionesPago:
      condiciones !== null && (CONDICIONES_PAGO as readonly string[]).includes(condiciones)
        ? (condiciones as CondicionesPagoCliente)
        : null,
    estado:
      estado !== null && (ESTADOS_CLIENTE as readonly string[]).includes(estado)
        ? (estado as EstadoCliente)
        : 'activo',
  };

  return { campo: campo as CampoDuplicadoCliente, cliente };
}

/**
 * Crea un cliente y su contacto principal de forma atómica (SII-B2.2).
 *
 * Toda la transacción vive en la RPC `crear_cliente_con_contacto`: si el
 * contacto falla, el cliente no se persiste. La Server Action valida actor,
 * permisos (`cliente_editar`; `ver_finanzas` si asigna límite) y traduce el
 * error `cliente_duplicado` a un mensaje que nombra el campo exacto (RFC,
 * correo o razón social) y devuelve el cliente existente para que la UI ofrezca
 * seleccionarlo. El folio lo asigna la base; el cliente nunca lo envía.
 *
 * Compatibilidad: las llamadas legadas que mandan `contacto` como texto crean
 * el contacto principal con ese nombre; si no mandan nada, el alta sigue
 * siendo válida y registra solo el cliente.
 */
export async function crearClienteAccion(
  entrada: unknown,
): Promise<ResultadoCrearCliente> {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) {
    return { exito: false, error: 'No autorizado' };
  }

  const analisis = esquemaCrearCliente.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  if (!(await can(usuario, 'cliente_editar'))) {
    return { exito: false, error: 'Sin permiso para crear clientes' };
  }

  const datos = analisis.data;

  // Otorgar crédito inicial es una decisión financiera, no de captura comercial.
  if (datos.limiteCredito > 0 && !(await can(usuario, 'ver_finanzas'))) {
    return { exito: false, error: 'Sin permiso para asignar límite de crédito' };
  }
  const tocaCredito =
    datos.creditoHabilitado === true ||
    (datos.diasCredito !== undefined && datos.diasCredito !== null && datos.diasCredito > 0);
  if (tocaCredito && !(await can(usuario, 'cliente_comercial'))) {
    return { exito: false, error: 'Sin permiso para habilitar condiciones de crédito' };
  }

  // Compatibilidad: `contacto` (texto) era la cabecera legada; si no llega el
  // objeto de contacto principal, se crea uno con ese nombre.
  const contactoTexto = datos.contacto?.trim() ?? '';
  const contactoPrincipal = datos.contactoPrincipal
    ? {
        nombre: datos.contactoPrincipal.nombre,
        puesto: datos.contactoPrincipal.puesto,
        correo: datos.contactoPrincipal.correo,
        telefono: datos.contactoPrincipal.telefono,
      }
    : contactoTexto.length >= 2
      ? { nombre: contactoTexto }
      : null;

  let comercial: ReturnType<typeof resolverCredito>;
  try {
    comercial = resolverCredito({
      creditoHabilitado: datos.creditoHabilitado,
      diasCredito: datos.diasCredito,
      condicionesPago: datos.condicionesPago,
    });
  } catch (error) {
    const requeridos =
      error instanceof RangeError && error.message === 'dias_credito_requeridos';
    return {
      exito: false,
      error: requeridos ? 'Indica los días de crédito del cliente' : 'Días de crédito inválidos',
    };
  }

  const pDatos: Record<string, unknown> = {
    nombre_comercial: datos.nombreComercial,
    razon_social: datos.razonSocial,
    rfc: datos.rfc ?? '',
    correo: datos.correo ?? '',
    telefono: datos.telefono ?? '',
    estado: datos.estado,
    moneda: datos.moneda ?? 'MXN',
    limite_credito: datos.limiteCredito,
    condiciones_pago: datos.condicionesPago ?? null,
    direccion_fiscal: datos.direccionFiscal ?? null,
    direccion_envio: datos.direccionEnvio ?? null,
    contacto_cabecera: contactoTexto ? contactoTexto : null,
    contacto: contactoPrincipal,
  };
  if (comercial) {
    pDatos.credito_habilitado = comercial.creditoHabilitado;
    pDatos.dias_credito = comercial.diasCredito;
  }

  const admin = crearClienteSupabaseAdmin();
  const { data, error } = await admin.rpc('crear_cliente_con_contacto', {
    p_datos: pDatos as Json,
    p_actor: usuario.id,
  });

  if (error) {
    if (error.message.includes('cliente_duplicado')) {
      const conflicto = leerConflicto(error.details);
      if (conflicto) {
        return {
          exito: false,
          codigo: conflicto.campo,
          error: mensajeDuplicado(conflicto, datos),
          conflicto,
        };
      }
      // Compatibilidad: DETAIL antiguo con solo el folio.
      const folio = typeof error.details === 'string' ? error.details.trim() : '';
      return {
        exito: false,
        codigo: 'cliente_duplicado',
        error: folio
          ? `Ya existe un cliente con los mismos datos (${folio})`
          : 'Ya existe un cliente con un dato único que coincide. Revisa RFC, correo y razón social.',
      };
    }
    if (error.message.includes('folio_no_disponible')) {
      return {
        exito: false,
        codigo: 'folio_no_disponible',
        error: 'No se pudo asignar un folio al cliente. Intenta de nuevo.',
      };
    }
    if (error.message.includes('cliente_conflicto_desconocido')) {
      return {
        exito: false,
        codigo: 'cliente_conflicto_desconocido',
        error: 'No se pudo crear el cliente por un conflicto con un dato único. Revisa los campos e intenta de nuevo.',
      };
    }
    if (error.message.includes('sin_permiso')) {
      return { exito: false, error: 'Sin permiso para crear clientes' };
    }
    console.error('[CLIENTES] Alta rechazada:', error.message);
    return { exito: false, error: 'No se pudo crear el cliente' };
  }

  const resultado =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const clienteId = typeof resultado?.clienteId === 'string' ? resultado.clienteId : null;
  const folio = typeof resultado?.folio === 'string' ? resultado.folio : null;
  const contactoId = typeof resultado?.contactoId === 'string' ? resultado.contactoId : null;
  if (!clienteId) {
    return { exito: false, error: 'No se pudo crear el cliente' };
  }

  const correlationId = nuevoCorrelationId();
  await registrarLog(
    usuario,
    'crear',
    'clientes',
    clienteId,
    {
      razonSocial: datos.razonSocial,
      folio,
      contactoId,
    },
    correlationId,
  );

  return { exito: true, datos: { id: clienteId, folio } };
}
