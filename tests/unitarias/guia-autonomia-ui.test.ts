// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlanOrden } from '@/modulos/planeacion/componentes/plan-orden';
import { GuiaSiguiente } from '@/modulos/produccion/componentes/guia-siguiente';
import { BandejaPiso } from '@/modulos/produccion/componentes/bandeja-piso';
import type { SugerenciaBolsa } from '@/modulos/planeacion/servicios/bolsa-planeacion-servicio';
import type { ProcesoEspacioOperador as Proceso } from '@/modulos/produccion/tipos/espacio-operador';
vi.mock('next/navigation', () => ({ useRouter:() => ({refresh:vi.fn()}) }));
vi.mock('@/modulos/produccion/acciones/leer-aviso-piso', () => ({leerAvisoPiso:async () => true}));
vi.mock('@/modulos/planeacion/acciones/asignar-responsable-planeacion', () => ({
  asignarResponsablePlaneacionAccion:async () => ({exito:false,error:'Ya se asignó esta pieza.'}),
}));
afterEach(cleanup);
const plan = () => ({
  orden:'o', operadores:[{id:'A',nombre:'Ana',areas:['D']}],
  manuales:[{ordenId:'o', partidaId:'p', etiqueta:'Pieza de prueba'}],
  programar:vi.fn(), actuales:[{partidaId:'p',operadorAsignadoId:null}],
  ocupado:false, bloquear:vi.fn(), guardar:vi.fn().mockResolvedValue({exito:true}),
  ajustar:vi.fn(), refrescar:vi.fn(),
});

it('permite revisar la pieza de una orden sin sugerencias', () => {
  const datos = plan();
  render(createElement(PlanOrden,{...datos,filas:[]}));
  fireEvent.click(screen.getByText('Revisar Pieza de prueba'));
  expect(datos.programar).toHaveBeenCalledWith('p');
  expect(datos.guardar).not.toHaveBeenCalled();
});

it('un relevo simultáneo conserva el horario y no vuelve a enviarlo',async () => {
  const datos = plan();
  const fila = {partidaId:'p',ordenId:'o',folio:'O1',codigoPieza:'Base',operacionNombre:'Doblado',
    areaCodigo:'D',fecha:'2026-12-16',turno:'matutino',horas:1} as SugerenciaBolsa;
  render(createElement(PlanOrden,{...datos,filas:[fila],sugerirResponsable:true}));
  fireEvent.click(screen.getByText(/Confirmar horarios/));
  await screen.findByText(/Horarios guardados 1 de 1.*Ya se asignó/);
  expect(datos.guardar).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Confirmar horarios/)).toBeNull();
});

it('después del corte muestra doblado y espera la confirmación del operador', () => {
  const iniciar = vi.fn();
  const componentes: Partial<Proceso>[] = [{id:'1',partidaId:'p',secuencia:1,procesoCompleto:true,sesiones:[{operadorId:'A'} as Proceso['sesiones'][number]]},
    {id:'2',partidaId:'p',secuencia:2,procesoNombre:'Doblado',procesoPrevioNombre:'Corte láser',
     pendientePiezas:6,piezasDisponibles:4,puedeIniciar:true}];
  const procesos = componentes as Proceso[];
  render(createElement(GuiaSiguiente,{procesos,operadorId:'A',recientes:[],iniciar,abrirLote:vi.fn(),ocupado:false,lotes:[]}));
  expect(screen.getByText(/Corte láser → Doblado.*4 piezas/)).toBeTruthy();
  expect(iniciar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Revisar e iniciar'));
  expect(iniciar).toHaveBeenCalledWith(procesos[1]);
});

it('un aviso antiguo vuelve a las tareas vigentes sin abrir una pieza ajena',async () => {
  const abrir = vi.fn();
  render(createElement(BandejaPiso,{procesos:[],operadorId:'A',lotes:[],abrir,avisos:[
    {id:'1',titulo:'Relevo',mensaje:'Cambió el responsable',leida:false,enlace:'/ordenes?ordenId=o&piso=p'},
  ]}));
  fireEvent.click(screen.getByText(/Mi bandeja/));
  fireEvent.click(screen.getByText('Relevo'));
  await waitFor(() => expect(screen.getByText('No tienes trabajos asignados.')).toBeTruthy());
  expect(abrir).not.toHaveBeenCalled();
});
