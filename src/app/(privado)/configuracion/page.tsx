import { preferenciasTaller } from '@/modulos/configuracion/servicios/preferencias-taller';
import { redirect } from 'next/navigation';
import { obtenerConfiguracionAccion } from '@/modulos/configuracion/acciones/indice';
import { OperacionConfiguracion } from '@/modulos/configuracion/componentes/indice';
import { leerVistaConfiguracion } from '@/modulos/configuracion/componentes/pestanas-configuracion';

export const dynamic = 'force-dynamic';

type ParametrosPagina = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/** Página RSC protegida; la autorización se resuelve en la misma acción que usa el cliente. */
export default async function PaginaConfiguracion({ searchParams }: ParametrosPagina) {
  const parametros = searchParams ? await searchParams : {};
  const respuesta = await obtenerConfiguracionAccion({ soloCuentasActivas: false });
  if (!respuesta.exito) {
    if (respuesta.error === 'No autorizado') redirect('/iniciar-sesion');
    if (respuesta.error.includes('Sin permiso')) redirect('/dashboard');
    return <p role="alert">No se pudo cargar la configuración. Vuelve a intentarlo.</p>;
  }
  if (!respuesta.datos) return <p role="alert">No se pudo cargar la configuración. Vuelve a intentarlo.</p>;
  const pestana = Array.isArray(parametros.pestana) ? parametros.pestana[0] : parametros.pestana;
  if (pestana === 'cuentas') redirect('/cobros?seccion=cuentas');
  return (
    <OperacionConfiguracion
      datosIniciales={respuesta.datos}
      preferencias={respuesta.datos.esAdmin ? await preferenciasTaller() : undefined}
      vistaInicial={leerVistaConfiguracion(parametros.pestana)}
    />
  );
}
