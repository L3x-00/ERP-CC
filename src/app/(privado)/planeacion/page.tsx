import { notFound } from 'next/navigation';
import {
  OperacionPlaneacion,
  type SolicitudProgramacionOperador,
} from '@/modulos/planeacion/componentes/operacion-planeacion';
import type { PartidaProgramablePlaneacion } from '@/modulos/planeacion/componentes/panel-asignacion-planeacion';
import { obtenerUsuarioServidor } from '@/modulos/autenticacion/servicios/obtener-usuario-servidor';
import { obtenerDesglosePartidasServicio } from '@/modulos/planeacion/servicios/desglose-servicio';
import {
  ESTADOS_ACTIVOS_PROGRAMACION,
  obtenerBolsaPlaneacionServicio,
} from '@/modulos/planeacion/servicios/bolsa-planeacion-servicio';
import {
  obtenerDatosCalendarioPlaneacionServicio,
  obtenerDisponibilidadOperacionesServicio,
  obtenerOperadoresPlaneacionServicio,
} from '@/modulos/planeacion/servicios/planeacion-servicio';
import type { OperacionProgramablePartida } from '@/modulos/planeacion/tipos/indice';
import { can } from '@/nucleo/autenticacion/verificar-permiso';
import { crearClienteSupabaseAdmin } from '@/nucleo/supabase/admin';
import { crearClienteSupabaseServidor } from '@/nucleo/supabase/servidor';
import { dividirEnLotes } from '@/modulos/ordenes/utilidades/lotes';
import { obtenerCompatibilidadRecursosServicio } from '@/modulos/planeacion/servicios/compatibilidad-servicio';
import { pausarSesionesJornadaExcedidaServicio } from '@/modulos/produccion/servicios/corridas-servicio';
import { prepararPartidasProgramables } from '@/modulos/planeacion/utilidades/partidas-programables';
import { hoyIso } from '@/modulos/planeacion/utilidades/fechas-planeacion';

