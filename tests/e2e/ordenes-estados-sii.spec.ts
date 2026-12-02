import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Page } from './utilidades/prueba';
import { porTestIdVisible } from './utilidades/visibilidad-streaming';
import type { Database, Json } from '@/compartido/tipos/supabase';

type Contexto = {
  admin: SupabaseClient<Database>;
  correo: string;
  contrasena: string;
  usuarioId: string;
  clienteId: string;
  rfqId: string;
  propuestaId: string;
  revisionId: string;
  recursoId: string;
  operadorId: string;
  ordenId: string;
  ordenFolioSii: string;
  ordenTiId: string;
  /** Catálogo propio del fixture para la TI (no depende de semillas del entorno). */
  materialId: string;
  espesorId: string;
};

async function iniciarSesion(page: Page, correo: string, contrasena: string): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(correo);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => ['/dashboard', '/tablero'].includes(url.pathname));
}

/** Cadena mínima RFQ→propuesta→revisión aceptada usando las RPC de B4. */
async function prepararContexto(): Promise<Contexto> {
  const admin = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const sufijo = randomUUID().slice(0, 8);
  const correo = `e2e-b5-${sufijo}@orca.local`;
  const contrasena = `E2e!${randomUUID()}Aa9`;
  const alta = await admin.auth.admin.createUser({
    email: correo, password: contrasena, email_confirm: true,
    user_metadata: { nombre_completo: `Admin B5 ${sufijo}` },
  });
  if (alta.error || !alta.data.user) throw new Error(alta.error?.message ?? 'Sin usuario');
  const usuarioId = alta.data.user.id;
  await admin.from('usuarios').update({ rol: 'admin', activo: true, nombre_completo: `Admin B5 ${sufijo}` }).eq('id', usuarioId);

  const operadorAlta = await admin.auth.admin.createUser({
    email: `e2e-b5-op-${sufijo}@orca.local`, password: contrasena, email_confirm: true,
    user_metadata: { nombre_completo: `Operador B5 ${sufijo}` },
  });
  if (operadorAlta.error || !operadorAlta.data.user) throw new Error(operadorAlta.error?.message ?? 'Sin operador');
  const operadorId = operadorAlta.data.user.id;
  await admin.from('usuarios').update({ rol: 'operador', activo: true, nombre_completo: `Operador B5 ${sufijo}` }).eq('id', operadorId);

  const { data: cliente, error: errorCliente } = await admin.from('clientes').insert({
    nombre_comercial: `B5 ${sufijo}`, razon_social: `B5 ${sufijo} SA de CV`,
    estado: 'activo', condiciones_pago: 'contado',
  }).select('id').single();
  if (errorCliente || !cliente) throw new Error(`Sin cliente: ${errorCliente?.message}`);

  const { data: rfq, error: errorRfq } = await admin.from('pipeline').insert({
    folio_op: `OP-B5-${sufijo}`, estado_rfq: 'READY_FOR_PROPOSAL',
    nombre_contacto: 'Ana B5', empresa: `B5 ${sufijo}`, cliente_id: cliente.id,
    vendedor_id: usuarioId, moneda: 'MXN', iva_porcentaje: 16,
    fecha_requerida: '2099-12-31T10:00:00.000Z', prioridad: 'normal',
  }).select('id').single();
  if (errorRfq || !rfq) throw new Error(`Sin RFQ: ${errorRfq?.message}`);

  const { data: proceso } = await admin.from('catalogo_procesos').select('id').eq('codigo', 'LASER_FIBRA').maybeSingle();
  if (!proceso) throw new Error('Falta el catálogo de procesos (LASER_FIBRA)');

  const { data: rfqItem, error: errorItem } = await admin.from('rfq_items').insert({
    rfq_id: rfq.id, numero: 1, codigo: 'IT01', descripcion: 'Pieza E2E B5',
    cantidad: 2, material_id: null, espesor_id: null,
  }).select('id').single();
  if (errorItem || !rfqItem) throw new Error(`Sin ítem RFQ: ${errorItem?.message}`);
  await admin.from('rfq_item_operaciones').insert({ rfq_item_id: rfqItem.id, proceso_id: proceso.id, orden: 0 });

  const { data: propuestaRpc, error: errorPropuesta } = await admin.rpc('crear_propuesta', {
    p_rfq_id: rfq.id, p_actor: usuarioId,
  });
  if (errorPropuesta || !propuestaRpc) throw new Error(`Sin propuesta: ${errorPropuesta?.message}`);
  const propuestaId = (propuestaRpc as { propuestaId: string }).propuestaId;
  const revisionId = (propuestaRpc as { revisionId: string }).revisionId;

  const leerRevision = async (): Promise<string> => {
    const { data } = await admin.from('propuesta_revisiones').select('actualizado_en').eq('id', revisionId).single();
    return data!.actualizado_en;
  };
  const { error: errorValidar } = await admin.rpc('validar_revision', {
    p_revision_id: revisionId, p_datos: { actualizado_en: await leerRevision() } as Json, p_actor: usuarioId,
  });
  if (errorValidar) throw new Error(`No se validó: ${errorValidar.message}`);
  const { error: errorSeguimiento } = await admin.rpc('registrar_seguimiento_propuesta', {
    p_revision_id: revisionId,
    p_datos: { actualizado_en: await leerRevision(), codigo: 'FOLLOW_UP', fecha: '2099-11-15' } as Json,
    p_actor: usuarioId,
  });
  if (errorSeguimiento) throw new Error(`No se registró seguimiento: ${errorSeguimiento.message}`);
  // El envío exige PDF vigente: registra un binario de prueba antes de enviar.
  const { data: archivoPdf, error: errorArchivo } = await admin.from('archivos').insert({
    entidad: 'propuesta_revision', entidad_id: revisionId, clase: 'pdf',
    nombre_original: 'propuesta-e2e.pdf', nombre_erp: 'propuesta-e2e.pdf',
    bucket: 'propuestas-pdf', ruta_storage: `propuesta_revision/${revisionId}/e2e-${sufijo}.pdf`,
    mime: 'application/pdf', tamano_bytes: 1024, subido_por: usuarioId,
  }).select('id').single();
  if (errorArchivo || !archivoPdf) throw new Error(`Sin archivo PDF: ${errorArchivo?.message}`);
  const { error: errorPdf } = await admin.rpc('registrar_pdf_revision', {
    p_revision_id: revisionId, p_archivo_id: archivoPdf.id,
    p_contenido_hash: `e2e-${sufijo}-hash-0123456789`, p_actor: usuarioId,
  });
  if (errorPdf) throw new Error(`No se registró PDF: ${errorPdf.message}`);
  const { error: errorEnviar } = await admin.rpc('enviar_revision', {
    p_revision_id: revisionId, p_canal: 'correo', p_destino: 'compras@cliente.mx', p_actor: usuarioId,
  });
  if (errorEnviar) throw new Error(`No se envió: ${errorEnviar.message}`);
  const { error: errorAceptar } = await admin.rpc('aceptar_revision', {
    p_revision_id: revisionId,
    p_datos: {
      actualizado_en: await leerRevision(), canal: 'correo', destino: 'compras@cliente.mx',
      // C4.1: aceptar confirma la fecha compromiso comercial.
      fecha_compromiso_comercial: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
    } as Json,
    p_actor: usuarioId,
  });
  if (errorAceptar) throw new Error(`No se aceptó: ${errorAceptar.message}`);

  const { data: recurso, error: errorRecurso } = await admin.from('recursos_planeacion').insert({
    codigo: `B5-LASER-${sufijo.toUpperCase()}`, area: 'sheet_metal', nombre: `Láser B5 ${sufijo}`,
  }).select('id').single();
  if (errorRecurso || !recurso) throw new Error(`Sin recurso: ${errorRecurso?.message}`);

  // La TI captura material/espesor del catálogo: el fixture crea los suyos para
  // no depender de semillas ni de residuos de otras corridas (CI con base fresca).
  const { data: material, error: errorMaterial } = await admin.from('catalogo_materiales').insert({
    codigo: `B5MAT-${sufijo.toUpperCase()}`, nombre: `Material B5 ${sufijo}`,
  }).select('id').single();
  if (errorMaterial || !material) throw new Error(`Sin material: ${errorMaterial?.message}`);
  const { data: espesor, error: errorEspesor } = await admin.from('catalogo_espesores').insert({
    material_id: material.id, etiqueta: '5 mm', espesor_mm: 5,
  }).select('id').single();
  if (errorEspesor || !espesor) throw new Error(`Sin espesor: ${errorEspesor?.message}`);

  return {
    admin, correo, contrasena, usuarioId, clienteId: cliente.id, rfqId: rfq.id,
    propuestaId, revisionId, recursoId: recurso.id, operadorId,
    ordenId: '', ordenFolioSii: '', ordenTiId: '',
    materialId: material.id, espesorId: espesor.id,
  };
}

