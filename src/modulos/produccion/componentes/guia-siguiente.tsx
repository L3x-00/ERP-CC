'use client';

import { nombreVisibleProceso } from '../utilidades/procesos';
import { useState } from 'react';
import { continuaciones } from '../utilidades/continuaciones';
import type { ProcesoEspacioOperador as Proceso } from '../tipos/espacio-operador';
import type { LoteTablero } from '../tipos/corridas';

export function GuiaSiguiente({procesos,lotes,operadorId,recientes,iniciar,abrirLote,ocupado}: {
  procesos: Proceso[]; lotes:LoteTablero[]; operadorId:string; recientes:string[];
  iniciar:(p:Proceso)=>void; abrirLote:(l:LoteTablero)=>void; ocupado:boolean;
}) {
  const [otras, mostrar] = useState(false);
  if (procesos.some(p => p.sesionActiva?.operadorId === operadorId ||
    (p.pendienteActualizacionAvance && p.ultimaSesion?.operadorId === operadorId))) return null;
  const lotesVistos = new Set<string>();
  const opciones = continuaciones(procesos,operadorId,recientes).filter(p => {
    if (!p.loteId) return true;
    const lote = lotes.find(l => l.id === p.loteId);
    if (!lote || lote.estado !== 'PLANIFICADA' || lotesVistos.has(lote.id)) return false;
    lotesVistos.add(lote.id);
    return lote.items.every(item => procesos.some(q => q.partidaId === item.partidaId &&
      q.loteId === lote.id && q.puedeIniciar && !q.equipoOcupadoPor && q.piezasDisponibles !== 0 &&
      (!q.reclamo || q.reclamadoPorMi) && (!q.responsableId || q.responsableId === operadorId)));
  });
  if (!opciones.length) return null;
  return <section className="rounded-xl border border-acento/40 bg-acento-suave/40 p-3" aria-label="Trabajo recomendado">
    <h2 className="text-sm font-semibold">Siguiente trabajo recomendado</h2>
    {(otras ? opciones : opciones.slice(0,1)).map(p => {
      const lote = lotes.find(l => l.id === p.loteId);
      return <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div><b>{p.folioSii || p.folioOrden} · {lote?.codigo || p.codigoPieza}</b>
          <p className="text-sm">{p.procesoPrevioNombre ? nombreVisibleProceso(p.procesoPrevioNombre) + ' → ' : ''}{nombreVisibleProceso(p.procesoNombre)}
            {' · '}{lote ? lote.items.length + ' partidas' : Math.min(p.pendientePiezas,p.piezasDisponibles ?? p.pendientePiezas) + ' piezas disponibles'}</p></div>
        <button disabled={ocupado} className="min-h-11 rounded-lg bg-acento px-4 text-sm font-semibold text-white"
          onClick={() => lote ? abrirLote(lote) : iniciar(p)}>{lote ? 'Revisar lote' : 'Revisar e iniciar'}</button>
      </div>;
    })}
    {opciones.length > 1 && <button className="min-h-11 text-sm underline" onClick={() => mostrar(!otras)}>{otras ? 'Mostrar solo la recomendación' : 'Elegir otro trabajo'}</button>}
  </section>;
}
