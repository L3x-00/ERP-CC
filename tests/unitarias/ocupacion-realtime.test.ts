// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const refrescar = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refrescar, push: vi.fn(), replace: vi.fn() }),
}));

class EventSourceFalso {
  static ultimo: EventSourceFalso | null = null;
  private readonly escuchas = new Map<string, Array<() => void>>();

  constructor() {
    EventSourceFalso.ultimo = this;
  }

  addEventListener(nombre: string, callback: () => void): void {
    const actuales = this.escuchas.get(nombre) ?? [];
    actuales.push(callback);
    this.escuchas.set(nombre, actuales);
  }

  removeEventListener(): void {}

  close(): void {}

  emitir(nombre: string): void {
    for (const callback of this.escuchas.get(nombre) ?? []) callback();
  }
}

vi.stubGlobal('EventSource', EventSourceFalso);

import { SincronizadorPisoRealtime } from '@/modulos/ordenes/componentes/sincronizador-piso-realtime';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  refrescar.mockClear();
  EventSourceFalso.ultimo = null;
});

describe('sincronizador del piso', () => {
  it('agrupa varios cambios en una sola invalidación de ocupación', async () => {
    vi.useFakeTimers();
    const cliente = new QueryClient();
    const invalidar = vi.spyOn(cliente, 'invalidateQueries');

    render(createElement(QueryClientProvider, { client: cliente },
      createElement(SincronizadorPisoRealtime)));

    const eventos = EventSourceFalso.ultimo;
    expect(eventos).not.toBeNull();
    await act(async () => {
      eventos!.emitir('open');
      eventos!.emitir('cambio');
      eventos!.emitir('cambio');
      eventos!.emitir('cambio');
    });
    expect(invalidar).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(invalidar).toHaveBeenCalledTimes(1);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['produccion', 'ocupacion-inicio'] });
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it('respeta la gracia de una operación local aunque el timer ya estuviera armado', async () => {
    vi.useFakeTimers();
    const cliente = new QueryClient();
    const invalidar = vi.spyOn(cliente, 'invalidateQueries');

    render(createElement(QueryClientProvider, { client: cliente },
      createElement(SincronizadorPisoRealtime)));
    const eventos = EventSourceFalso.ultimo!;

    await act(async () => {
      eventos.emitir('cambio');
      // La operación local empieza después de agendar el refresco.
      window.dispatchEvent(new Event('ordenes:piso-operacion-local'));
      vi.advanceTimersByTime(350);
    });
    expect(invalidar).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(invalidar).toHaveBeenCalledTimes(1);
  });
});