async function limpiarContexto(contexto: Contexto): Promise<void> {
  const { admin } = contexto;
  const ordenes = [contexto.ordenId, contexto.ordenTiId].filter((id) => id !== '');
  for (const ordenId of ordenes) {
    const { data: partidas } = await admin.from('partidas_orden_produccion').select('id').eq('orden_id', ordenId);
    const ids = (partidas ?? []).map((fila) => fila.id);
    if (ids.length > 0) {
      await admin.from('registros_avance_partida').delete().in('partida_id', ids);
      await admin.from('metas_proceso_partida').delete().in('partida_id', ids);
    }
    const { data: notas } = await admin.from('notas_entrega').select('id').eq('orden_id', ordenId);
    const notaIds = (notas ?? []).map((fila) => fila.id);
    if (notaIds.length > 0) await admin.from('partidas_nota_entrega').delete().in('nota_entrega_id', notaIds);
    await admin.from('notas_entrega').delete().eq('orden_id', ordenId);
    await admin.from('cuentas_por_cobrar').delete().eq('orden_id', ordenId);
    await admin.from('sesiones_trabajo').delete().eq('orden_id', ordenId);
    await admin.from('programacion_areas').delete().eq('orden_id', ordenId);
    await admin.from('orden_eventos_cambio').delete().eq('orden_id', ordenId);
    await admin.from('comentarios_registro').delete().eq('entidad_tipo', 'orden').eq('entidad_id', ordenId);
    await admin.from('ordenes_produccion').delete().eq('id', ordenId);
  }
  await admin.from('propuestas').delete().eq('rfq_id', contexto.rfqId);
  await admin.from('pipeline').delete().eq('id', contexto.rfqId);
  await admin.from('recursos_planeacion').delete().eq('id', contexto.recursoId);
  // Catálogos del fixture: el borrado está bloqueado (trigger catalogo_sin_borrado);
  // se desactivan y se retiran sus versiones, como en el resto de E2E.
  await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_espesores').eq('entidad_id', contexto.espesorId);
  await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_materiales').eq('entidad_id', contexto.materialId);
  await admin.from('catalogo_espesores').update({ activo: false }).eq('id', contexto.espesorId);
  await admin.from('catalogo_materiales').update({ activo: false }).eq('id', contexto.materialId);
  await admin.from('clientes').delete().eq('id', contexto.clienteId);
  await admin.from('logs').delete().in('usuario_id', [contexto.usuarioId, contexto.operadorId]);
  await admin.from('usuarios').delete().in('id', [contexto.usuarioId, contexto.operadorId]);
  await admin.auth.admin.deleteUser(contexto.operadorId);
  await admin.auth.admin.deleteUser(contexto.usuarioId);
}

