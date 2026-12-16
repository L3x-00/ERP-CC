'use client';

import { useState } from 'react';
import { guardarPreferencias } from '../acciones/preferencias-taller';
import type { PreferenciasTaller } from '../servicios/preferencias-taller';

const opciones = [
  ['plan','Proponer horarios según la disponibilidad de cada máquina'],
  ['responsable','Sugerir responsable cuando solo haya un operador habilitado en el plan'],
  ['siguiente','Recomendar el siguiente proceso de cada pieza o lote al operador'],
  ['anticipar','Avisar hasta dos días antes de que venza una promesa de pago'],
] as const;

export function AutomatizacionesTaller({ inicial }: { inicial: PreferenciasTaller | null }) {
  const [valores, elegir] = useState(inicial);
  const [base, guardar] = useState(inicial);
  const [ocupado, bloquear] = useState(false);
  const [mensaje, informar] = useState('');
  const [recargar, actualizar] = useState(!inicial);

  async function enviar() {
    bloquear(true);
    try {
      const respuesta = await guardarPreferencias(valores);
      if (respuesta.exito) {
        guardar(respuesta.datos);
        elegir(respuesta.datos);
        informar('Opciones guardadas. Se aplican al volver a abrir cada pantalla.');
      } else {
        informar(respuesta.error);
        actualizar(!!respuesta.recargar);
      }
    } catch {
      informar('Se interrumpió la conexión. Actualiza para comprobar los cambios.');
      actualizar(true);
    } finally { bloquear(false); }
  }

  return <details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-semibold">Automatizaciones del taller</summary>
    {valores && <fieldset className="my-3 grid gap-2 text-sm" disabled={ocupado || recargar}>
      {opciones.map(([campo,etiqueta]) => <label className="flex min-h-9 items-center gap-3" key={campo}>
        <input className="size-4" type="checkbox" checked={valores[campo]}
          disabled={campo === 'responsable' && !valores.plan}
          onChange={e => { elegir({...valores,[campo]:e.target.checked}); informar(''); }} />
        {etiqueta}
      </label>)}
      <p>Siempre se avisa de bloqueos y vencimientos. El inicio del trabajo, la entrega y los pagos requieren confirmación.</p>
      <button type="button" onClick={enviar} className="w-fit rounded-lg bg-acento px-4 py-2 text-white disabled:opacity-60"
        disabled={!opciones.some(([campo]) => valores[campo] !== base?.[campo])}>{ocupado ? 'Guardando…' : 'Guardar opciones'}</button>
    </fieldset>}
    <p className="text-sm" role="status">{mensaje || (!valores && 'No se pudieron consultar las opciones del taller.')}</p>
    {recargar && <button className="underline" onClick={() => window.location.reload()}>Actualizar opciones</button>}
  </details>;
}
