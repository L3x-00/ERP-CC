'use server';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { nuevoCorrelationId, registrarLog } from '@/nucleo/auditoria/registrar-log';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import {
  mensajeErrorSesion,
  resolverExcesoEstimadoServicio,
  resolverSolicitudHorasExtraServicio,
  type AutorizacionHorasExtraRegistrada,
} from '@/modulos/produccion/servicios/indice';
import { esquemaResolverHorasExtra } from '@/modulos/produccion/validaciones/indice';

import { obtenerActorProduccionParaMutacion } from './utilidades-acciones';

/**
 * C12: Admin/Management resuelve una solicitud de horas extra pendiente. El
 * rechazo exige nota; se guarda en la auditoría (logs.detalles) sin tocar el
 * esquema de la solicitud ni el estado de negocio.
 */
export async function resolverSolicitudHorasExtraAccion(
  entrada: unknown,
): Promise<RespuestaAccion<AutorizacionHorasExtraRegistrada>> {
  const resultado = esquemaResolverHorasExtra.safeParse(entrada);
  if (!resultado.success) {
    return { exito: false, error: resultado.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  const actor = await obtenerActorProduccionParaMutacion(
    resultado.data.aprobar ? 'aprobar_horas_extra' : 'rechazar_horas_extra',
    resultado.data.id,
  );
  if (!actor) return { exito: false, error: 'No autorizado' };
  if (!(await can(actor, 'aprobar_ordenes'))) {
    return { exito: false, error: 'Sin permiso para resolver horas extra' };
  }

  const correlationId = nuevoCorrelationId();
  try {
    const admin = crearClienteSupabaseAdmin();
    const { data: fila } = await admin
      .from('autorizaciones_hora_extra')
      .select('tipo')
      .eq('id', resultado.data.id)
      .maybeSingle();
    const esExcesoEstimado = fila?.tipo === 'EXCESO_ESTIMADO';
    const solicitud = esExcesoEstimado
      ? await resolverExcesoEstimadoServicio(admin, {
          id: resultado.data.id,
          aprobar: resultado.data.aprobar,
          autorizadorId: actor.id,
        })
      : await resolverSolicitudHorasExtraServicio(admin, {
          id: resultado.data.id,
          aprobar: resultado.data.aprobar,
          autorizadorId: actor.id,
        });
    await registrarLog(
      actor,
      resultado.data.aprobar ? 'aprobar_horas_extra' : 'rechazar_horas_extra',
      'produccion',
      solicitud.id,
      {
        estado: solicitud.estado,
        horas: solicitud.horasAutorizadas,
        ...(esExcesoEstimado ? { tipo: 'EXCESO_ESTIMADO' } : {}),
        ...(resultado.data.nota ? { nota: resultado.data.nota } : {}),
      },
      correlationId,
    );
    return { exito: true, datos: solicitud };
  } catch (error) {
    console.error('[PRODUCCION] Error al resolver horas extra:', error);
    return { exito: false, error: mensajeErrorSesion(error) };
  }
}
