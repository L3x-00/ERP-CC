'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { leerAvisoPiso } from '../acciones/leer-aviso-piso';
import { tareasPiso, type AvisoPiso, type TareaPiso } from '../utilidades/tareas-piso';

type Props = {
  procesos: Parameters<typeof tareasPiso>[0];
  lotes: Parameters<typeof tareasPiso>[1];
  operadorId: string;
  avisos: AvisoPiso[] | null;
  abrir: (tarea: TareaPiso) => void;
};

export function BandejaPiso({ procesos, lotes, operadorId, avisos, abrir }: Props) {
  const router = useRouter();
  const [panel, cambiar] = useState<'Trabajo' | 'Avisos' | 'Historial' | null>(null);
  const [error, informar] = useState('');
  const tareas = tareasPiso(procesos, lotes, operadorId);
  const nuevos = avisos?.filter(a => !a.leida).length ?? 0;
  const botones = 'min-h-11 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-acento-suave';
  async function ver(aviso: AvisoPiso) {
    const datos = new URLSearchParams(aviso.enlace?.split('?')[1]);
    const tarea = tareas.find(({ proceso, lote }) =>
      [proceso, ...procesos.filter(p => lote && p.loteId === lote.id)].some(p =>
        p.ordenId === datos.get('ordenId') && p.partidaId === datos.get('piso') &&
        (!datos.get('meta') || p.metaProcesoId === datos.get('meta'))));
    informar('');
    if (!aviso.leida) {
      const ok = await leerAvisoPiso(operadorId, aviso.id).catch(() => false);
      if (!ok) { informar('No se confirmó la lectura. Actualiza para comprobar que sigues en tu cuenta.'); return; }
      router.refresh();
    }
    if (tarea) { cambiar(null); abrir(tarea); }
    else {
      cambiar('Trabajo');
      informar('El trabajo cambió o ya terminó. Aquí están tus tareas actuales.');
    }
  }
  return <section className="rounded-xl border border-borde bg-superficie p-2" aria-label="Bandeja de piso">
    <button className={botones} aria-expanded={panel !== null} onClick={() => { informar(''); cambiar(panel ? null : nuevos ? 'Avisos' : 'Trabajo'); }}>
      Mi bandeja · {tareas.length} en mi lista · {nuevos}{nuevos === 50 ? '+' : ''} sin leer
    </button>
    {avisos === null && <button className={botones} onClick={() => router.refresh()}>No se cargaron los avisos. Reintentar</button>}
    {panel && <>
      <div className="flex flex-wrap gap-1">{(['Trabajo','Avisos','Historial'] as const).map(tab =>
        <button key={tab} aria-pressed={panel === tab} className={botones + ' aria-pressed:bg-acento-suave'} onClick={() => { informar(''); cambiar(tab); }}>{tab}</button>)}</div>
      {error && <p role="status" className="p-2">{error} <button className="underline" onClick={() => router.refresh()}>Actualizar</button></p>}
      <div className="grid max-h-[55dvh] gap-2 overflow-auto p-1 sm:grid-cols-2">
        {panel === 'Trabajo' ? tareas.length ? tareas.map(t => <button type="button" key={t.lote?.id ?? t.proceso.id}
          className="rounded-lg border border-borde p-3 text-left" onClick={() => { cambiar(null); abrir(t); }}>
          <strong>{t.proceso.folioSii || t.proceso.folioOrden} · {t.lote?.codigo ?? t.proceso.codigoPieza} · {t.proceso.procesoNombre}</strong>
          <span className="block text-sm">{t.motivo}</span><b className="text-acento">{t.accion}</b>
        </button>) : <p>No tienes trabajos asignados.</p>
          : (avisos ?? []).filter(a => a.leida === (panel === 'Historial')).map(a => <button key={a.id} className="rounded-lg border border-borde p-3 text-left" onClick={() => void ver(a)}>
            <strong>{a.titulo}</strong><span className="block text-sm">{a.mensaje}</span><b className="text-acento">Ver mis tareas</b>
          </button>)}
        {panel !== 'Trabajo' && !avisos?.some(a => a.leida === (panel === 'Historial')) && <p>{panel === 'Avisos' ? 'Estás al día.' : 'No hay avisos leídos recientes.'}</p>}
      </div>
    </>}
  </section>;
}
