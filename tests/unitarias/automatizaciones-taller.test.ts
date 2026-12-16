import { beforeEach, expect, it, vi } from 'vitest';

const {sesion, permite, tabla, respuesta} = vi.hoisted(() => ({
  sesion:vi.fn(), permite:vi.fn(), tabla:vi.fn(), respuesta:vi.fn(),
}));
vi.mock('@/nucleo/supabase/admin', () => ({ crearClienteSupabaseAdmin: () => ({ from:tabla }) }));
vi.mock('@/modulos/autenticacion/servicios/obtener-usuario-servidor', () => ({ obtenerUsuarioServidor:sesion }));
vi.mock('@/nucleo/autenticacion/verificar-permiso', () => ({ can:permite }));
import { guardarPreferencias } from '@/modulos/configuracion/acciones/preferencias-taller';
import { preferenciasTaller } from '@/modulos/configuracion/servicios/preferencias-taller';

const datos = { plan:true, responsable:false, siguiente:true, anticipar:false, version:2 };
const consulta = { update:vi.fn().mockReturnThis(), select:vi.fn().mockReturnThis(),
  eq:vi.fn().mockReturnThis(), maybeSingle:respuesta };
beforeEach(() => {
  vi.clearAllMocks();
  tabla.mockReturnValue(consulta);
  sesion.mockResolvedValue({id:'uno',rol:'admin',activo:true});
  permite.mockResolvedValue(true);
  respuesta.mockResolvedValue({data:datos, error:null});
});
it('mantiene opciones independientes y compara la versión antes de guardar', async () => {
  const result = await guardarPreferencias(datos);
  expect(result.exito).toBe(true);
  expect(consulta.eq).toHaveBeenCalledWith('version',2);
  expect(consulta.update).toHaveBeenCalledWith(expect.objectContaining({...datos,version:3,modificado_por:'uno'}));
});
it('no reemplaza la elección de otro administrador',async () => {
  respuesta.mockResolvedValue({data:null, error:null});
  expect(await guardarPreferencias(datos)).toMatchObject({exito:false,recargar:true});
});
it('impide cambios de operador, de usuarios sin autorización y de campos adicionales', async () => {
  sesion.mockResolvedValueOnce({rol:'operador',activo:true});
  expect((await guardarPreferencias(datos)).exito).toBe(false);
  permite.mockResolvedValueOnce(false);
  expect((await guardarPreferencias(datos)).exito).toBe(false);
  expect((await guardarPreferencias({...datos,cobrar:true})).exito).toBe(false);
  expect(tabla).not.toHaveBeenCalled();
});
it('mantiene los avisos obligatorios si no hay preferencias disponibles', async () => {
  respuesta.mockRejectedValueOnce(new Error('red'));
  expect(await preferenciasTaller()).toBeNull();
  expect(await preferenciasTaller()).toEqual(datos);
});
