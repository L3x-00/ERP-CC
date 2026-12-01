'use server';

import { createHash } from 'node:crypto';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { nuevoCorrelationId, registrarLog } from '@/nucleo/auditoria/registrar-log';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import {
  construirRutaArchivo,
  descartarSubidaArchivo,
  registrarArchivo,
} from '@/nucleo/almacenamiento/archivos/servicio';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { obtenerConfiguracionGeneral } from '@/modulos/configuracion/servicios/configuracion-servicio';
import { hoyIso } from '@/modulos/planeacion/utilidades/fechas-planeacion';
import { traducirErrorPropuesta } from '@/modulos/propuestas/servicios/errores-propuesta';
import { obtenerFechasRfq } from '@/modulos/propuestas/servicios/obtener-propuesta';
import {
  construirDocumentoPropuesta,
  type DocumentoPropuesta,
} from '@/modulos/propuestas/servicios/pdf/documento-propuesta';
import { jsonASnapshotCabecera } from '@/modulos/propuestas/tipos/indice';
import { esquemaGenerarPdfRevision } from '@/modulos/propuestas/validaciones/esquemas-propuestas';

const BUCKET = 'propuestas-pdf';

/**
 * Tope defensivo del PDF que llega del navegador. El esquema ya limita el
 * base64 a 4 M caracteres (~3 MiB de PDF) y `bodySizeLimit` de las acciones a
 * 4 MB; este control evita procesar una carga desmedida si algo cambia.
 */
const MAXIMO_PDF_BYTES = 3 * 1024 * 1024;

/**
 * La representación visual puede incluir metadatos internos del renderer que
 * cambian entre ejecuciones. La idempotencia se basa en el contenido comercial
 * que el cliente ve, no en esos bytes variables del contenedor PDF.
 */
function hashContenidoDocumento(documento: ReturnType<typeof construirDocumentoPropuesta>): string {
  return createHash('sha256').update(JSON.stringify(documento)).digest('hex');
}

export type ResultadoGenerarPdf =
  | { estado: 'renderizar'; documento: DocumentoPropuesta }
  | {
      estado: 'registrado';
      pdfId: string;
      archivoId: string;
      version: number;
      yaExistia: boolean;
    };

/**
 * SII-B4.7: genera el PDF privado de una revisión READY_TO_SEND.
 *
 * - Contenido público (sin costo/margen/horas/ruteo/notas internas).
 * - Idempotente: mismo contenido (hash SHA-256) ⇒ devuelve el PDF existente.
 * - Si el registro falla después de subir, se limpia el binario y el metadato.
 *
 * El PDF se compone en el navegador porque Cloudflare Workers no puede compilar
 * el WASM que `@react-pdf/layout` usa para maquetar. En una primera llamada la
 * acción devuelve el documento a imprimir; en la segunda recibe los bytes y los
 * registra con el mismo hash calculado en el servidor.
 */
