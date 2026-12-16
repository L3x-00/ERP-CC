import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/compartido/tipos/supabase';
import type { UsuarioAutenticado } from '@/modulos/autenticacion/tipos/indice';
import {
  filaAComentario,
  filaANotificacion,
  type ComentarioRegistro,
  type FilaComentarioRegistro,
  type FilaNotificacionUsuario,
  type MencionUsuario,
  type NotificacionUsuario,
  type TipoEntidadComentario,
} from '@/modulos/comentarios/tipos/indice';
import type {
  ConsultaNotificacionesInput,
  CrearComentarioInput,
} from '@/modulos/comentarios/validaciones/indice';

export type ClienteComentarios = SupabaseClient<Database>;

export type CodigoErrorComentarios =
  | 'entidad_no_disponible'
  | 'comentario_no_disponible'
  | 'notificacion_no_disponible'
  | 'desconocido';

export class ErrorComentarios extends Error {
  constructor(
    public readonly codigo: CodigoErrorComentarios,
    mensaje?: string,
  ) {
    super(mensaje);
    this.name = 'ErrorComentarios';
  }
}

type FilaUsuarioComentario = Pick<Tables<'usuarios'>, 'id' | 'nombre_completo'>;

const PERMISOS_ORDEN = [
  'ver_clientes',
  'aprobar_ordenes',
  'ver_planeacion',
  'gestionar_produccion',
  'ver_finanzas',
] as const;

function tienePermiso(usuario: UsuarioAutenticado, permiso: string): boolean {
  return usuario.rol === 'admin' || usuario.permisos.includes(permiso);
}

function nombresPorId(filas: FilaUsuarioComentario[] | null | undefined): Map<string, FilaUsuarioComentario> {
  return new Map((filas ?? []).map((fila) => [fila.id, fila]));
}

function codigoDesdeMensaje(mensaje: string | undefined): CodigoErrorComentarios {
  if (mensaje?.includes('entidad_no_disponible')) return 'entidad_no_disponible';
  if (mensaje?.includes('comentario_')) return 'comentario_no_disponible';
  if (mensaje?.includes('notificacion_')) return 'notificacion_no_disponible';
  return 'desconocido';
}

function lanzarErrorComentarios(mensaje?: string): never {
  throw new ErrorComentarios(codigoDesdeMensaje(mensaje), mensaje);
}

/**
 * Repite la frontera de acceso de la política RLS antes de usar `service_role`.
 * Las acciones necesitan el cliente privilegiado para enriquecer autores, pero
 * nunca deben convertirlo en un bypass de autorización de la entidad.
 */
export async function usuarioPuedeVerEntidadComentario(
  cliente: ClienteComentarios,
  usuario: UsuarioAutenticado,
  entidadTipo: TipoEntidadComentario,
  entidadId: string,
): Promise<boolean> {
  if (!usuario.activo) return false;

  if (entidadTipo === 'cliente') {
    if (!tienePermiso(usuario, 'ver_clientes')) return false;
    const { data, error } = await cliente
      .from('clientes')
      .select('id')
      .eq('id', entidadId)
      .maybeSingle();
    return !error && data !== null;
  }

  if (entidadTipo === 'cotizacion') {
    const { data, error } = await cliente
      .from('pipeline')
      .select('id, vendedor_id')
      .eq('id', entidadId)
      .maybeSingle();
    if (error || !data) return false;
    return (
      usuario.rol === 'admin'
      || data.vendedor_id === usuario.id
      || tienePermiso(usuario, 'ver_pipeline_equipo')
    );
  }

  if (!PERMISOS_ORDEN.some((permiso) => tienePermiso(usuario, permiso))) return false;
  const { data, error } = await cliente
    .from('ordenes_produccion')
    .select('id')
    .eq('id', entidadId)
    .maybeSingle();
  return !error && data !== null;
}

/** Carga el hilo activo de una entidad y enriquece los nombres de autor. */
export async function obtenerComentariosPorEntidad(
  cliente: ClienteComentarios,
  entidadTipo: TipoEntidadComentario,
  entidadId: string,
): Promise<ComentarioRegistro[]> {
  const { data, error } = await cliente
    .from('comentarios_registro')
    .select('id, entidad_tipo, entidad_id, autor_id, contenido, menciones_json, archivos_adjuntos, editado, eliminado, creado_en, actualizado_en')
    .eq('entidad_tipo', entidadTipo)
    .eq('entidad_id', entidadId)
    .eq('eliminado', false)
    .order('creado_en', { ascending: true })
    .limit(200);
  if (error) lanzarErrorComentarios(error.message);

  const filas = (data ?? []) as FilaComentarioRegistro[];
  const idsAutores = [...new Set(filas.map((fila) => fila.autor_id))];
  const autores = idsAutores.length === 0
    ? { data: [] as FilaUsuarioComentario[], error: null }
    : await cliente.from('usuarios').select('id, nombre_completo').in('id', idsAutores);
  if (autores.error) lanzarErrorComentarios(autores.error.message);
  const porId = nombresPorId(autores.data);
  return filas.map((fila) => filaAComentario(fila, porId.get(fila.autor_id) ?? null));
}

