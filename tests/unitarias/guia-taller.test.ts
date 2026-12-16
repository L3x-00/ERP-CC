import { expect, it } from 'vitest';
import { continuaciones } from '@/modulos/produccion/utilidades/continuaciones';
import { responsableSugerido, confirmarGrupo } from '@/modulos/planeacion/utilidades/confirmar-grupo';
import type { ProcesoEspacioOperador as P } from '@/modulos/produccion/tipos/espacio-operador';
const paso = (partidaId:string, secuencia:number, cambios:Partial<P>={}) => ({
  partidaId, secuencia, sesiones: secuencia===1 ? [{operadorId:'A'}] : [], procesoCompleto:secuencia===1,
  puedeIniciar:secuencia>1, piezasDisponibles:5, pendientePiezas:8, ...cambios,
} as P);
it('después de un corte de dos piezas recomienda cada siguiente operación y no salta a la tercera', () => {
  const pasos = [paso('X',1),paso('X',3),paso('X',2),paso('Y',1),paso('Y',2)];
  expect(continuaciones(pasos,'A').map(p=>p.secuencia)).toEqual([2,2]);
  expect(continuaciones(pasos,'B')).toEqual([]);
});
it('excluye estaciones ocupadas, ajenas, en espera o sin piezas', () => {
  for (const dato of [{equipoOcupadoPor:'otro'}, {piezasDisponibles:0}, {responsableId:'B'}, {puedeIniciar:false}]) {
    expect(continuaciones([paso('X',1),paso('X',2,dato),paso('X',3)],'A')).toEqual([]);
  }
});
it('no sustituye al responsable ni decide entre dos operadores', () => {
  expect(responsableSugerido(['A','B'],'B')).toBe('B');
  expect(responsableSugerido(['A','B'],null)).toBeNull();
  expect(responsableSugerido(['A'],null)).toBe('A');
  expect(responsableSugerido(['A'],'B')).toBeNull();
});
it('si la capacidad cambia detiene la confirmación sin repetir la primera', async () => {
  const llamadas: number[] = [];
  const resultado = await confirmarGrupo([1,2,3],async n=>{
    llamadas.push(n);
    return n===2 ? {exito:false,error:'Ya se ocupó la máquina'} : {exito:true};
  });
  expect(llamadas).toEqual([1,2]);
  expect(resultado).toEqual({guardadas:1,error:'Ya se ocupó la máquina'});
});
