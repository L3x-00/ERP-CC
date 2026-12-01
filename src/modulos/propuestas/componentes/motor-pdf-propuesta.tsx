'use client';

import { useEffect, useRef } from 'react';

import { generarPdfPropuestaProfesional } from '@/modulos/propuestas/servicios/pdf/propuesta-pdf-profesional';
import type { DocumentoPropuesta } from '@/modulos/propuestas/servicios/pdf/documento-propuesta';

/**
 * Convierte los bytes del PDF en base64 por trozos: `String.fromCharCode(...)`
 * con un array completo desborda la pila en documentos grandes.
 */
function bytesABase64(bytes: Uint8Array): string {
  const trozo = 0x8000;
  let binario = '';
  for (let i = 0; i < bytes.length; i += trozo) {
    binario += String.fromCharCode(...bytes.subarray(i, i + trozo));
  }
  return btoa(binario);
}

/**
 * Compone en el navegador el PDF de una propuesta.
 *
 * Vive en su propio módulo para que `panel-acciones-propuesta` lo cargue con
 * `next/dynamic({ ssr: false })`: así `@react-pdf/renderer`, `pdfkit` y
 * `fontkit` no entran al handler SSR del Worker (H2 de
 * `docs/auditoria-reauditoria-fases-1-7-2026-11-30.md`). El componente no
 * pinta nada; solo ejecuta la generación una vez y entrega el base64.
 */
export default function MotorPdfPropuesta({
  documento,
  onListo,
  onError,
}: {
  documento: DocumentoPropuesta;
  onListo: (contenidoBase64: string) => void;
  onError: () => void;
}) {
  const yaIniciado = useRef(false);
  // Los callbacks se leen por ref: si el padre vuelve a renderizar mientras el
  // PDF se compone, la identidad nueva no debe cancelar la generación.
  const callbacks = useRef({ onListo, onError });

  useEffect(() => {
    callbacks.current = { onListo, onError };
  }, [onListo, onError]);

  useEffect(() => {
    if (yaIniciado.current) return;
    yaIniciado.current = true;
    let cancelado = false;

    void (async () => {
      try {
        const bytes = await generarPdfPropuestaProfesional(documento);
        if (!cancelado) callbacks.current.onListo(bytesABase64(bytes));
      } catch {
        if (!cancelado) callbacks.current.onError();
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [documento]);

  return null;
}