/** Inserta un comentario; el trigger de Postgres crea sus notificaciones. */
export async function insertarComentario(
  admin: ClienteComentarios,
  entrada: CrearComentarioInput,
  contenidoSanitizado: string,
  mencionesJson: string[],
  autorId: string,
): Promise<ComentarioRegistro> {
  const payload: Database['public']['Tables']['comentarios_registro']['Insert'] = {
    entidad_tipo: entrada.entidadTipo,
    entidad_id: entrada.entidadId,
    autor_id: autorId,
    contenido: contenidoSanitizado,
    menciones_json: mencionesJson,
    archivos_adjuntos: [],
  };
  const { data, error } = await admin
    .from('comentarios_registro')
    .insert(payload)
    .select('id, entidad_tipo, entidad_id, autor_id, contenido, menciones_json, archivos_adjuntos, editado, eliminado, creado_en, actualizado_en')
    .single();
  if (error || !data) lanzarErrorComentarios(error?.message);

  const { data: autor, error: errorAutor } = await admin
    .from('usuarios')
    .select('id, nombre_completo')
    .eq('id', autorId)
    .maybeSingle();
  if (errorAutor) lanzarErrorComentarios(errorAutor.message);
  return filaAComentario(data as FilaComentarioRegistro, autor);
}

/** Obtiene un comentario para comprobar autoría antes del borrado lógico. */
export async function obtenerComentarioPorId(
  admin: ClienteComentarios,
  comentarioId: string,
): Promise<FilaComentarioRegistro | null> {
  const { data, error } = await admin
    .from('comentarios_registro')
    .select('id, entidad_tipo, entidad_id, autor_id, contenido, menciones_json, archivos_adjuntos, editado, eliminado, creado_en, actualizado_en')
    .eq('id', comentarioId)
    .maybeSingle();
  if (error) lanzarErrorComentarios(error.message);
  return data as FilaComentarioRegistro | null;
}

/** Marca un comentario como eliminado sin borrar su traza histórica. */
export async function eliminarComentario(
  admin: ClienteComentarios,
  comentarioId: string,
): Promise<void> {
  const { data, error } = await admin
    .from('comentarios_registro')
    .update({ eliminado: true, editado: true })
    .eq('id', comentarioId)
    .select('id')
    .maybeSingle();
  if (error || !data) lanzarErrorComentarios(error?.message ?? 'comentario_no_disponible');
}

