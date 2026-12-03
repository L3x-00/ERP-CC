'use server';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { registrarLog, nuevoCorrelationId } from '@/nucleo/auditoria/registrar-log';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import {
  ErrorProduccion,
  autorizarExcesoEstimadoServicio,
  cerrarSesionTrabajoServicio,
  declararHoraFinAhoraServicio,
  fechaHoraLocalTallerAIso,
  limpiarHoraFinSesionServicio,
  mensajeErrorSesion,
  registrarHoraFinSesionServicio,
  registrarJustificacionCierreSesionServicio,
  registrarMotivoExcesoSesionServicio,
  type CierreSesionRegistrado,
} from '@/modulos/produccion/servicios/indice';
import { esquemaCerrarSesionSupervisor } from '@/modulos/produccion/validaciones/indice';

/**
 * Cierre excepcional por administrador. La sesión pertenece al operador: el
 * servidor resuelve su id y nunca acepta un operador elegido por el navegador.
 * El PIN del operador no se solicita; el permiso de administración y PostgreSQL
 * conservan las reglas de cierre.
 */
export async function cerrarSesionSupervisorAccion(
  entrada: unknown,
): Promise<RespuestaAccion<CierreSesionRegistrado>> {
  const correlationId = nuevoCorrelationId();
  const analisis = esquemaCerrarSesionSupervisor.safeParse(entrada);
  if (!analisis.success) {
    return { exito: false, error: analisis.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  const usuario = await obtenerUsuarioServidor();
  if (!usuario) return { exito: false, error: 'No autorizado' };
  if (usuario.rol !== 'admin' || !(await can(usuario, 'gestionar_produccion'))) {
    return { exito: false, error: 'Solo un administrador puede cerrar la sesión de un operador' };
  }

  const admin = crearClienteSupabaseAdmin();
  const { data: sesion, error: errorSesion } = await admin
    .from('sesiones_trabajo')
    .select('id, operador_id, orden_id, estado_sesion')
    .eq('id', analisis.data.sesionId)
    .maybeSingle();
  if (errorSesion) return { exito: false, error: 'No se pudo cargar la sesión' };
  if (!sesion) return { exito: false, error: 'La sesión ya no existe' };
  if (sesion.estado_sesion !== 'activa' && sesion.estado_sesion !== 'pausada') {
    return { exito: false, error: 'La sesión ya fue cerrada' };
  }
  if (!sesion.operador_id) {
    return { exito: false, error: 'La sesión no tiene un operador asociado' };
  }

  try {
    // C31/A12: si el cierre administrativo trae motivo de demora, se guarda
    // con el operador dueño de la sesión antes de cerrar.
    if (analisis.data.motivoExceso && analisis.data.detalleExceso) {
      // La hora real primero: la autorización del exceso se mide con
      // `fecha_fin_declarada`, igual que el cierre. Sin hora capturada, el
      // servidor sella su propio now() en este instante.
      if (analisis.data.estadoDestino === 'finalizada'
        && (analisis.data.horaFin || analisis.data.usarHoraServidor)) {
        if (analisis.data.usarHoraServidor) {
          await declararHoraFinAhoraServicio(admin, {
            sesionId: analisis.data.sesionId,
            operadorId: sesion.operador_id,
          });
        } else if (analisis.data.horaFin) {
          await registrarHoraFinSesionServicio(admin, {
            sesionId: analisis.data.sesionId,
            operadorId: sesion.operador_id,
            fechaFin: fechaHoraLocalTallerAIso(analisis.data.horaFin),
          });
        }
        // El administrador autoriza el exceso del día con VIGENTE; queda
        // registrado que él lo autorizó aunque la sesión sea del operador.
        await registrarJustificacionCierreSesionServicio(admin, {
          sesionId: analisis.data.sesionId,
          operadorId: sesion.operador_id,
          actorId: usuario.id,
          motivo: analisis.data.detalleExceso,
        });
      }
      await registrarMotivoExcesoSesionServicio(admin, {
        sesionId: analisis.data.sesionId,
        operadorId: sesion.operador_id,
        motivoExceso: analisis.data.motivoExceso,
        detalleExceso: analisis.data.detalleExceso,
      });
    }
    const cierre = await cerrarSesionTrabajoServicio(admin, {
      ...analisis.data,
      operadorId: sesion.operador_id,
      actorId: usuario.id,
    });
    await registrarLog(usuario, 'cerrar_sesion_trabajo_supervisor', 'produccion', cierre.id, {
      sesionId: analisis.data.sesionId,
      operadorId: sesion.operador_id,
      estadoDestino: analisis.data.estadoDestino,
      piezasProducidas: analisis.data.piezasProducidas,
      horasNetas: cierre.horasNetas,
      estadoPlaneacion: cierre.estadoPlaneacion,
    }, correlationId);
    return { exito: true, datos: cierre };
  } catch (error) {
    const codigo = error instanceof ErrorProduccion ? error.codigo : 'desconocido';
    console.error('[PRODUCCION] Error al cerrar sesión como administrador:', error);
    // Cierre por estimado: el supervisor autoriza en el momento y el cierre se
    // reintenta dentro de la misma solicitud. Queda registrado quién autorizó.
    if (codigo === 'aprobacion_supervisor_requerida') {
      try {
        await autorizarExcesoEstimadoServicio(admin, {
          sesionId: analisis.data.sesionId,
          actorId: usuario.id,
        });
        const cierre = await cerrarSesionTrabajoServicio(admin, {
          ...analisis.data,
          operadorId: sesion.operador_id,
          actorId: usuario.id,
        });
        await registrarLog(
          usuario,
          'cerrar_sesion_trabajo_supervisor',
          'produccion',
          cierre.id,
          {
            sesionId: analisis.data.sesionId,
            operadorId: sesion.operador_id,
            estadoDestino: analisis.data.estadoDestino,
            piezasProducidas: analisis.data.piezasProducidas,
            horasNetas: cierre.horasNetas,
            estadoPlaneacion: cierre.estadoPlaneacion,
            aprobacionExcesoEstimado: true,
          },
          correlationId,
        );
        return { exito: true, datos: cierre };
      } catch (errorAutorizacion) {
        console.error('[PRODUCCION] No se pudo autorizar el exceso de estimado:', errorAutorizacion);
      }
    }
    // C20: no dejar una hora declarada huérfana si el cierre no se completó.
    // Excepción: si se pidió aprobación, la hora sellada se conserva para que
    // el reintento tras la aprobación use exactamente las horas autorizadas.
    if (codigo !== 'aprobacion_supervisor_requerida'
      && (analisis.data.horaFin || analisis.data.usarHoraServidor)) {
      try {
        await limpiarHoraFinSesionServicio(admin, {
          sesionId: analisis.data.sesionId,
          operadorId: sesion.operador_id,
        });
      } catch (errorLimpieza) {
        console.error('[PRODUCCION] No se pudo limpiar la hora declarada:', errorLimpieza);
      }
    }
    await registrarLog(usuario, 'cierre_sesion_supervisor_rechazado', 'produccion', analisis.data.sesionId, {
      codigo,
      operadorId: sesion.operador_id,
    }, correlationId);
    return { exito: false, error: mensajeErrorSesion(error), codigo };
  }
}