function sumarDias(fechaIso: string, dias: number): string {
  const fecha = new Date(`${fechaIso}T00:00:00.000Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

/** Devuelve el lunes de la semana ISO sin depender de la zona horaria del servidor. */
function inicioSemana(fechaIso: string): string {
  const fecha = new Date(`${fechaIso}T00:00:00.000Z`);
  const diferencia = (fecha.getUTCDay() + 6) % 7;
  return sumarDias(fechaIso, -diferencia);
}

/**
 * C22: la campana del operador llega con `reclamoId`; el resto de los datos se
 * lee de la base para no confiar en la URL. Si la operación ya tiene una
 * programación vigente se avisa en la UI en lugar de ofrecer duplicarla.
 */
async function cargarSolicitudProgramacion(
  cliente: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>,
  reclamoId: string,
): Promise<SolicitudProgramacionOperador | null> {
  // La URL no es de confianza: un identificador con otro formato se ignora en
  // lugar de provocar un error de PostgREST en la carga de la página.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(reclamoId)) {
    return null;
  }
  const { data: reclamo, error } = await cliente
    .from('reclamos_proceso_operador')
    .select('id, partida_id, meta_proceso_id, operador_id, fecha, turno, horas_estimadas')
    .eq('id', reclamoId)
    .maybeSingle();
  if (error) {
    // Degradar sin bloquear Planeación: si la solicitud no se puede leer, el
    // panel abre en su estado normal en lugar de romper la página completa.
    console.error('[PLANEACION] No se pudo cargar la solicitud de programación:', error);
    return null;
  }
  if (!reclamo) return null;

  const { data: operador } = await cliente
    .from('usuarios')
    .select('nombre_completo')
    .eq('id', reclamo.operador_id)
    .maybeSingle();

  let yaProgramada = false;
  if (reclamo.meta_proceso_id) {
    const { data } = await cliente
      .from('programacion_areas')
      .select('id')
      .eq('partida_id', reclamo.partida_id)
      .eq('meta_proceso_id', reclamo.meta_proceso_id)
      .in('estado_planeacion', ESTADOS_ACTIVOS_PROGRAMACION)
      .limit(1)
      .maybeSingle();
    yaProgramada = Boolean(data);
  } else {
    const { data } = await cliente
      .from('programacion_areas')
      .select('id')
      .eq('partida_id', reclamo.partida_id)
      .is('meta_proceso_id', null)
      .in('estado_planeacion', ESTADOS_ACTIVOS_PROGRAMACION)
      .limit(1)
      .maybeSingle();
    yaProgramada = Boolean(data);
  }

  return {
    reclamoId: reclamo.id,
    partidaId: reclamo.partida_id,
    metaProcesoId: reclamo.meta_proceso_id,
    operadorNombre: operador?.nombre_completo ?? 'Un operador',
    fecha: reclamo.fecha,
    turno: reclamo.turno,
    horas: Number(reclamo.horas_estimadas),
    yaProgramada,
  };
}

/** Centro operativo de capacidad: lectura RSC y mutaciones solo mediante Server Actions. */
export default async function PaginaPlaneacion({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const usuario = await obtenerUsuarioServidor();
  if (!usuario) notFound();

  const puedeVer = await can(usuario, 'ver_planeacion');
  if (!puedeVer && !(await can(usuario, 'gestionar_planeacion'))) notFound();

  const cliente = await crearClienteSupabaseServidor();
  const admin = crearClienteSupabaseAdmin();
  // C27: Planeación también detiene el reloj. Si un operador cumple la jornada
  // acumulada del día, la sesión debe pasar a «Pausada» aunque nadie tenga
  // abierto el piso de Producción. Es idempotente y no bloquea la lectura.
  try {
    await pausarSesionesJornadaExcedidaServicio(admin, { operadorId: null });
  } catch (error) {
    console.error('[PLANEACION] No se pudieron pausar las sesiones vencidas:', error);
  }
  const operadores = await obtenerOperadoresPlaneacionServicio(admin);
  const parametros = searchParams ? await searchParams : {};
  const reclamoId = typeof parametros.reclamoId === 'string' ? parametros.reclamoId : null;
  const solicitudProgramacion = reclamoId
    ? await cargarSolicitudProgramacion(cliente, reclamoId)
    : null;
  // Misma convención que el cliente (`hoyIso`): fecha local del operador, no UTC.
  const hoy = hoyIso();
  const { data: proximaProgramacion, error: errorProximaProgramacion } = await cliente
    .from('programacion_areas')
    .select('fecha_programada')
    .gte('fecha_programada', hoy)
    .order('fecha_programada', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (errorProximaProgramacion) {
    throw new Error('No se pudo determinar el rango inicial de Planeación');
  }

  // Una propuesta aceptada todavía no tiene programación: si su fecha compromiso
  // es anterior a la próxima programación, el calendario abre en esa semana para
  // que el compromiso sea visible sin navegar a ciegas.
  const { data: proximoCompromiso, error: errorProximoCompromiso } = await cliente
    .from('ordenes_produccion')
    .select('fecha_compromiso_comercial')
    .eq('estado_sii', 'CONFIRMADA')
    .gte('fecha_compromiso_comercial', hoy)
    .order('fecha_compromiso_comercial', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (errorProximoCompromiso) {
    throw new Error('No se pudo determinar el rango inicial de Planeación');
  }

  const fechasReferencia = [
    proximaProgramacion?.fecha_programada,
    proximoCompromiso?.fecha_compromiso_comercial,
  ].filter((fecha): fecha is string => Boolean(fecha));
  const fechaReferencia = fechasReferencia.sort()[0] ?? hoy;
  const fechaInicio = inicioSemana(fechaReferencia);
  const fechaFin = sumarDias(fechaInicio, 6);
  const [datosIniciales, bolsa] = await Promise.all([
    obtenerDatosCalendarioPlaneacionServicio(cliente, admin, {
      fechaInicio,
      fechaFin,
    }),
    obtenerBolsaPlaneacionServicio(cliente, admin, hoy),
  ]);

  // C9.2/P06: el selector trabaja con las órdenes vigentes (ni canceladas ni
  // completadas) y todas sus partidas; cada lectura `.in(ids)` viaja en lotes de
  // 100 para no rebasar la URL. La bolsa y el rango del calendario no cambian.
  const { data: ordenesVigentes, error: errorOrdenesVigentes } = await cliente
    .from('ordenes_produccion')
    .select('id, fecha_compromiso_comercial')
    .neq('estado', 'cancelada')
    .neq('estado', 'completada');
  if (errorOrdenesVigentes) {
    throw new Error('No se pudieron cargar las órdenes para Planeación');
  }

  const partidasVigentes = (
    await Promise.all(
      dividirEnLotes((ordenesVigentes ?? []).map((orden) => orden.id)).map((lote) =>
        cliente
          .from('partidas_orden_produccion')
          .select('id, orden_id, propuesta_item_id, catalogo_material_id, creado_en')
          .in('orden_id', lote)
          .order('creado_en', { ascending: false }),
      ),
    )
  ).flatMap((respuesta) => {
    if (respuesta.error) {
      throw new Error('No se pudieron cargar las partidas para Planeación');
    }
    return respuesta.data ?? [];
  });

  const programacionesVigentes = (
    await Promise.all(
      dividirEnLotes(partidasVigentes.map((partida) => partida.id)).map((lote) =>
        cliente
          .from('programacion_areas')
          .select('partida_id, secuencia')
          .in('partida_id', lote)
          .in('estado_planeacion', ESTADOS_ACTIVOS_PROGRAMACION),
      ),
    )
  ).flatMap((respuesta) => {
    if (respuesta.error) {
      throw new Error('No se pudieron cargar las programaciones vigentes');
    }
    return respuesta.data ?? [];
  });

  const secuenciasPorPartida = new Map<string, number[]>();
  // C16: una operación puede ocupar varios días; la secuencia se cuenta una vez.
  const secuenciasVistas = new Set<string>();
  for (const programacion of programacionesVigentes) {
    const clave = `${programacion.partida_id}:${programacion.secuencia}`;
    if (secuenciasVistas.has(clave)) continue;
    secuenciasVistas.add(clave);
    const secuencias = secuenciasPorPartida.get(programacion.partida_id) ?? [];
    secuencias.push(Number(programacion.secuencia));
    secuenciasPorPartida.set(programacion.partida_id, secuencias);
  }

  // El desglose cubre tanto las partidas vigentes como las ya programadas del
  // rango visible, para que el selector y las tarjetas tengan rótulo.
  const idsDesglose = [
    ...new Set([
      ...partidasVigentes.map((partida) => partida.id),
      ...datosIniciales.programaciones.map((programacion) => programacion.partidaId),
    ]),
  ];
  const desglosePartidas = (
    await Promise.all(
      dividirEnLotes(idsDesglose).map((lote) => obtenerDesglosePartidasServicio(cliente, lote)),
    )
  ).flat();
  const desglosePorId = new Map(
    desglosePartidas.map((desglose) => [desglose.partidaId, desglose]),
  );

  const { partidas: partidasPreparadas, total: totalPartidasProgramables } =
    prepararPartidasProgramables(
      partidasVigentes.map((partida) => {
        const desglose = desglosePorId.get(partida.id);
        const descripcion = desglose?.descripcion ? ` — ${desglose.descripcion}` : '';
        return {
          ordenId: partida.orden_id,
          partidaId: partida.id,
          creadoEn: partida.creado_en,
          secuenciasVigentes: secuenciasPorPartida.get(partida.id) ?? [],
          etiqueta: desglose
            ? `${desglose.folio} · ${desglose.codigoPieza}${descripcion}`
            : `OP · ${partida.id.slice(0, 8)}`,
        };
      }),
    );

  // C9.0/P-01 B: cada partida viaja con su ruteo y qué operaciones ya tienen
  // programación vigente, para preseleccionar la siguiente pendiente. Las
  // lecturas por ids también viajan en lotes de 100.
  const idsPartidasProgramables = partidasPreparadas.map((partida) => partida.partidaId);
  const metasPartidas = (
    await Promise.all(
      dividirEnLotes(idsDesglose).map((lote) =>
        cliente
          .from('metas_proceso_partida')
          .select('id, partida_id, secuencia, nombre, meta_piezas')
          .in('partida_id', lote)
          .order('secuencia', { ascending: true }),
      ),
    )
  ).flatMap((respuesta) => {
    if (respuesta.error) {
      throw new Error('No se pudieron cargar las operaciones de las partidas');
    }
    return respuesta.data ?? [];
  });
  const metasCubiertas = (
    await Promise.all(
      dividirEnLotes(idsPartidasProgramables).map((lote) =>
        cliente
          .from('programacion_areas')
          .select('meta_proceso_id')
          .in('partida_id', lote)
          .not('meta_proceso_id', 'is', null)
          .neq('estado_planeacion', 'cancelada'),
      ),
    )
  ).flatMap((respuesta) => {
    if (respuesta.error) {
      throw new Error('No se pudieron cargar las operaciones de las partidas');
    }
    return respuesta.data ?? [];
  });

  // El ruteo confirmado conserva la duración por operación y, solo cuando se
  // eligió explícitamente, el recurso. La fecha comercial es una sugerencia de
  // planeación: la RPC de programación sigue validando turno y capacidad.
  const idsItemsPropuesta = [
    ...new Set(
      partidasVigentes
        .map((partida) => partida.propuesta_item_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const ruteosPropuesta = (
    await Promise.all(
      dividirEnLotes(idsItemsPropuesta).map((lote) =>
        cliente
          .from('propuesta_item_ruteo')
          .select('item_id, secuencia, recurso_id, grupo_equipo_id, total_horas')
          .in('item_id', lote)
          .order('secuencia', { ascending: true }),
      ),
    )
  ).flatMap((respuesta) => {
    if (respuesta.error) {
      throw new Error('No se pudo cargar el ruteo de las partidas para Planeación');
    }
    return respuesta.data ?? [];
  });
  const ruteoPorItemYSecuencia = new Map(
    ruteosPropuesta.map((ruteo) => [`${ruteo.item_id}:${ruteo.secuencia}`, ruteo]),
  );
  const partidaVigentePorId = new Map(partidasVigentes.map((partida) => [partida.id, partida]));
  const fechaCompromisoPorOrden = new Map(
    (ordenesVigentes ?? []).map((orden) => [
      orden.id,
      orden.fecha_compromiso_comercial && orden.fecha_compromiso_comercial >= hoy
        ? orden.fecha_compromiso_comercial
        : null,
    ]),
  );

  const metasPorPartida = new Map<string, { id: string; secuencia: number; nombre: string; metaPiezas: number }[]>();
  for (const meta of metasPartidas) {
    const lista = metasPorPartida.get(meta.partida_id) ?? [];
    lista.push({
      id: meta.id,
      secuencia: Number(meta.secuencia),
      nombre: meta.nombre,
      metaPiezas: Number(meta.meta_piezas),
    });
    metasPorPartida.set(meta.partida_id, lista);
  }
  const idsMetasCubiertas = new Set(
    metasCubiertas
      .map((fila) => fila.meta_proceso_id)
      .filter((id): id is string => id !== null),
  );
  const disponibilidadOperaciones = await obtenerDisponibilidadOperacionesServicio(
    admin,
    metasPartidas.map((meta) => meta.id),
  );
  // Datos de elegibilidad para lotes: material/calibre, avance por meta y
  // ausencia de sesión, reclamo o lote en la operación inicial.
  const idsMateriales = [...new Set(
    partidasVigentes
      .map((partida) => partida.catalogo_material_id)
      .filter((id): id is string => id !== null),
  )];
  const [materiales, espesores, avances, reclamosActivos, programacionesPorMeta, itemsCorrida] =
    await Promise.all([
      idsMateriales.length > 0
        ? admin.from('catalogo_materiales').select('id, codigo').in('id', idsMateriales)
        : Promise.resolve({ data: [], error: null }),
      idsMateriales.length > 0
        ? admin.from('catalogo_espesores').select('material_id, espesor_mm').in('material_id', idsMateriales)
        : Promise.resolve({ data: [], error: null }),
      metasPartidas.length > 0
        ? admin.from('registros_avance_partida')
            .select('meta_proceso_id, cantidad_producida')
            .in('meta_proceso_id', metasPartidas.map((meta) => meta.id))
        : Promise.resolve({ data: [], error: null }),
      metasPartidas.length > 0
        ? admin.from('reclamos_proceso_operador')
            .select('meta_proceso_id')
            .in('meta_proceso_id', metasPartidas.map((meta) => meta.id))
            .eq('estado', 'activo')
        : Promise.resolve({ data: [], error: null }),
      metasPartidas.length > 0
        ? admin.from('programacion_areas')
            .select('id, meta_proceso_id')
            .in('meta_proceso_id', metasPartidas.map((meta) => meta.id))
        : Promise.resolve({ data: [], error: null }),
      idsPartidasProgramables.length > 0
        ? admin.from('corrida_items').select('partida_id, corrida_id').in('partida_id', idsPartidasProgramables)
        : Promise.resolve({ data: [], error: null }),
    ]);
  for (const respuesta of [materiales, espesores, avances, reclamosActivos, programacionesPorMeta, itemsCorrida]) {
    if (respuesta.error) throw new Error('No se pudieron cargar los datos de elegibilidad de lotes');
  }
  const materialPorId = new Map((materiales.data ?? []).map((fila) => [fila.id, fila]));
  const espesoresPorMaterial = new Map<string, number>();
  const materialesConVariosEspesores = new Set<string>();
  for (const fila of espesores.data ?? []) {
    if (espesoresPorMaterial.has(fila.material_id)) {
      materialesConVariosEspesores.add(fila.material_id);
    } else {
      espesoresPorMaterial.set(fila.material_id, Number(fila.espesor_mm));
    }
  }
  const hechoPorMeta = new Map<string, number>();
  for (const fila of avances.data ?? []) {
    if (!fila.meta_proceso_id) continue;
    hechoPorMeta.set(
      fila.meta_proceso_id,
      (hechoPorMeta.get(fila.meta_proceso_id) ?? 0) + Number(fila.cantidad_producida ?? 0),
    );
  }
  const metasReclamadas = new Set(
    (reclamosActivos.data ?? []).map((fila) => fila.meta_proceso_id).filter((id): id is string => id !== null),
  );
  const idsProgramacionesMeta = (programacionesPorMeta.data ?? []).map((fila) => fila.id);
  const metaPorProgramacion = new Map(
    (programacionesPorMeta.data ?? []).map((fila) => [fila.id, fila.meta_proceso_id]),
  );
  const sesionesActivas = idsProgramacionesMeta.length > 0
    ? await admin.from('sesiones_trabajo')
        .select('programacion_id')
        .in('programacion_id', idsProgramacionesMeta)
        .in('estado_sesion', ['activa', 'pausada'])
    : { data: [], error: null };
  if (sesionesActivas.error) throw new Error('No se pudieron cargar las sesiones de las operaciones');
  const metasConSesion = new Set(
    (sesionesActivas.data ?? [])
      .map((fila) => metaPorProgramacion.get(fila.programacion_id))
      .filter((id): id is string => id !== null),
  );
  const idsCorridas = (itemsCorrida.data ?? []).map((fila) => fila.corrida_id);
  const corridasActivas = idsCorridas.length > 0
    ? await admin.from('corridas').select('id').in('id', idsCorridas)
        .in('estado', ['PLANIFICADA', 'EN_PROCESO', 'PAUSADA'])
    : { data: [], error: null };
  if (corridasActivas.error) throw new Error('No se pudieron cargar las corridas activas');
  const corridasActivasIds = new Set((corridasActivas.data ?? []).map((fila) => fila.id));
  const partidasConOperaciones: PartidaProgramablePlaneacion[] = partidasPreparadas.map(
    (partida) => ({
      ordenId: partida.ordenId,
      partidaId: partida.partidaId,
      etiqueta: partida.etiqueta,
      secuenciaSugerida: partida.secuenciaSugerida,
      operaciones: (metasPorPartida.get(partida.partidaId) ?? []).map(
        (meta): OperacionProgramablePartida => {
          const partidaOrigen = partidaVigentePorId.get(partida.partidaId);
          const ruteo = partidaOrigen?.propuesta_item_id
            ? ruteoPorItemYSecuencia.get(`${partidaOrigen.propuesta_item_id}:${meta.secuencia}`)
            : undefined;
          const horas = ruteo?.total_horas ?? null;
          return {
            metaProcesoId: meta.id,
            secuencia: meta.secuencia,
            nombre: meta.nombre,
            programada: idsMetasCubiertas.has(meta.id),
            recursoIdSugerido: ruteo?.recurso_id ?? null,
            grupoEquipoId: ruteo?.grupo_equipo_id ?? null,
            fechaProgramadaSugerida: fechaCompromisoPorOrden.get(partida.ordenId) ?? null,
            horasEstimadasSugeridas:
              horas !== null && Number.isFinite(horas) && horas > 0 && horas <= 24 ? horas : null,
            piezasDisponibles: disponibilidadOperaciones.get(meta.id)?.disponibles ?? null,
            disponibilidadError: disponibilidadOperaciones.get(meta.id)?.error ?? true,
            materialId: partidaOrigen?.catalogo_material_id ?? null,
            materialCodigo: partidaOrigen?.catalogo_material_id
              ? materialPorId.get(partidaOrigen.catalogo_material_id)?.codigo ?? null
              : null,
            espesorMm: partidaOrigen?.catalogo_material_id
              && !materialesConVariosEspesores.has(partidaOrigen.catalogo_material_id)
              ? espesoresPorMaterial.get(partidaOrigen.catalogo_material_id) ?? null
              : null,
            pendientePiezas: Math.max(meta.metaPiezas - (hechoPorMeta.get(meta.id) ?? 0), 0),
            sesionActiva: metasConSesion.has(meta.id),
            reclamada: metasReclamadas.has(meta.id),
            loteId: (itemsCorrida.data ?? []).some((item) => (
              item.partida_id === partida.partidaId
              && item.corrida_id
              && corridasActivasIds.has(item.corrida_id)
            )) ? meta.id : null,
          };
        },
      ),
    }),
  );

  // C9.2/P10: grupos de equipo para la advertencia de compatibilidad del panel.
  // La lectura es tolerante: sin catálogos o sin permiso, el panel no advierte.
  const compatibilidad = await obtenerCompatibilidadRecursosServicio(cliente, {
    partidas: idsDesglose.map((partidaId) => {
      const desglose = desglosePorId.get(partidaId);
      const partidaOrigen = partidaVigentePorId.get(partidaId);
      return {
        partidaId,
        procesos: desglose?.procesos ?? [],
        maquinaAsignada: desglose?.maquinaAsignada ?? null,
        operaciones: (metasPorPartida.get(partidaId) ?? []).map((meta) => {
          const ruteo = partidaOrigen?.propuesta_item_id
            ? ruteoPorItemYSecuencia.get(`${partidaOrigen.propuesta_item_id}:${meta.secuencia}`)
            : undefined;
          return {
            metaProcesoId: meta.id,
            nombre: meta.nombre,
            secuencia: meta.secuencia,
            grupoEquipoId: ruteo?.grupo_equipo_id ?? null,
          };
        }),
      };
    }),
  });

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4" data-testid="pagina-planeacion">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">Planeación</h1>
        <p className="text-sm text-texto-secundario">
          Acomoda cada operación en recurso, fecha, turno y horas. La capacidad y los bloqueos se
          validan en PostgreSQL; el calendario se actualiza al cambiar cualquier usuario.
        </p>
      </header>
      <OperacionPlaneacion
        datosIniciales={datosIniciales}
        rangoInicial={{ fechaInicio, fechaFin }}
        partidasProgramables={partidasConOperaciones}
        partidasTotal={totalPartidasProgramables}
        desglosePartidas={desglosePartidas}
        bolsa={bolsa}
        compatibilidad={compatibilidad}
        usuarioActualId={usuario.id}
        esAdmin={usuario.rol === 'admin'}
        operadores={operadores}
        solicitudProgramacion={solicitudProgramacion}
      />
    </div>
  );
}
