'use server';

import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { campos, esquemaTaller, type PreferenciasTaller } from '../servicios/preferencias-taller';

export async function guardarPreferencias(entrada:unknown): Promise<
  {exito:true; datos:PreferenciasTaller} | {exito:false; error:string; recargar?:boolean}
> {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario?.activo || usuario.rol !== 'admin' || !await can(usuario,'configuracion')) {
    return {exito:false,error:'Solo un administrador con acceso a Configuración puede cambiar estas opciones.', recargar:true};
  }
  const valores = esquemaTaller.safeParse(entrada);
  if (!valores.success) return {exito:false,error:'Actualiza la página para ver las opciones disponibles.',recargar:true};
  try {
    const {version} = valores.data;
    const {data,error} = await crearClienteSupabaseAdmin().from('preferencias_taller')
      .update({...valores.data,version:version+1,modificado_por:usuario.id,modificado_en:new Date().toISOString()})
      .eq('id',true).eq('version',version).select(campos).maybeSingle();
    if (error) return {exito:false,error:'No se confirmó el cambio. Actualiza para comprobar las opciones guardadas.',recargar:true};
    if (!data) return {exito:false,error:'Las opciones cambiaron mientras las revisabas. Actualiza para ver la última elección.',recargar:true};
    return {exito:true,datos:data};
  } catch {
    return {exito:false,error:'Se perdió la conexión. Vuelve a conectarte y comprueba qué opciones quedaron guardadas.',recargar:true};
  }
}
