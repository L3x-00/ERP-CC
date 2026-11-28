-- C9.0 permitió que una programación heredada (sin meta_proceso_id) conviviera
-- con la programación por operación de la misma partida. En O-1126_15 quedaron
-- dos filas huérfanas: sin sesión, sin reclamo y con la operación ya cubierta.
-- Se dan de baja lógicamente (cancelada, reversible) y se deja evidencia en logs.

WITH canceladas AS (
  UPDATE public.programacion_areas AS programacion
  SET estado_planeacion = 'cancelada',
      actualizado_en = now()
  WHERE programacion.id IN (
    '6ef6b39b-8d26-475c-b279-18db6f88a96a',
    'a336e675-88dd-4638-913d-29309e4158ee'
  )
    AND programacion.meta_proceso_id IS NULL
    AND programacion.estado_planeacion = 'programada'
    AND NOT EXISTS (
      SELECT 1 FROM public.sesiones_trabajo sesion
      WHERE sesion.programacion_id = programacion.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.reclamos_proceso_operador reclamo
      WHERE reclamo.programacion_id = programacion.id
    )
    AND EXISTS (
      SELECT 1 FROM public.programacion_areas operacion
      WHERE operacion.partida_id = programacion.partida_id
        AND operacion.meta_proceso_id IS NOT NULL
    )
  RETURNING programacion.id, programacion.partida_id
)
INSERT INTO public.logs (
  nombre_usuario, rol, accion, modulo, recurso_id, detalles
)
SELECT
  'sistema',
  'admin',
  'programacion_heredada_cancelada',
  'planeacion',
  canceladas.id::text,
  jsonb_build_object(
    'partidaId', canceladas.partida_id,
    'motivo', 'fila heredada sin sesion ni reclamo, con programacion por operacion vigente'
  )
FROM canceladas;