// El cierre de una promesa actualiza los avisos pendientes. Los ya leídos
// conservan el texto original, aunque la cuenta se haya liquidado después.
async function actualizarPromesasLeidas(cliente: ClienteComentarios, filas: FilaNotificacionUsuario[]) {
  const porAviso = new Map<string, string>();
  for (const fila of filas) {
    if (!fila.leida || fila.tipo !== 'alerta_sistema' ||
        !['Promesa de pago por vencer', 'Promesa de pago vencida'].includes(fila.titulo)) continue;
    const id = fila.enlace?.match(/&promesa=([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i)?.[1];
    if (id) porAviso.set(fila.id, id);
  }
  if (!porAviso.size) return filas;
  // Una consulta por página, con los mismos permisos de quien abrió la bandeja.
  const { data } = await cliente.from('promesas_pago').select('id, estado')
    .in('id', [...new Set(porAviso.values())]);
  const estados = new Map(data?.map((p) => [p.id, p.estado]));
  return filas.map((fila) => {
    const id = porAviso.get(fila.id);
    if (!id) return fila;
    const estado = estados.get(id);
    if (estado === 'VIGENTE' || (estado === 'VENCIDA' && fila.titulo === 'Promesa de pago vencida')) return fila;
    const titulo = estado === 'CUMPLIDA' ? 'Promesa de pago cumplida'
      : estado === 'CANCELADA' ? 'Promesa de pago cancelada'
      : estado === 'VENCIDA' ? 'Promesa de pago vencida' : 'Recordatorio de pago anterior';
    return { ...fila, titulo, mensaje: 'Abre el historial de la cuenta para consultar los pagos y el saldo.' };
  });
}

/** Lista notificaciones propias, con límite y filtro de no leídas opcional. */
export async function obtenerNotificacionesUsuario(
  cliente: ClienteComentarios,
  usuarioId: string,
  filtro: ConsultaNotificacionesInput = { soloNoLeidas: false, limite: 30 },
  soloTareas = false,
): Promise<NotificacionUsuario[]> {
  let consulta = cliente
    .from('notificaciones_usuario')
    .select('id, usuario_id, emisor_id, tipo, titulo, mensaje, enlace, leida, creado_en')
    .eq('usuario_id', usuarioId)
    .order('creado_en', { ascending: false })
    .order('id', { ascending: false })
    .range((filtro.pagina ?? 0) * filtro.limite, ((filtro.pagina ?? 0) + 1) * filtro.limite - 1);
  if (soloTareas) consulta = consulta.like('enlace', '%&resolver=1');
  if (filtro.soloNoLeidas) consulta = consulta.eq('leida', false);

  const { data, error } = await consulta;
  if (error) lanzarErrorComentarios(error.message);
  const filas = (data ?? []) as FilaNotificacionUsuario[];
  const idsEmisores = [...new Set(filas.flatMap((fila) => fila.emisor_id ? [fila.emisor_id] : []))];
  const emisores = idsEmisores.length === 0
    ? { data: [] as FilaUsuarioComentario[], error: null }
    : await cliente.from('usuarios').select('id, nombre_completo').in('id', idsEmisores);
  if (emisores.error) lanzarErrorComentarios(emisores.error.message);
  const porId = nombresPorId(emisores.data);
  const vigentes = await actualizarPromesasLeidas(cliente, filas);
  return vigentes.map((fila) => filaANotificacion(fila, fila.emisor_id ? porId.get(fila.emisor_id) : null));
}

/** Marca una notificación sólo si pertenece al usuario de la sesión. */
export async function marcarNotificacionComoLeida(
  admin: ClienteComentarios,
  notificacionId: string,
  usuarioId: string,
): Promise<void> {
  const { data, error } = await admin
    .from('notificaciones_usuario')
    .update({ leida: true })
    .eq('id', notificacionId)
    .eq('usuario_id', usuarioId)
    .select('id')
    .maybeSingle();
  if (error || !data) lanzarErrorComentarios(error?.message ?? 'notificacion_no_disponible');
}

/**
 * Marca como leídas todas las notificaciones pendientes del usuario. El filtro
 * por `usuario_id` y `leida = false` conserva la frontera de propiedad: la acción
 * nunca recibe identificadores desde el navegador.
 */
export async function marcarNotificacionesComoLeidas(
  admin: ClienteComentarios,
  usuarioId: string,
  hasta?: string,
): Promise<number> {
  let consulta = admin
    .from('notificaciones_usuario')
    .update({ leida: true })
    .eq('usuario_id', usuarioId)
    .eq('leida', false);
  if (hasta) consulta = consulta.lte('creado_en', hasta);
  const { data, error } = await consulta.select('id');
  if (error) lanzarErrorComentarios(error.message);
  return (data ?? []).length;
}

/** Lista nombres activos para el autocompletado de menciones. */
export async function obtenerUsuariosMencionables(
  admin: ClienteComentarios,
  entidad: Pick<CrearComentarioInput, 'entidadTipo' | 'entidadId'>,
): Promise<MencionUsuario[]> {
  // El parser resuelve `@Nombre` contra esta lista: un tope bajo dejaría
  // menciones reales sin resolver (y sin notificación) en instalaciones con
  // muchos usuarios activos. Solo viajan id y nombre; 1000 cubre la operación.
  const { data, error } = await admin
    .from('usuarios')
    .select('id, nombre_completo, rol')
    .eq('activo', true)
    .order('nombre_completo', { ascending: true })
    .limit(1000);
  if (error) lanzarErrorComentarios(error.message);
  const [roles, catalogo] = await Promise.all([
    admin.from('permisos_rol').select('rol, permiso'),
    admin.from('permisos').select('codigo').eq('activo', true),
  ]);
  if (catalogo.error) lanzarErrorComentarios(catalogo.error.message);
  const activos = new Set(catalogo.data?.map((item) => item.codigo));
  if (roles.error) lanzarErrorComentarios(roles.error.message);
  const vendedor = entidad.entidadTipo === 'cotizacion'
    ? (await admin.from('pipeline').select('vendedor_id').eq('id', entidad.entidadId).maybeSingle()).data?.vendedor_id
    : null;
  return (data ?? []).filter((u) => {
    if (u.rol === 'admin') return true;
    if (u.rol === 'operador') return false;
    const tiene = (permiso: string) => activos.has(permiso) && roles.data?.some((fila) => fila.rol === u.rol && fila.permiso === permiso);
    if (entidad.entidadTipo === 'cliente') return tiene('ver_clientes');
    if (entidad.entidadTipo === 'cotizacion') return u.id === vendedor || tiene('ver_pipeline_equipo');
    return PERMISOS_ORDEN.some(tiene);
  }).map((usuario) => ({ id: usuario.id, nombre: usuario.nombre_completo }));
}

/** Mensaje seguro para el usuario; el detalle queda en logs del servidor. */
export function mensajeErrorComentarios(error: unknown): string {
  if (error instanceof ErrorComentarios) {
    if (error.codigo === 'entidad_no_disponible') return 'No tienes acceso a este registro';
    if (error.codigo === 'comentario_no_disponible') return 'El comentario ya no está disponible';
    if (error.codigo === 'notificacion_no_disponible') return 'La notificación ya no está disponible';
  }
  return 'No se pudo completar la operación de comentarios';
}
