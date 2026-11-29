import { createElement, type ReactElement } from 'react';
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { construirDocumentoPropuesta } from '@/modulos/propuestas/servicios/pdf/documento-propuesta';
import {
  PropuestaPdf,
  generarPdfPropuestaProfesional,
  logoInstitucional,
} from '@/modulos/propuestas/servicios/pdf/propuesta-pdf-profesional';

function documentoEjemplo(logoUrl: string | null = null) {
  return construirDocumentoPropuesta({
    folioRevision: 'CNC-1026_01-A',
    fecha: '2026-10-28',
    moneda: 'MXN',
    empresa: {
      nombre: 'CC Manufacturing Group',
      razonSocial: 'CC Manufacturing Group, S. de R.L. de C.V.',
      rfc: 'CCM010101AA1',
      direccion: 'Tijuana, B.C., México',
      telefono: '664 000 0000',
      email: 'ventas@ccmanufacturing.mx',
      logoUrl,
    },
    cliente: { razonSocial: 'Metales del Norte SA de CV', nombreComercial: null, rfc: null, correo: null },
    contacto: null,
    condicionesPago: '30 días',
    plazoComercial: 'Fabricación 5-7 días hábiles',
    ivaPorcentaje: 16,
    items: [{
      codigo: 'IT01', descripcion: 'Pieza óptica', cantidad: 10, precioUnitario: 100, esDescuento: false, activo: true,
    }],
  });
}

describe('PDF profesional de propuestas', () => {
  it('compone el contenido comercial público del documento', async () => {
    // `PropuestaPdf` devuelve un <Document>, pero sin JSX el tipo del elemento
    // no lo revela; `renderToBuffer` solo acepta ese nodo raíz.
    const elemento = createElement(PropuestaPdf, {
      documento: documentoEjemplo(),
    }) as unknown as ReactElement<DocumentProps>;
    const pdf = await renderToBuffer(elemento);
    const texto = pdf.toString('latin1');

    expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.3');
    expect(texto).toContain('%%EOF');
    expect(texto).toContain('Propuesta CNC-1026_01-A');
    expect(texto).toContain('CC Manufacturing Group, S. de R.L. de C.V.');
  });

  /**
   * El PDF de propuestas se compone en el navegador porque Cloudflare Workers
   * no puede compilar el WASM de `yoga-layout`. Esta prueba cubre el mismo
   * camino (`pdf().toBlob()`) que ejecuta el cliente.
   */
  it('devuelve los bytes del PDF desde el render de navegador', async () => {
    const bytes = await generarPdfPropuestaProfesional(documentoEjemplo());

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe('%PDF-1.3');
  });

  it('usa el logo configurado por la empresa y cae al institucional', () => {
    vi.stubEnv('NEXT_PUBLIC_SITIO_URL', 'https://erp.ejemplo.mx');
    expect(logoInstitucional(null)).toBe('https://erp.ejemplo.mx/logo/logosf.png');
    expect(logoInstitucional('')).toBe('https://erp.ejemplo.mx/logo/logosf.png');
    expect(logoInstitucional('https://cdn.ejemplo.mx/logo.png'))
      .toBe('https://cdn.ejemplo.mx/logo.png');
    expect(logoInstitucional('data:image/png;base64,AAAA'))
      .toBe('data:image/png;base64,AAAA');
    expect(logoInstitucional('/marca/cliente.png'))
      .toBe('https://erp.ejemplo.mx/marca/cliente.png');
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('omite el logo si no hay origen ni URL pública en lugar de romper el PDF', () => {
    vi.stubEnv('NEXT_PUBLIC_SITIO_URL', '');
    expect(logoInstitucional('/marca/cliente.png')).toBeNull();
  });
});
