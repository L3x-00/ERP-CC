'use client';

import { useEffect } from 'react';

import { Button } from '@/compartido/componentes/ui/button';

/**
 * Frontera de error de la zona de piso. La sesión PIN ya no caduca por tiempo:
 * si una consulta falla de forma transitoria, se reintenta sola en lugar de
 * mandar al operador al teclado del PIN. El botón permite forzar el reintento.
 */
export default function ErrorPiso({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Reintento automático mientras la tablet se reconecta.
    const temporizador = window.setTimeout(reset, 5_000);
    return () => window.clearTimeout(temporizador);
  }, [reset, error]);

  return (
    <main
      data-testid="error-piso"
      className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <h1 className="text-xl font-bold text-texto-primario">Reconectando con el taller</h1>
      <p className="text-sm text-texto-secundario">
        No pudimos cargar los datos en este momento. Tu sesión sigue abierta; el sistema
        reintentará solo en unos segundos.
      </p>
      <Button type="button" onClick={reset}>
        Reintentar ahora
      </Button>
    </main>
  );
}
