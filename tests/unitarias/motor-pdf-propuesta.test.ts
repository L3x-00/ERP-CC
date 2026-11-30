// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';

const { generarPdfMock } = vi.hoisted(() => ({ generarPdfMock: vi.fn() }));

vi.mock('@/modulos/propuestas/servicios/pdf/propuesta-pdf-profesional', () => ({
  generarPdfPropuestaProfesional: (...argumentos: unknown[]) => generarPdfMock(...argumentos),
}));

import MotorPdfPropuesta from '@/modulos/propuestas/componentes/motor-pdf-propuesta';

const documento = { folio: 'CNC-1' } as never;

describe('MotorPdfPropuesta', () => {
  beforeEach(() => {
    generarPdfMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
  });

  it('compone el PDF y entrega el base64 al padre', async () => {
    generarPdfMock.mockResolvedValue(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    const onListo = vi.fn();
    const onError = vi.fn();

    render(
      createElement(MotorPdfPropuesta, { documento, onListo, onError }),
    );

    await waitFor(() => expect(onListo).toHaveBeenCalledTimes(1));
    expect(onListo).toHaveBeenCalledWith(btoa('%PDF'));
    expect(onError).not.toHaveBeenCalled();
  });

  it('avisa al padre si la generación falla', async () => {
    generarPdfMock.mockRejectedValue(new Error('sin motor'));
    const onListo = vi.fn();
    const onError = vi.fn();

    render(
      createElement(MotorPdfPropuesta, { documento, onListo, onError }),
    );

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onListo).not.toHaveBeenCalled();
  });
});
