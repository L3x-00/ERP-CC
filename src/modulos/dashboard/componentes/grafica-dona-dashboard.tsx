'use client';

import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { ChartContainer, type ChartConfig } from '@/compartido/componentes/ui/chart';
import type { DatoGraficaDashboard } from '@/modulos/dashboard/utilidades/graficas-dashboard';

const CONFIGURACION: ChartConfig = {
  valor: { label: 'Importe', color: 'var(--acento)' },
};

const COLORES_SERIE = [
  'var(--acento)',
  'var(--info)',
  'var(--exito)',
  'var(--advertencia)',
  'var(--peligro)',
] as const;

type PropsGraficaDonaDashboard = {
  datos: readonly DatoGraficaDashboard[];
  descripcion: string;
  formatearValor: (valor: number) => string;
  /** Total visible al centro, opcional para no alterar otros usos de la gráfica. */
  tituloCentro?: string;
  subtituloCentro?: string;
};

/** Distribución compacta. El desglose textual complementa la consulta táctil y por teclado. */
export function GraficaDonaDashboard({
  datos,
  descripcion,
  formatearValor,
  tituloCentro,
  subtituloCentro,
}: PropsGraficaDonaDashboard) {
  const total = datos.reduce((suma, dato) => suma + (Number.isFinite(dato.valor) ? dato.valor : 0), 0);
  if (datos.length === 0 || total === 0) {
    return (
      <p role="status" className="flex h-52 items-center justify-center rounded-lg bg-superficie-2 text-sm text-texto-secundario sm:h-56">
        Sin datos para graficar en el periodo.
      </p>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="relative mx-auto w-full max-w-sm">
        <ChartContainer
          config={CONFIGURACION}
          className="mx-auto h-52 w-full aspect-auto sm:h-56"
          role="img"
          aria-label={descripcion}
        >
          <PieChart>
            <Tooltip
              content={({ active, payload }) => {
                const fila = payload?.[0]?.payload as DatoGraficaDashboard | undefined;
                if (!active || !fila) return null;
                return (
                  <div className="grid min-w-32 gap-1 rounded-lg border border-borde bg-superficie px-3 py-2 text-xs shadow-elevada">
                    <span className="text-texto-secundario">{fila.etiqueta}</span>
                    <strong className="tabular-nums text-texto-primario">{formatearValor(fila.valor)}</strong>
                  </div>
                );
              }}
            />
            <Pie
              data={datos}
              dataKey="valor"
              nameKey="etiqueta"
              innerRadius="55%"
              outerRadius="82%"
              paddingAngle={2}
              isAnimationActive={false}
              stroke="var(--superficie)"
              strokeWidth={2}
            >
              {datos.map((dato, indice) => (
                <Cell key={dato.id} fill={COLORES_SERIE[indice % COLORES_SERIE.length]} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        {tituloCentro ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5" aria-hidden="true">
            <span className="text-2xl font-semibold tabular-nums text-texto-primario">{tituloCentro}</span>
            {subtituloCentro ? <span className="text-xs text-texto-secundario">{subtituloCentro}</span> : null}
          </div>
        ) : null}
      </div>
      <ul className="sr-only" aria-label={`${descripcion}. Desglose textual`}>
        {datos.map((dato) => <li key={dato.id}>{dato.etiqueta}: {formatearValor(dato.valor)}</li>)}
      </ul>
    </div>
  );
}
