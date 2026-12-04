'use server';

import type { RespuestaAccion } from '@/compartido/tipos/indice';
import { obtenerOperadorParaMutacion } from '@/nucleo/autenticacion/obtener-operador-sesion';
import { registrarLog, nuevoCorrelationId } from '@/nucleo/auditoria/registrar-log';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import {
  ErrorProduccion,
  cerrarSesionTrabajoServicio,
  declararHoraFinAhoraServicio,
  fechaHoraLocalTallerAIso,
  limpiarHoraFinSesionServicio,
  mensajeErrorSesion,
  registrarHoraFinSesionServicio,
  registrarJustificacionCierreSesionServicio,
  registrarMotivoExcesoSesionServicio,
  solicitarAprobacionExcesoEstimadoServicio,
  type CierreSesionRegistrado,
} from '@/modulos/produccion/servicios/indice';
import { esquemaCerrarSesion } from '@/modulos/produccion/validaciones/indice';

const MENSAJE_SESION_INVALIDA =
  'Tu sesión de operador venció o no corresponde a esta sesión de trabajo. Vuelve a entrar con tu PIN y abre de nuevo la ficha del proceso.';

/** La cookie HMAC identifica al operador; el cierre se confirma solo con su sesión. */
export async function cerrarSesionOperadorAccion(
  entrada: unknown,
): Promise<RespuestaAccion<CierreSesionRegistrado>> {
  const correlationId = nuevoCorrelationId();
  const analisis = esquemaCerrarSesion.safeParse(entrada);
  if (!analisis.success) {
    return {
      exito: false,
      error: analisis.error.issues[0]?.message ?? 'Datos inválidos',
      codigo: 'datos_invalidos',
    };
  }

  const operador = await obtenerOperadorParaMutacion(
    'cerrar_sesion_trabajo',
    analisis.data.sesionId,
  );
  if (!operador) {
    return {
      exito: false,
      error: MENSAJE_SESION_INVALIDA,
      codigo: 'sesion_operador_invalida',
    };
  }

  const admin = crearClienteSupabaseAdmin();
  try {
    // C31/A12: el motivo de la demora se guarda antes del cierre. La RPC de
    // cierre no cambia de firma y sigue su flujo normal.
    if (analisis.data.motivoExceso && analisis.data.detalleExceso) {
      // La hora real debe quedar declarada antes de medir el exceso: la RPC de
      // justificación usa `fecha_fin_declarada`, igual que el cierre. Sin hora
      // capturada, el servidor sella su propio now() en este instante.
      if (analisis.data.estadoDestino === 'finalizada'
        && (analisis.data.horaFin || analisis.data.usarHoraServidor)) {
        if (analisis.data.usarHoraServidor) {
          await declararHoraFinAhoraServicio(admin, {
            sesionId: analisis.data.sesionId,
            operadorId: operador.id,
          });
        } else if (analisis.data.horaFin) {
          await registrarHoraFinSesionServicio(admin, {
            sesionId: analisis.data.sesionId,
            operadorId: operador.id,
            fechaFin: fechaHoraLocalTallerAIso(analisis.data.horaFin),
          });
        }
        // El operador cierra con su hora real aunque el día supere la jornada:
        // la autorización queda JUSTIFICADA y atada a esta sesión. Sin exceso
        // no se crea ninguna fila.
        await registrarJustificacionCierreSesionServicio(admin, {
          sesionId: analisis.data.sesionId,
          operadorId: operador.id,
          actorId: operador.id,
          motivo: analisis.data.detalleExceso,
        });
      }
      await registrarMotivoExcesoSesionServicio(admin, {
        sesionId: analisis.data.sesionId,
        operadorId: operador.id,
        motivoExceso: analisis.data.motivoExceso,
        detalleExceso: analisis.data.detalleExceso,
      });
    }
    const sesion = await cerrarSesionTrabajoServicio(admin, {
      ...analisis.data,
      operadorId: operador.id,
    });
    await registrarLog(operador, 'cerrar_sesion_trabajo', 'produccion', sesion.id, {
      estadoDestino: analisis.data.estadoDestino,
      piezasProducidas: analisis.data.piezasProducidas,
      horasNetas: sesion.horasNetas,
      estadoPlaneacion: sesion.estadoPlaneacion,
      ...(analisis.data.consumo
        ? {
          materialId: analisis.data.consumo.materialId,
          cantidadUsada: analisis.data.consumo.cantidadUsada,
          cantidadScrap: analisis.data.consumo.cantidadScrap,
        }
        : {}),
    }, correlationId);
    return { exito: true, datos: sesion };
  } catch (error) {
    const codigo = error instanceof ErrorProduccion ? error.codigo : 'desconocido';
    console.error('[PRODUCCION] Error al cerrar sesión:', error);
    // Cierre por estimado: si el tiempo declarado supera el doble del
    // estimado, se deja la solicitud lista para el supervisor. La sesión sigue
    // abierta y el operador reintenta cuando se apruebe: el servidor conserva
    // la hora declarada, así el reintento no mueve las horas autorizadas.
    let aprobacionSolicitada = false;
    if (codigo === 'aprobacion_supervisor_requerida') {
      try {
        await solicitarAprobacionExcesoEstimadoServicio(admin, {
          sesionId: analisis.data.sesionId,
          actorId: operador.id,
        });
        aprobacionSolicitada = true;
      } catch (errorSolicitud) {
        console.error('[PRODUCCION] No se pudo solicitar la aprobación del exceso:', errorSolicitud);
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
          operadorId: operador.id,
        });
      } catch (errorLimpieza) {
        console.error('[PRODUCCION] No se pudo limpiar la hora declarada:', errorLimpieza);
      }
    }
    await registrarLog(operador, 'cierre_sesion_trabajo_rechazado', 'produccion', analisis.data.sesionId, {
      codigo,
      estadoDestino: analisis.data.estadoDestino,
      ...(aprobacionSolicitada ? { aprobacionSolicitada: true } : {}),
    }, correlationId);
    return {
      exito: false,
      error: aprobacionSolicitada
        ? 'Solicitud enviada. Un supervisor debe aprobar el exceso de tiempo; la sesión sigue abierta. '
          + 'Vuelve a cerrar cuando esté aprobada.'
        : mensajeErrorSesion(error),
      codigo,
    };
  }
}