export async function generarPdfRevisionAccion(
  entrada: unknown,
): Promise<RespuestaAccion<ResultadoGenerarPdf>> {
  const analisis = esquemaGenerarPdfRevision.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (!(await can(usuario, 'propuesta_generar_pdf'))) {
    return { exito: false, error: 'Sin permiso para generar el PDF de la propuesta' };
  }

  const admin = crearClienteSupabaseAdmin();
  const { data: revision, error: errorRevision } = await admin
    .from('propuesta_revisiones')
    .select('id, propuesta_id, letra, folio_revision, estado, motivo_creacion, snapshot_cabecera, requiere_revision_ruteo, requiere_revision_costeo, canal_envio, destino_envio, enviado_en, enviado_por, validada_en, validada_por, creado_por, creado_en, actualizado_en')
    .eq('id', analisis.data.revisionId)
    .maybeSingle();
  if (errorRevision || !revision) {
    return { exito: false, error: 'La revisión no existe' };
  }
  if (revision.estado !== 'READY_TO_SEND') {
    return { exito: false, error: 'Genera el PDF cuando la revisión esté lista para enviar' };
  }

  const { data: items } = await admin
    .from('propuesta_items')
    .select('id, revision_id, revision_origen_id, rfq_item_id, codigo, descripcion, cantidad, material_id, espesor_id, acabado, notas, precio_unitario, es_descuento, activo, creado_en, actualizado_en')
    .eq('revision_id', revision.id)
    .order('codigo', { ascending: true });

  // El RFQ queda congelado al crear la Rev A, así que su plazo comercial es el
  // mismo en todas las revisiones. Un fallo de lectura solo omite la línea.
  const { data: propuesta } = await admin
    .from('propuestas')
    .select('rfq_id')
    .eq('id', revision.propuesta_id)
    .maybeSingle();
  const fechasRfq = propuesta ? await obtenerFechasRfq(admin, propuesta.rfq_id) : null;

  const snapshot = jsonASnapshotCabecera(revision.snapshot_cabecera);
  const configuracion = await obtenerConfiguracionGeneral(admin);
  const documento = construirDocumentoPropuesta({
    folioRevision: revision.folio_revision,
    fecha: hoyIso(new Date(revision.validada_en ?? revision.actualizado_en)),
    moneda: snapshot.moneda,
    empresa: {
      nombre: configuracion.empresa.nombre,
      razonSocial: configuracion.empresa.razonSocial,
      rfc: configuracion.empresa.rfc,
      direccion: configuracion.empresa.direccion,
      telefono: configuracion.empresa.telefono,
      email: configuracion.empresa.email,
      logoUrl: configuracion.empresa.logoUrl,
    },
    cliente: snapshot.cliente ?? {
      razonSocial: null,
      nombreComercial: null,
      rfc: null,
      correo: null,
    },
    contacto: snapshot.contacto,
    condicionesPago: snapshot.condicionesPago,
    plazoComercial: fechasRfq?.plazoComercial ?? null,
    ivaPorcentaje: snapshot.ivaPorcentaje,
    items: (items ?? []).map((item) => ({
      codigo: item.codigo,
      descripcion: item.descripcion,
      cantidad: Number(item.cantidad),
      precioUnitario: Number(item.precio_unitario),
      esDescuento: item.es_descuento,
      activo: item.activo,
    })),
  });

  // Idempotencia por contenido: el hash sale del documento, no de los bytes,
  // así que se puede consultar antes de pagar el render del PDF.
  const hash = hashContenidoDocumento(documento);
  const { data: existente } = await admin
    .from('propuesta_pdfs')
    .select('id, archivo_id, version, vigente')
    .eq('revision_id', revision.id)
    .eq('contenido_hash', hash)
    .maybeSingle();
  if (existente) {
    if (!existente.vigente) {
      // Obs. cliente 2026-10-12: al reabrir («Editar») el PDF vigente queda
      // invalidado; si el contenido no cambió, regenerarlo lo reactiva.
      const { error: errorDesmarcar } = await admin
        .from('propuesta_pdfs')
        .update({ vigente: false })
        .eq('revision_id', revision.id)
        .eq('vigente', true);
      const { error: errorVigencia } = await admin
        .from('propuesta_pdfs')
        .update({ vigente: true })
        .eq('id', existente.id);
      if (errorDesmarcar || errorVigencia) {
        console.error('[PROPUESTAS] No se pudo reactivar el PDF vigente:', errorVigencia?.message);
        return { exito: false, error: 'No se pudo reactivar el PDF de la propuesta' };
      }
    }
    return {
      exito: true,
      datos: {
        estado: 'registrado',
        pdfId: existente.id,
        archivoId: existente.archivo_id,
        version: existente.version,
        yaExistia: true,
      },
    };
  }

  // Primera fase: el navegador compone el PDF con este documento. Enviarlo no
  // filtra información: es exactamente el contenido comercial que ya se imprime.
  if (!analisis.data.contenidoPdf) {
    return { exito: true, datos: { estado: 'renderizar', documento } };
  }

  const bytes = Buffer.from(analisis.data.contenidoPdf, 'base64');
  if (bytes.length <= 5 || bytes.length > MAXIMO_PDF_BYTES) {
    return { exito: false, error: 'El PDF recibido no es válido' };
  }
  // Firma del contenedor: descarta cargas arbitrarias con una cadena cualquiera.
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { exito: false, error: 'El PDF recibido no es válido' };
  }

  const nombreArchivo = `Propuesta ${revision.folio_revision}.pdf`;
  const ruta = construirRutaArchivo('propuesta_revision', revision.id, nombreArchivo);
  const { error: errorSubida } = await admin.storage
    .from(BUCKET)
    .upload(ruta, bytes, { contentType: 'application/pdf', upsert: false });
  if (errorSubida) {
    console.error('[PROPUESTAS] No se pudo subir el PDF:', errorSubida.message);
    return { exito: false, error: 'No se pudo subir el PDF de la propuesta' };
  }

  let archivoId: string | null = null;
  try {
    const registrado = await registrarArchivo(admin, {
      entidad: 'propuesta_revision',
      entidadId: revision.id,
      temaCodigo: 'pdf',
      clase: 'pdf',
      nombreOriginal: nombreArchivo,
      nombreErp: `${revision.folio_revision}.pdf`,
      bucket: BUCKET,
      rutaStorage: ruta,
      mime: 'application/pdf',
      tamanoBytes: bytes.length,
      subidoPor: usuario.id,
    });
    archivoId = registrado.id;

    const correlationId = nuevoCorrelationId();
    const { data, error } = await admin.rpc('registrar_pdf_revision', {
      p_revision_id: revision.id,
      p_archivo_id: registrado.id,
      p_contenido_hash: hash,
      p_actor: usuario.id,
      p_correlation_id: correlationId,
    });
    if (error || data === null || typeof data !== 'object' || Array.isArray(data)) {
      console.error('[PROPUESTAS] Registro de PDF rechazado:', error?.message);
      await registrarLog(
        usuario,
        'registrar_pdf_revision_rechazado',
        'propuestas',
        revision.id,
        { codigo: (error?.message ?? 'sin_respuesta').slice(0, 120) },
        correlationId,
      );
      return {
        exito: false,
        error: traducirErrorPropuesta(error?.message ?? '', error?.details ?? undefined),
      };
    }

    const bruto = data as Record<string, unknown>;
    const pdfId = typeof bruto.pdfId === 'string' ? bruto.pdfId : null;
    const version = typeof bruto.version === 'number' ? bruto.version : 1;
    if (!pdfId) {
      return { exito: false, error: 'Respuesta inválida del servidor' };
    }

    await registrarLog(
      usuario,
      'generar_pdf_revision',
      'propuestas',
      revision.id,
      { pdfId, version: version, hash },
      correlationId,
    );

    return {
      exito: true,
      datos: {
        estado: 'registrado',
        pdfId,
        archivoId: registrado.id,
        version,
        yaExistia: false,
      },
    };
  } catch (error) {
    console.error('[PROPUESTAS] Fallo al registrar el PDF:', error);
    // Compensación: el binario y el metadato no quedan huérfanos.
    if (archivoId) await admin.from('archivos').delete().eq('id', archivoId);
    await descartarSubidaArchivo(admin, BUCKET, ruta);
    return { exito: false, error: 'No se pudo registrar el PDF de la propuesta' };
  }
}