test.describe('Órdenes SII-B5 ola 2: estados derivados y acciones de negocio', () => {
  test.skip(
    process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
    'Requiere E2E_HABILITAR_PRUEBAS_REMOTAS=si y credenciales del stack local.',
  );

  test('revisión aceptada → planificar → liberar → producir → cerrar + TI cancelada', async ({ page }) => {
    // Ciclo de vida completo en un solo caso (~60 pasos + 4 capturas fullPage de la cola): con
    // `next dev` y una base local cargada de órdenes residuales supera los 120 s por defecto.
    test.setTimeout(300_000);
    const contexto = await prepararContexto();
    const { admin } = contexto;
    try {
      await iniciarSesion(page, contexto.correo, contexto.contrasena);
      await page.goto('/ordenes');
      await expect(page.getByTestId('tabla-ordenes')).toBeVisible();

      // Órdenes es un reflejo de las propuestas aceptadas: la cola ya no ofrece
      // alta directa ni alta manual desde revisión (OBS-08A crea la solicitud
      // durable al aceptar; aquí se procesa de forma idempotente).
      await expect(page.getByTestId('crear-orden')).toHaveCount(0);
      await expect(page.getByTestId('abrir-alta-desde-revision')).toHaveCount(0);
      const { error: errorProcesar } = await admin.rpc('procesar_solicitud_orden', {
        p_revision_id: contexto.revisionId,
        p_actor_id: contexto.usuarioId,
        p_correlation_id: randomUUID(),
      });
      if (errorProcesar) throw new Error(`Sin orden: ${errorProcesar.message}`);
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion')
          .select('id, folio_sii, estado_sii').eq('propuesta_revision_id', contexto.revisionId).maybeSingle();
        return data?.estado_sii ?? null;
      }).toBe('CONFIRMADA');
      const { data: orden } = await admin.from('ordenes_produccion')
        .select('id, folio_sii').eq('propuesta_revision_id', contexto.revisionId).single();
      contexto.ordenId = orden!.id;
      contexto.ordenFolioSii = orden!.folio_sii!;
      const folio = contexto.ordenFolioSii;
      await page.reload();
      const fila = page.getByTestId(`fila-orden-${folio}`);
      await expect(fila).toBeVisible();
      const { data: propuestaOrigen, error: errorPropuestaOrigen } = await admin
        .from('propuestas').select('folio_cnc').eq('id', contexto.propuestaId).single();
      expect(errorPropuestaOrigen).toBeNull();
      const enlacePropuesta = fila.getByTestId(`enlace-propuesta-${folio}`);
      await expect(enlacePropuesta).toHaveText(propuestaOrigen!.folio_cnc);
      await expect(enlacePropuesta).toHaveAttribute('href', `/propuestas?propuesta=${contexto.propuestaId}`);
      await enlacePropuesta.click();
      await page.waitForURL((url) => url.pathname === '/propuestas' && url.searchParams.get('propuesta') === contexto.propuestaId);
      await page.goBack();
      await expect(fila).toBeVisible();
      await expect(page.getByTestId(`estado-orden-${folio}`)).toContainText('Confirmada');

      // C10.5: la fila abre el resumen con origen, PDF y accesos sin salir de la cola.
      await page.getByTestId(`abrir-resumen-${folio}`).click();
      const resumen = page.getByTestId('modal-resumen-orden');
      await expect(resumen).toBeVisible();
      await expect(resumen.getByTestId('resumen-origen')).toContainText('Propuesta');
      await expect(resumen.getByTestId('resumen-origen')).toContainText(propuestaOrigen!.folio_cnc);
      await expect(resumen.getByTestId('resumen-archivos')).toContainText('propuesta-e2e.pdf');
      await expect(resumen.getByTestId('resumen-orden-servicio')).toHaveAttribute(
        'href',
        `/ordenes/${contexto.ordenId}?pestana=documento`,
      );
      await resumen.getByTestId('cerrar-resumen-orden').click();
      await expect(resumen).toHaveCount(0);

      await expect(fila.getByRole('button', { name: 'Iniciar', exact: true })).toHaveCount(0);
      await expect(fila.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
      await expect(fila.getByRole('button', { name: 'Procesos', exact: true })).toHaveCount(0);
      await expect(fila.getByRole('button', { name: /Seleccionar|Quitar selección/u })).toHaveCount(0);
      await expect(fila.getByTestId(`abrir-ficha-${folio}`)).toBeVisible();

      // Programar todas las partidas (paso de Planeación) → PLANIFICADA.
      const { data: partidas } = await admin.from('partidas_orden_produccion')
        .select('id, cantidad_solicitada').eq('orden_id', contexto.ordenId);
      for (const partida of partidas ?? []) {
        await admin.from('programacion_areas').insert({
          orden_id: contexto.ordenId, partida_id: partida.id, recurso_id: contexto.recursoId,
          fecha_programada: '2099-12-30', turno: 'matutino', horas_estimadas: 1, secuencia: 1,
        });
      }
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenId).single();
        return data?.estado_sii;
      }).toBe('PLANIFICADA');
      await page.reload();
      await expect(page.getByTestId(`estado-orden-${folio}`)).toContainText('Planificada');

      // Liberar desde la cola (acción de negocio) → LISTA.
      await page.getByTestId(`liberar-orden-${folio}`).click();
      await expect(page.getByTestId('ordenes-mensaje')).toContainText('liberada');
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenId).single();
        return data?.estado_sii;
      }).toBe('LISTA');
      await expect(page.getByTestId(`estado-orden-${folio}`)).toContainText('Lista');

      // Primera sesión de piso (B6) → EN_PRODUCCION (sin botón manual).
      const { data: programaciones } = await admin.from('programacion_areas')
        .select('id, partida_id').eq('orden_id', contexto.ordenId).limit(1);
      await admin.from('sesiones_trabajo').insert({
        orden_id: contexto.ordenId, partida_id: programaciones![0].partida_id,
        programacion_id: programaciones![0].id, operador_id: contexto.operadorId,
      });
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenId).single();
        return data?.estado_sii;
      }).toBe('EN_PRODUCCION');
      await page.reload();
      await expect(page.getByTestId(`estado-orden-${folio}`)).toContainText('En producción');

      // Metas cumplidas (avance de piso) → PRODUCCION_COMPLETADA.
      // Si la orden no trae metas (no pasó por configuración de ruteo), se crea
      // una meta equivalente por partida para poder cumplir el 100 %.
      const metas = (await admin.from('metas_proceso_partida')
        .select('id, partida_id, meta_piezas').in('partida_id', (partidas ?? []).map((p) => p.id))).data ?? [];
      if (metas.length === 0) {
        for (const partida of partidas ?? []) {
          const { data: meta, error: errorMeta } = await admin.from('metas_proceso_partida').insert({
            partida_id: partida.id, secuencia: 1, nombre: 'Corte', meta_piezas: partida.cantidad_solicitada,
          }).select('id, partida_id, meta_piezas').single();
          if (errorMeta || !meta) throw new Error(`Sin meta de partida: ${errorMeta?.message}`);
          metas.push(meta);
        }
      }
      for (const meta of metas) {
        const { error: errorAvance } = await admin.from('registros_avance_partida').insert({
          partida_id: meta.partida_id, operador_id: contexto.operadorId,
          cantidad_producida: meta.meta_piezas, cantidad_scrap: 0, meta_proceso_id: meta.id,
        });
        if (errorAvance) throw new Error(`Sin avance de meta: ${errorAvance.message}`);
      }
      // Espejo de `cantidad_producida` como lo haría la RPC de piso al cumplir la meta final.
      for (const partida of partidas ?? []) {
        const { error: errorProducida } = await admin.from('partidas_orden_produccion')
          .update({ cantidad_producida: partida.cantidad_solicitada }).eq('id', partida.id);
        if (errorProducida) throw new Error(`Sin cantidad producida: ${errorProducida.message}`);
      }
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenId).single();
        return data?.estado_sii;
      }).toBe('PRODUCCION_COMPLETADA');

      // 100 % entregado por la RPC B7 (folio NE, ITxx e idempotencia) + cierre administrativo.
      const renglones = (partidas ?? []).map((partida) => ({
        partida_id: partida.id, cantidad_entregada: partida.cantidad_solicitada,
      }));
      const { error: errorEntrega } = await admin.rpc('registrar_entrega', {
        p_orden_id: contexto.ordenId,
        p_renglones: renglones as unknown as Json,
        p_recibido_por: 'Recepción B5',
        p_entregado_por: contexto.usuarioId,
        p_solicitud_id: randomUUID(),
        p_actor: contexto.usuarioId,
      });
      if (errorEntrega) throw new Error(`Sin entrega: ${errorEntrega.message}`);
      await page.reload();
      // La entrega total archiva la orden (OBS-21): sigue en la misma tabla, sin
      // cambiar de bandeja, y el cierre administrativo se ejecuta desde su ficha (C8.1).
      await expect(porTestIdVisible(page, `fila-orden-${folio}`)).toBeVisible();
      // C19: la entrega total cierra la orden en SII y deja pendiente el cierre
      // administrativo. La cola debe avisarlo sin abrir la ficha.
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion')
          .select('estado_sii, cerrada_admin_en').eq('id', contexto.ordenId).single();
        return data ? `${data.estado_sii}|${data.cerrada_admin_en === null}` : null;
      }).toBe('CERRADA|true');
      await expect(porTestIdVisible(page, `cierre-admin-pendiente-${folio}`)).toBeVisible();
      await page.getByTestId(`abrir-ficha-${folio}`).click();
      await page.waitForURL((url) => url.pathname === `/ordenes/${contexto.ordenId}`);
      await expect(page.getByTestId('ficha-orden')).toBeVisible();
      await page.getByTestId('ficha-cerrar').click();
      await page.getByTestId('ficha-confirmar-cierre').click();
      await expect(page.getByTestId('ficha-mensaje')).toContainText('cerrada');
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenId).single();
        return data?.estado_sii;
      }).toBe('CERRADA');

      // Ficha: snapshot, partidas ITxx, actividad y documento.
      await expect(page.getByTestId('ficha-estado')).toContainText('Cerrada');
      // C8.2: identidad y origen comercial por folio, sin identificadores internos.
      await expect(page.getByTestId('ficha-origen-comercial')).toContainText('Revisión aceptada');
      await expect(page.getByTestId('ficha-origen-rfq')).not.toContainText('No disponible');
      expect(await page.getByTestId('ficha-panel-resumen').textContent())
        .not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|legacy/iu);
      await page.getByTestId('ficha-pestana-partidas').click();
      await expect(page.getByTestId('ficha-panel-partidas')).toContainText('IT01');
      // C8.3a (R08) + Obs. cliente 2026-11-14: la Ruta muestra el estado real de
      // cada operación; con la orden producida y cerrada, el paso está Completada.
      await page.getByTestId('ficha-pestana-ruta').click();
      const panelRuta = page.getByTestId('ficha-panel-ruta');
      await expect(panelRuta).toContainText('IT01');
      await expect(panelRuta.getByRole('columnheader', { name: 'Operación estimada' })).toBeVisible();
      await expect(panelRuta).toContainText('Completada');
      // C8.3b (R09): Archivos vivos es visible, sin identificadores internos ni la palabra «snapshot».
      await page.getByTestId('ficha-pestana-archivos').click();
      const panelArchivos = page.getByTestId('ficha-panel-archivos');
      await expect(panelArchivos).toBeVisible();
      expect(await panelArchivos.textContent())
        .not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|snapshot/iu);
      await page.getByTestId('ficha-pestana-actividad').click();
      // C8.2 (R10, Fase 1): Actividad en español, sin snake_case ni identificadores.
      await expect(page.getByTestId('ficha-panel-actividad')).toContainText('Orden creada');
      await expect(page.getByTestId('ficha-panel-actividad')).not.toContainText('orden_creada');
      await page.getByTestId('ficha-pestana-documento').click();
      await expect(page.getByTestId('ficha-panel-documento')).toContainText(`Orden de servicio ${folio}`);
      // C8.3b (R17): la hoja de trabajo trae los ITxx de la orden.
      await expect(page.getByTestId('ficha-panel-documento')).toContainText('IT01');

      // C8.1: Comentarios se publican desde la ficha (hilo de la orden).
      await page.getByTestId('ficha-pestana-comentarios').click();
      await expect(page.getByTestId('ficha-pregunta-pestana')).toHaveText('¿Qué se ha conversado?');
      const hiloFicha = page.getByTestId('ficha-panel-comentarios').getByTestId('hilo-comentarios');
      const comentarioFicha = `E2E-FICHA-${randomUUID()}`;
      await hiloFicha.getByLabel('Nuevo comentario').fill(comentarioFicha);
      await hiloFicha.getByRole('button', { name: 'Comentar' }).click();
      await expect(hiloFicha).toContainText(comentarioFicha);

      // La cola única refleja el cierre sin cambiar de bandeja.
      await page.goto('/ordenes');
      await expect(page.getByTestId(`estado-orden-${folio}`)).toContainText('Cerrada');
      // C19: el cierre administrativo ya quedó registrado, así que la pastilla
      // de pendiente desaparece de la fila.
      await expect(page.getByTestId(`cierre-admin-pendiente-${folio}`)).toHaveCount(0);

      // Orden interna (TI) sin cliente, con material/espesor/proceso del
      // catálogo del fixture, creada desde la UI y cancelada con motivo (obs. cliente 5).
      await page.getByTestId('abrir-alta-interna').click();
      await page.getByTestId('interna-descripcion').fill('Mantenimiento interno E2E');
      await page.getByTestId('interna-motivo').fill('Mantenimiento interno E2E');
      await page.getByTestId('interna-item-descripcion-0').fill('Base TI E2E');
      await page.getByTestId('interna-item-cantidad-0').fill('1');
      await page.getByTestId('interna-item-material-0').selectOption(contexto.materialId);
      await page.getByTestId('interna-item-espesor-0').selectOption(contexto.espesorId);
      await page.locator('[data-testid^="interna-item-proceso-0-"]').first().check();
      await page.getByTestId('confirmar-alta-interna').click();
      await expect(page.getByTestId('alta-mensaje')).toContainText('Orden interna OI-');
      // La TI no lleva cliente: se identifica por el folio SII del mensaje.
      const textoAltaInterna = (await page.getByTestId('alta-mensaje').textContent()) ?? '';
      const folioTi = textoAltaInterna.match(/OI-\d{4}_\d{2,3}/)?.[0];
      if (!folioTi) throw new Error(`Sin folio TI en el mensaje: ${textoAltaInterna}`);
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion')
          .select('id').eq('folio_sii', folioTi).maybeSingle();
        return data?.id ?? null;
      }).not.toBeNull();
      const { data: ti } = await admin.from('ordenes_produccion')
        .select('id, folio_sii, cliente_id').eq('folio_sii', folioTi).single();
      expect(ti?.cliente_id).toBeNull();
      contexto.ordenTiId = ti!.id;
      const { data: partidaTi } = await admin.from('partidas_orden_produccion')
        .select('catalogo_material_id, procesos')
        .eq('orden_id', ti!.id)
        .single();
      expect(partidaTi?.catalogo_material_id).toBe(contexto.materialId);
      expect(partidaTi?.procesos?.length ?? 0).toBeGreaterThan(0);
      await page.reload();
      const filaTi = page.getByTestId(`fila-orden-${folioTi}`);
      await filaTi.getByTestId(`abrir-ficha-${folioTi}`).click();
      await page.waitForURL((url) => url.pathname === `/ordenes/${contexto.ordenTiId}`);
      await page.getByTestId('ficha-cancelar').click();
      await page.getByLabel('Motivo (mínimo 3 caracteres)').fill('Cancelación E2E');
      await page.getByTestId('ficha-confirmar-cancelacion').click();
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', contexto.ordenTiId).single();
        return data?.estado_sii;
      }).toBe('CANCELADA');
      await page.goto('/ordenes');
      await expect(page.getByTestId(`estado-orden-${folioTi}`)).toContainText('Cancelada');

      // Capturas 1440/768 × claro/oscuro de la cola con ambos chips.
      mkdirSync('test-results/evidencia/ordenes-estados-sii/visual', { recursive: true });
      for (const [nombre, ancho, alto] of [
        ['escritorio', 1440, 900],
        ['tableta', 768, 1024],
      ] as const) {
        await page.setViewportSize({ width: ancho, height: alto });
        for (const tema of ['claro', 'oscuro'] as const) {
          await page.locator('html').evaluate(
            (elemento, oscuro) => elemento.classList.toggle('dark', oscuro), tema === 'oscuro',
          );
          await page.screenshot({
            path: `test-results/evidencia/ordenes-estados-sii/visual/ordenes-estados-${nombre}-${tema}.png`,
            fullPage: true, animations: 'disabled',
          });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('html').evaluate((elemento) => elemento.classList.remove('dark'));
    } finally {
      await limpiarContexto(contexto);
    }
  });
});
