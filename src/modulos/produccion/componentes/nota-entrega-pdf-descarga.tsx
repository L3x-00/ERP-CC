'use client';

import { PDFDownloadLink } from '@react-pdf/renderer';

import type { DocumentoNotaEntrega } from '@/modulos/produccion/servicios/nota-entrega-documento-servicio';
import { NotaEntregaPdfProfesional } from '@/modulos/produccion/componentes/nota-entrega-pdf-profesional';

/**
 * Descarga del PDF de la nota de entrega.
 *
 * Vive en su propio módulo para que `nota-entrega-documento-boton` lo cargue
 * con `next/dynamic({ ssr: false })`. El motor de PDF (`@react-pdf/renderer`,
 * `pdfkit`, `fontkit`) solo se usa en el navegador; mantenerlo importado de
 * forma estática desde un componente cliente metía ~6 MB en el handler SSR del
 * Worker sin que ninguna ruta del servidor los usara (H2 de
 * `docs/auditoria-reauditoria-fases-1-7-2026-11-30.md`).
 */
export default function NotaEntregaPdfDescarga({
  documento,
}: {
  documento: DocumentoNotaEntrega;
}) {
  const folio = documento.nota.folioSii ?? documento.nota.folio;

  return (
    <PDFDownloadLink
      document={<NotaEntregaPdfProfesional documento={documento} />}
      fileName={`Nota de entrega ${folio}.pdf`}
      data-testid={`descargar-acta-${folio}`}
      className="inline-flex h-9 items-center justify-center rounded-lg border border-borde-fuerte bg-superficie px-3 text-sm font-semibold text-texto-primario transition-colors hover:bg-superficie-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento/40"
    >
      {({ loading, error }) =>
        error ? 'No se pudo preparar el PDF' : loading ? 'Preparando PDF…' : 'Descargar PDF'
      }
    </PDFDownloadLink>
  );
}
