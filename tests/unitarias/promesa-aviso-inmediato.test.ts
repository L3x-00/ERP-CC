import { beforeEach, expect, it, vi } from 'vitest';
import { crearPromesaPagoAccion } from '@/modulos/cobranza/acciones/crear-promesa';

const { rpc, permiso } = vi.hoisted(() => ({rpc:vi.fn(), permiso:vi.fn()}));
vi.mock('@/nucleo/supabase/admin', () => ({crearClienteSupabaseAdmin:()=>({rpc})}));
vi.mock('@/nucleo/autenticacion/verificar-permiso', () => ({can:permiso}));
vi.mock('@/modulos/autenticacion/servicios/obtener-usuario-servidor', () => ({
  obtenerUsuarioServidor:async()=>({id:'autor'}),
}));
vi.mock('@/nucleo/auditoria/registrar-log', () => ({nuevoCorrelationId:()=> 'prueba', registrarLog:vi.fn()}));
vi.mock('@/modulos/cobranza/servicios/cobranza-servicio', () => ({mensajeErrorCobranza:()=> 'Revisa la cuenta'}));

const datos = {cuentaId:'10000000-0000-4000-8000-000000000001',fechaPrometida:'2026-12-17',monto:40};
const guardada = {data:[{id:'promesa',estado:'VIGENTE',monto:40,fecha_prometida:datos.fechaPrometida}],error:null};
beforeEach(()=>{
  permiso.mockReset().mockResolvedValue(true);
  rpc.mockReset();
});
it('al guardar solicita el aviso sin esperar otra visita',async()=>{
  rpc.mockResolvedValueOnce(guardada).mockResolvedValueOnce({error:null});
  expect((await crearPromesaPagoAccion(datos)).exito).toBe(true);
  expect(rpc).toHaveBeenNthCalledWith(2,'procesar_recordatorios_promesas',{p_actor_id:'autor'});
});
it('una promesa rechazada o sin permiso no genera avisos',async()=>{
  permiso.mockResolvedValueOnce(false);
  expect((await crearPromesaPagoAccion(datos)).exito).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({data:null,error:{message:'cuenta_invalida'}});
  expect((await crearPromesaPagoAccion(datos)).exito).toBe(false);
  expect(rpc).toHaveBeenCalledTimes(1);
});
it('una interrupción del aviso deja la promesa guardada para la siguiente revisión',async()=>{
  rpc.mockResolvedValueOnce(guardada).mockRejectedValueOnce(new Error('desconectado'));
  expect(await crearPromesaPagoAccion(datos)).toMatchObject({exito:true,datos:{promesaId:'promesa'}});
  expect(rpc).toHaveBeenCalledTimes(2);
});
