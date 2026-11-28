'use client';

import type {
  ResumenContadorPeriodo,
  ResumenFinanzasDashboard,
  TarjetaMetrica,
  UnidadTarjetaMetrica,
} from '@/modulos/dashboard/tipos/indice';
import { formatearValor, textoCambio } from '@/modulos/dashboard/componentes/widget-metrica-kpi';

/**
 * Vista de administrador: cuatro cifras principales y tres resúmenes breves.
 * Solo reordena datos ya autorizados por el servidor; no consulta ni calcula.
 * Los nombres son de uso cotidiano: sin siglas, flechas ni términos de sistema.
 */
export const CIFRAS_PRINCIPALES = [
  { id: 'ventas-total-facturado', etiqueta: 'Ventas facturadas' },
  { id: 'pipeline-activo', etiqueta: 'Ventas en camino' },
  { id: 'conversion-pipeline', etiqueta: 'Cotizaciones ganadas' },
  { id: 'utilidad-neta', etiqueta: 'Ganancia del periodo' },
] as const;

type FilaResumen = {
  id: string;
  etiqueta: string;
  unidad: UnidadTarjetaMetrica;
};

export const AREAS_RESUMEN: readonly {
  titulo: string;
  descripcion: string;
  filas: readonly FilaResumen[];
}[] = [
  {
    titulo: 'Comercial',
    descripcion: 'Clientes y cotizaciones.',
    filas: [
      { id: 'ventas-netas', etiqueta: 'Ventas sin impuestos', unidad: 'moneda' },
      { id: 'tiempo-respuesta-cotizacion', etiqueta: 'Tiempo de respuesta', unidad: 'cantidad' },
      { id: 'respondidas-24h', etiqueta: 'Respondidas en 24 horas', unidad: 'porcentaje' },
      { id: 'pipeline-equipo', etiqueta: 'Oportunidades del equipo', unidad: 'cantidad' },
    ],
  },
  {
    titulo: 'Operación',
    descripcion: 'Órdenes y trabajo del taller.',
    filas: [
      { id: 'ordenes-activas', etiqueta: 'Órdenes activas', unidad: 'cantidad' },
      { id: 'ordenes-atrasadas', etiqueta: 'Órdenes atrasadas', unidad: 'cantidad' },
      { id: 'ordenes-internas-ti', etiqueta: 'Trabajos internos', unidad: 'cantidad' },
      { id: 'costos-reconocidos', etiqueta: 'Costo de producción', unidad: 'moneda' },
      { id: 'costo-ti-periodo', etiqueta: 'Costo de trabajos internos', unidad: 'moneda' },
    ],
  },
  {
    titulo: 'Finanzas',
    descripcion: 'Cuentas y movimientos del periodo.',
    filas: [
      { id: 'ar-pendiente-contador', etiqueta: 'Por cobrar', unidad: 'moneda' },
      { id: 'ar-vencido-contador', etiqueta: 'Vencido', unidad: 'moneda' },
      { id: 'cxp-pendiente-contador', etiqueta: 'Por pagar', unidad: 'moneda' },
      { id: 'gastos-periodo', etiqueta: 'Gastos del periodo', unidad: 'moneda' },
      { id: 'flujo-neto-contador', etiqueta: 'Dinero que entró y salió', unidad: 'moneda' },
    ],
  },
];

/** Las cifras que faltan se toman del bloque financiero ya autorizado. */
function valorResumen(
  id: string,
  unidad: UnidadTarjetaMetrica,
  porId: ReadonlyMap<string, TarjetaMetrica>,
  finanzas: ResumenFinanzasDashboard,
  contador?: ResumenContadorPeriodo,
): { valor: string | number; unidad: UnidadTarjetaMetrica } | null {
  const tarjeta = porId.get(id);
  if (tarjeta) return { valor: tarjeta.valor, unidad: tarjeta.unidad };
  const alternativas: Record<string, number | null> = {
    'ar-pendiente-contador': finanzas.arPendiente,
    'ar-vencido-contador': finanzas.arVencido,
    'cxp-pendiente-contador': finanzas.cxpPendiente,
    'gastos-periodo': finanzas.gastosTotal,
    'flujo-neto-contador': contador?.flujoCaja.netoMxn ?? null,
  };
  const valor = alternativas[id];
  return valor === undefined || valor === null ? null : { valor, unidad };
}

export interface ResumenAdminProps {
  tarjetas: readonly TarjetaMetrica[];
  finanzas: ResumenFinanzasDashboard;
  contador?: ResumenContadorPeriodo;
}

export function ResumenAdmin({ tarjetas, finanzas, contador }: ResumenAdminProps) {
  const porId = new Map(tarjetas.map((tarjeta) => [tarjeta.id, tarjeta]));

  return (
    <>
      <section aria-label="Cifras principales" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CIFRAS_PRINCIPALES.map(({ id, etiqueta }, indice) => {
          const tarjeta = porId.get(id);
          if (!tarjeta) return null;
          const destacada = indice === 0;
          return (
            <article
              key={id}
              data-testid={`kpi-${id}`}
              aria-label={etiqueta}
              className={`rounded-xl p-4 shadow-suave transition-[box-shadow,transform] duration-200 ease-suave hover:-translate-y-0.5 hover:shadow-md ${destacada ? 'bg-acento text-white dark:text-fondo' : 'bg-superficie text-texto-primario'}`}
            >
              <p className={`text-xs font-medium ${destacada ? 'text-white dark:text-fondo' : 'text-texto-secundario'}`}>{etiqueta}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatearValor(tarjeta)}</p>
              <p className={`mt-2 text-xs ${destacada ? 'text-white dark:text-fondo' : 'text-texto-secundario'}`}>
                {textoCambio(tarjeta)}
              </p>
            </article>
          );
        })}
      </section>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {AREAS_RESUMEN.map((area) => (
          <section key={area.titulo} aria-label={area.titulo} className="rounded-xl bg-superficie p-4 shadow-suave">
            <h2 className="text-lg font-semibold text-texto-primario">{area.titulo}</h2>
            <p className="mt-0.5 text-xs text-texto-secundario">{area.descripcion}</p>
            <dl className="mt-3 grid gap-2">
              {area.filas.map((fila) => {
                const valor = valorResumen(fila.id, fila.unidad, porId, finanzas, contador);
                if (!valor) return null;
                return (
                  <div key={fila.id} className="flex items-baseline justify-between gap-3">
                    <dt className="text-sm text-texto-secundario">{fila.etiqueta}</dt>
                    <dd
                      data-testid={`kpi-${fila.id}`}
                      className="text-sm font-semibold tabular-nums text-texto-primario"
                    >
                      {formatearValor(valor)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </>
  );
}
