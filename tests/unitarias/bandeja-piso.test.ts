import { it, expect } from 'vitest';
import { tareasPiso } from '@/modulos/produccion/utilidades/tareas-piso';
import type { ProcesoEspacioOperador as Proceso } from '@/modulos/produccion/tipos/espacio-operador';
import type { LoteTablero } from '@/modulos/produccion/tipos/corridas';
const pieza = { id:'a', reclamo:{ operadorId:'uno', estado:'activo' }, pendientePiezas:10, sesiones:[] } as unknown as Proceso;
it('explica la aprobación sin mostrar códigos de pausa', () => {
  const pausa = {operadorId:'uno',estadoSesion:'pausada',motivoPausa:'PAUSA_ADMIN'};
  const [t] = tareasPiso([{...pieza,ultimaSesion:pausa} as Proceso], [], 'uno');
  expect(t.motivo).toMatch(/autorización/);
  expect(t.motivo).not.toContain('PAUSA_ADMIN');
});
it('una reserva solo aparece a su titular', () => {
  expect(tareasPiso([pieza], [], 'dos')).toHaveLength(0);
  expect(tareasPiso([pieza], [], 'uno')).toHaveLength(1);
  expect(tareasPiso([{...pieza, procesoCompleto:true}], [], 'uno')).toHaveLength(0);
});
it('agrupa dos partidas y no permite gestionar el lote de otro operador', () => {
  const grupo = [pieza, {...pieza,id:'b'}].map(p=>({...p,loteId:'L'}));
  const lote = {id:'L',estado:'PAUSADA',sesion:{operadorId:'uno',pendienteActualizacionAvance:true}} as LoteTablero;
  expect(tareasPiso(grupo,[lote],'uno').map(t=>t.accion)).toEqual(['Actualizar avance']);
  expect(tareasPiso(grupo,[{...lote,sesion:{...lote.sesion!,operadorId:'otro'}}],'uno')).toHaveLength(0);
});
it('una pausa anterior no devuelve el trabajo al operador previo', () => {
  const previa = {...pieza,ultimaSesion:{operadorId:'dos', estadoSesion:'pausada'}} as Proceso;
  expect(tareasPiso([previa], [], 'dos')).toHaveLength(0);
});
