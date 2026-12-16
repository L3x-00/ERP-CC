'use client';

import { useRef, useState } from 'react';
import type { SugerenciaBolsa } from '../servicios/bolsa-planeacion-servicio';
import { confirmarGrupo, responsableSugerido } from '../utilidades/confirmar-grupo';
import { asignarResponsablePlaneacionAccion } from '../acciones/asignar-responsable-planeacion';

export function PlanOrden({ manuales, programar, sugerirResponsable, filas, orden, operadores, actuales, ocupado, bloquear, guardar, ajustar, refrescar }: {
  manuales:readonly {ordenId:string; partidaId:string; etiqueta:string}[];
  programar:(partidaId:string)=>void;
  sugerirResponsable?:boolean;
  filas: SugerenciaBolsa[];
  orden?: string;
  operadores: readonly { id:string; nombre:string; areas?:string[] }[];
  actuales: readonly { partidaId:string; operadorAsignadoId:string|null }[];
  ocupado: boolean;
  bloquear: (valor:boolean) => void;
  guardar: (fila:SugerenciaBolsa) => Promise<{exito:boolean; error?:string}>;
  ajustar: (fila:SugerenciaBolsa) => void;
  refrescar: () => void;
}) {
  const [elegida, elegir] = useState<string>();
  const [personas, cambiar] = useState<Record<string,string>>({});
  const [aviso, informar] = useState('');
  const [revisar, pedirRevision] = useState(false);
  const enviando = useRef(false);
  const ordenes = new Map(filas.map(f => [f.ordenId, f.folio]));
  const id = elegida ?? orden ?? filas[0]?.ordenId;
  const pendientes = manuales.filter(p => p.ordenId === id);
  const piezas = filas.filter(f => f.ordenId === id).map(fila => {
    const registro = actuales.find(a => a.partidaId === fila.partidaId);
    const actual = registro?.operadorAsignadoId;
    const aptos = operadores.filter(o => fila.areaCodigo && o.areas?.includes(fila.areaCodigo));
    const sugerido = sugerirResponsable ? responsableSugerido(aptos.map(o => o.id), actual ?? null) : null;
    const responsable = personas[fila.partidaId] ?? sugerido ?? '';
    return {fila, aptos, actual, responsable: actual === null && aptos.some(o => o.id === responsable) ? responsable : ''};
  });

  async function confirmar() {
    if (enviando.current || ocupado || revisar) return;
    enviando.current = true;
    bloquear(true);
    informar('');
    let pendiente = '';
    try {
      const resultado = await confirmarGrupo(piezas, async ({fila, responsable}) => {
        const horario = await guardar(fila);
        if (!horario.exito || !responsable) return horario;
        pendiente = fila.codigoPieza;
        const asignacion = await asignarResponsablePlaneacionAccion({
          partidaId:fila.partidaId, operadorId:responsable, soloSiLibre:true,
        });
        if (!asignacion.exito) return {exito:false, error:asignacion.error};
        pendiente = '';
        return horario;
      });
      const cantidad = resultado.guardadas + Number(!!pendiente);
      informar('Horarios guardados ' + cantidad + ' de ' + piezas.length + '. ' +
        (pendiente ? 'Revisa el responsable de ' + pendiente + '. ' : '') + (resultado.error ?? ''));
      pedirRevision(true);
      refrescar();
    } finally {
      bloquear(false);
      enviando.current = false;
    }
  }

  if (!id && !aviso) return null;
  return <section id="plan-orden" className="space-y-2 rounded-xl border p-4 text-sm">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="font-semibold">{piezas.length ? 'Plan sugerido' : 'Horarios de la orden'}</h2>
      <select className="rounded border p-2" aria-label="Orden para programar" value={id ?? ''}
        disabled={ocupado} onChange={e => { elegir(e.target.value); informar(''); }}>
        {id && !ordenes.has(id) && <option value={id}>Orden seleccionada</option>}
        {[...ordenes].map(([clave,folio]) => <option key={clave} value={clave}>{folio}</option>)}
      </select>
    </div>
    {aviso && <p role="status">{aviso}</p>}
    {revisar || !piezas.length ? <>
      {!aviso && <p>{pendientes.length ? 'Esta orden no tiene una propuesta de horario en la lista actual. Elige una pieza para revisar sus horarios.'
        : 'No hay piezas para programar en esta vista. Revisa el estado de la orden.'}</p>}
      {!aviso && pendientes.map(p => <button type="button" className="block min-h-10 text-left underline"
        key={p.partidaId} onClick={() => programar(p.partidaId)}>Revisar {p.etiqueta}</button>)}
      <button className="underline" onClick={() => window.location.reload()}>Actualizar calendario</button>
    </> : <>
      {piezas.map(({fila,aptos,actual,responsable}) =>
        <div className="flex flex-wrap items-center gap-3 border-t py-2" key={fila.partidaId}>
          <b>{fila.codigoPieza} · {fila.operacionNombre ?? fila.procesos[0]}</b>
          <span>{fila.recursoCodigo} · {fila.fecha.split('-').reverse().join('/')} · {fila.turno} · {fila.horas} h</span>
          {actual ? <span>{operadores.find(o => o.id === actual)?.nombre ?? 'Ya asignado'}</span> :
            actual === null && aptos.length > 0 && <select aria-label={'Responsable de ' + fila.codigoPieza}
              className="rounded border p-2" disabled={ocupado} value={responsable}
              onChange={e => cambiar({...personas,[fila.partidaId]:e.target.value})}>
              <option value="">Dejar disponible</option>
              {aptos.map(o => <option value={o.id} key={o.id}>{o.nombre}</option>)}
            </select>}
          <button className="ml-auto underline" disabled={ocupado} onClick={() => ajustar(fila)}>Ajustar horario</button>
        </div>)}
      <button className="rounded-lg bg-acento px-4 py-2 font-medium text-white" disabled={ocupado}
        onClick={confirmar}>{ocupado ? 'Guardando…' : 'Confirmar horarios (' + piezas.length + ')'}</button>
    </>}
  </section>;
}
