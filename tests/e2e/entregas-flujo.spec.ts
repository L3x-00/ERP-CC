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
  operadorId: string;
  clienteId: string;
  rfqId: string;
  revisionId: string;
  recursoId: string;
  ordenId: string;
  ordenFolioSii: string;
  notaIds: string[];
};

async function iniciarSesion(page: Page, correo: string, contrasena: string): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(correo);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => ['/dashboard', '/tablero'].includes(url.pathname));
}

/** Cadena RFQ→propuesta→revisión aceptada y orden PLANIFICADA con producción completa. */
async function prepararContexto(): Promise<Contexto> {
  const admin = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const sufijo = randomUUID().slice(0, 8);
  const correo = `e2e-b7-${sufijo}@orca.local`;
  const contrasena = `E2e!${randomUUID()}Aa9`;
  const alta = await admin.auth.admin.createUser({
    email: correo, password: contrasena, email_confirm: true,
    user_metadata: { nombre_completo: `Admin B7 ${sufijo}` },
  });
  if (alta.error || !alta.data.user) throw new Error(alta.error?.message ?? 'Sin usuario');
  const usuarioId = alta.data.user.id;
  await admin.from('usuarios').update({ rol: 'admin', activo: true, nombre_completo: `Admin B7 ${sufijo}` }).eq('id', usuarioId);

  const operadorAlta = await admin.auth.admin.createUser({
    email: `e2e-b7-op-${sufijo}@orca.local`, password: contrasena, email_confirm: true,
    user_metadata: { nombre_completo: `Operador B7 ${sufijo}` },
  });
  if (operadorAlta.error || !operadorAlta.data.user) throw new Error('Sin operador');
  const operadorId = operadorAlta.data.user.id;
  await admin.from('usuarios').update({ rol: 'operador', activo: true, nombre_completo: `Operador B7 ${sufijo}` }).eq('id', operadorId);

  const { data: cliente, error: errorCliente } = await admin.from('clientes').insert({
    nombre_comercial: `B7 ${sufijo}`, razon_social: `B7 ${sufijo} SA de CV`,
    estado: 'activo', condiciones_pago: 'contado',
  }).select('id').single();
  if (errorCliente || !cliente) throw new Error(`Sin cliente: ${errorCliente?.message}`);

  const { data: rfq, error: errorRfq } = await admin.from('pipeline').insert({
    folio_op: `OP-B7-${sufijo}`, estado_rfq: 'READY_FOR_PROPOSAL',
    nombre_contacto: 'Ana B7', empresa: `B7 ${sufijo}`, cliente_id: cliente.id,
    vendedor_id: usuarioId, moneda: 'MXN', iva_porcentaje: 16,
    fecha_requerida: '2099-12-31T10:00:00.000Z', prioridad: 'normal',
  }).select('id').single();
  if (errorRfq || !rfq) throw new Error(`Sin RFQ: ${errorRfq?.message}`);

  const { data: proceso } = await admin.from('catalogo_procesos').select('id').eq('codigo', 'LASER_FIBRA').maybeSingle();
  if (!proceso) throw new Error('Falta el catálogo de procesos (LASER_FIBRA)');

  const { data: rfqItem, error: errorItem } = await admin.from('rfq_items').insert({
    rfq_id: rfq.id, numero: 1, codigo: 'IT01', descripcion: 'Pieza E2E B7',
    cantidad: 2, material_id: null, espesor_id: null,
  }).select('id').single();
  if (errorItem || !rfqItem) throw new Error(`Sin ítem RFQ: ${errorItem?.message}`);
  await admin.from('rfq_item_operaciones').insert({ rfq_item_id: rfqItem.id, proceso_id: proceso.id, orden: 0 });

  const { data: propuestaRpc, error: errorPropuesta } = await admin.rpc('crear_propuesta', {
    p_rfq_id: rfq.id, p_actor: usuarioId,
  });
  if (errorPropuesta || !propuestaRpc) throw new Error(`Sin propuesta: ${errorPropuesta?.message}`);
  const propuestaId = (propuestaRpc as { propuestaId: string }).propuestaId;
  expect(propuestaId).toBeTruthy();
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
  const { data: archivoPdf, error: errorArchivo } = await admin.from('archivos').insert({
    entidad: 'propuesta_revision', entidad_id: revisionId, clase: 'pdf',
    nombre_original: 'propuesta-e2e.pdf', nombre_erp: 'propuesta-e2e.pdf',
    bucket: 'propuestas-pdf', ruta_storage: `propuesta_revision/${revisionId}/e2e-${sufijo}.pdf`,
    mime: 'application/pdf', tamano_bytes: 1024, subido_por: usuarioId,
  }).select('id').single();
  if (errorArchivo || !archivoPdf) throw new Error(`Sin archivo PDF: ${errorArchivo?.message}`);
  const { error: errorPdf } = await admin.rpc('registrar_pdf_revision', {
    p_revision_id: revisionId, p_archivo_id: archivoPdf.id,
    p_contenido_hash: `e2e-b7-${sufijo}-hash-0123456789`, p_actor: usuarioId,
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
    codigo: `B7-LASER-${sufijo.toUpperCase()}`, area: 'sheet_metal', nombre: `Láser B7 ${sufijo}`,
  }).select('id').single();
  if (errorRecurso || !recurso) throw new Error(`Sin recurso: ${errorRecurso?.message}`);

  const { data: altaOrden, error: errorOrden } = await admin.rpc('crear_orden_desde_revision', {
    p_revision_id: revisionId, p_actor_id: usuarioId,
  });
  if (errorOrden || !altaOrden) throw new Error(`Sin orden: ${errorOrden?.message}`);
  const fila = (Array.isArray(altaOrden) ? altaOrden[0] : altaOrden) as { id: string; folio_sii: string };
  const ordenId = fila.id;

  const { data: partidas } = await admin.from('partidas_orden_produccion')
    .select('id, cantidad_solicitada').eq('orden_id', ordenId);
  if (!partidas || partidas.length === 0) throw new Error('La orden no tiene partidas');
  const programaciones: { id: string; partida_id: string }[] = [];
  for (const partida of partidas) {
    const { data: programacion, error: errorProgramacion } = await admin.from('programacion_areas').insert({
      orden_id: ordenId, partida_id: partida.id, recurso_id: recurso.id,
      fecha_programada: '2099-12-30', turno: 'matutino', horas_estimadas: 1, secuencia: 1,
    }).select('id, partida_id').single();
    if (errorProgramacion || !programacion) throw new Error(`Sin programación: ${errorProgramacion?.message}`);
    programaciones.push(programacion);
  }
  await expect.poll(async () => {
    const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', ordenId).single();
    return data?.estado_sii;
  }).toBe('PLANIFICADA');

  const { data: ordenFila } = await admin.from('ordenes_produccion')
    .select('actualizado_en').eq('id', ordenId).single();
  const { error: errorLiberar } = await admin.rpc('liberar_orden', {
    p_orden_id: ordenId, p_actualizado_en: ordenFila!.actualizado_en, p_actor_id: usuarioId,
  });
  if (errorLiberar) throw new Error(`No se liberó: ${errorLiberar.message}`);

  const { error: errorSesion } = await admin.from('sesiones_trabajo').insert({
    orden_id: ordenId, partida_id: programaciones[0].partida_id,
    programacion_id: programaciones[0].id, operador_id: operadorId,
  });
  if (errorSesion) throw new Error(`Sin sesión: ${errorSesion.message}`);

  for (const partida of partidas) {
    const metasExistentes = (await admin.from('metas_proceso_partida')
      .select('id, meta_piezas').eq('partida_id', partida.id)).data ?? [];
    const metas = metasExistentes.length > 0
      ? metasExistentes
      : [(await admin.from('metas_proceso_partida').insert({
          partida_id: partida.id, secuencia: 1, nombre: 'Corte', meta_piezas: partida.cantidad_solicitada,
        }).select('id, meta_piezas').single()).data!];
    for (const meta of metas) {
      const { error: errorAvance } = await admin.from('registros_avance_partida').insert({
        partida_id: partida.id, operador_id: operadorId,
        cantidad_producida: meta.meta_piezas, cantidad_scrap: 0, meta_proceso_id: meta.id,
      });
      if (errorAvance) throw new Error(`Sin avance: ${errorAvance.message}`);
    }
    await admin.from('partidas_orden_produccion')
      .update({ cantidad_producida: partida.cantidad_solicitada }).eq('id', partida.id);
  }
  await expect.poll(async () => {
    const { data } = await admin.from('ordenes_produccion').select('estado_sii').eq('id', ordenId).single();
    return data?.estado_sii;
  }).toBe('PRODUCCION_COMPLETADA');

  return {
    admin, correo, contrasena, usuarioId, operadorId, clienteId: cliente.id, rfqId: rfq.id,
    revisionId, recursoId: recurso.id, ordenId,
    ordenFolioSii: fila.folio_sii, notaIds: [],
  };
}

async function limpiarContexto(contexto: Contexto): Promise<void> {
  const { admin } = contexto;
  const { data: notas } = await admin.from('notas_entrega').select('id').eq('orden_id', contexto.ordenId);
  const notaIds = (notas ?? []).map((nota) => nota.id);
  contexto.notaIds = notaIds;

  if (notaIds.length > 0) {
    const { data: archivos } = await admin.from('archivos')
      .select('id, bucket, ruta_storage')
      .eq('entidad', 'entrega').in('entidad_id', notaIds);
    for (const archivo of archivos ?? []) {
      await admin.storage.from(archivo.bucket).remove([archivo.ruta_storage]);
    }
    await admin.from('archivos').delete().eq('entidad', 'entrega').in('entidad_id', notaIds);
    await admin.from('partidas_nota_entrega').delete().in('nota_entrega_id', notaIds);
    await admin.from('notas_entrega').delete().in('id', notaIds);
  }

  const { data: partidas } = await admin.from('partidas_orden_produccion').select('id').eq('orden_id', contexto.ordenId);
  const ids = (partidas ?? []).map((fila) => fila.id);
  if (ids.length > 0) {
    await admin.from('registros_avance_partida').delete().in('partida_id', ids);
    await admin.from('metas_proceso_partida').delete().in('partida_id', ids);
  }
  await admin.from('cuentas_por_cobrar').delete().eq('orden_id', contexto.ordenId);
  await admin.from('sesiones_trabajo').delete().eq('orden_id', contexto.ordenId);
  await admin.from('programacion_areas').delete().eq('orden_id', contexto.ordenId);
  await admin.from('orden_eventos_cambio').delete().eq('orden_id', contexto.ordenId);
  await admin.from('ordenes_produccion').delete().eq('id', contexto.ordenId);

  const { data: archivosPropuesta } = await admin.from('archivos')
    .select('id, bucket, ruta_storage').eq('entidad', 'propuesta_revision').eq('entidad_id', contexto.revisionId);
  for (const archivo of archivosPropuesta ?? []) {
    await admin.storage.from(archivo.bucket).remove([archivo.ruta_storage]);
  }
  await admin.from('archivos').delete().eq('entidad', 'propuesta_revision').eq('entidad_id', contexto.revisionId);
  await admin.from('propuestas').delete().eq('rfq_id', contexto.rfqId);
  await admin.from('pipeline').delete().eq('id', contexto.rfqId);
  await admin.from('recursos_planeacion').delete().eq('id', contexto.recursoId);
  await admin.from('clientes').delete().eq('id', contexto.clienteId);
  await admin.from('logs').delete().in('usuario_id', [contexto.usuarioId, contexto.operadorId]);
  await admin.from('usuarios').delete().in('id', [contexto.usuarioId, contexto.operadorId]);
  await admin.auth.admin.deleteUser(contexto.operadorId);
  await admin.auth.admin.deleteUser(contexto.usuarioId);
}

const PNG_EVIDENCIA = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63fcffff3f030005fe02fea72d6b2a0000000049454e44ae426082',
  'hex',
);

test.describe('Entregas SII-B7 ola 2: folio NE, parciales, evidencia y firma', () => {
  test.skip(
    process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
    'Requiere E2E_HABILITAR_PRUEBAS_REMOTAS=si y credenciales del stack local.',
  );

  test('entrega parcial con firma digital → entrega total archiva y activa AR', async ({ page }) => {
    const contexto = await prepararContexto();
    const { admin } = contexto;
    try {
      await iniciarSesion(page, contexto.correo, contexto.contrasena);
      await page.goto('/entregas');
      await expect(porTestIdVisible(page, 'cola-entregas')).toBeVisible();

      // Cola de pendientes: la orden aparece con su folio SII.
      const filaPendiente = page.getByTestId(`fila-pendiente-${contexto.ordenFolioSii}`);
      await expect(filaPendiente).toBeVisible();
      await filaPendiente.getByTestId(`preparar-entrega-${contexto.ordenFolioSii}`).click();

      // Entrega parcial: 1 de 2 piezas.
      await expect(page.getByTestId('panel-preparar-entrega')).toBeVisible();
      await page.getByTestId('entrega-cantidad-0').fill('1');
      await page.getByTestId('recibido-por-entrega').fill('Recepción B7 E2E');
      await page.getByTestId('confirmar-registrar-entrega').click();
      await expect(page.getByTestId('entrega-mensaje')).toContainText('NE-');
      const { data: notaParcial } = await admin.from('notas_entrega')
        .select('id, folio, folio_sii, es_parcial, fecha_entrega').eq('orden_id', contexto.ordenId).single();
      expect(notaParcial?.es_parcial).toBe(true);
      expect(notaParcial?.folio_sii).toMatch(new RegExp(`^NE-${contexto.ordenFolioSii}-01$`));
      contexto.notaIds.push(notaParcial!.id);
      const { data: renglonParcial } = await admin.from('partidas_nota_entrega')
        .select('codigo_item, cantidad_entregada').eq('nota_entrega_id', notaParcial!.id).single();
      expect(renglonParcial).toMatchObject({ codigo_item: 'IT01', cantidad_entregada: 1 });

      // Detalle de la nota: renglones ITxx y captura de firma digital.
      await page.getByTestId('abrir-nota-entrega').click();
      await page.waitForURL((url) => url.pathname === `/entregas/${notaParcial!.id}`);
      await expect(page.getByTestId('detalle-entrega')).toBeVisible();
      await expect(page.getByTestId('detalle-folio')).toContainText(notaParcial!.folio_sii!);
      await expect(page.getByTestId('detalle-partes')).toContainText('Recepción B7 E2E');
      await expect(page.getByTestId('renglon-entrega-IT01')).toContainText('1');

      // Fecha de entrega editable (§7.1, corrección 2026-10-07): corregirla
      // y verificar la persistencia con CAS.
      const fechaNota = notaParcial!.fecha_entrega.slice(0, 10);
      await page.getByTestId('fecha-entrega-edicion').fill(fechaNota);
      await page.getByTestId('guardar-fecha-entrega').click();
      await expect(page.getByTestId('detalle-mensaje')).toContainText('Fecha de entrega actualizada');
      await expect.poll(async () => {
        const { data } = await admin.from('notas_entrega')
          .select('fecha_entrega').eq('id', notaParcial!.id).single();
        return data?.fecha_entrega.slice(0, 10) ?? null;
      }).toBe(fechaNota);

      const lienzo = page.getByTestId('firma-canvas');
      await lienzo.scrollIntoViewIfNeeded();
      const caja = await lienzo.boundingBox();
      if (!caja) throw new Error('Sin lienzo de firma');
      await page.mouse.move(caja.x + 40, caja.y + 90);
      await page.mouse.down();
      await page.mouse.move(caja.x + 160, caja.y + 60, { steps: 8 });
      await page.mouse.move(caja.x + 280, caja.y + 110, { steps: 8 });
      await page.mouse.up();
      await page.getByTestId('firma-adjuntar').click();
      await expect(page.getByTestId('evidencia-firma-1')).toBeVisible();
      await expect.poll(async () => {
        const { data } = await admin.from('archivos').select('version, clase')
          .eq('entidad', 'entrega').eq('entidad_id', notaParcial!.id).eq('clase', 'firma');
        return data?.map((fila) => fila.version) ?? [];
      }).toEqual([1]);

      // Firma escaneada subida dos veces (mismo nombre) genera versión 2 trazada.
      await page.getByTestId('clase-evidencia').selectOption('firma_escaneada');
      await page.getByTestId('archivo-evidencia').setInputFiles({
        name: 'firma-industrial.png', mimeType: 'image/png', buffer: PNG_EVIDENCIA,
      });
      await page.getByTestId('subir-evidencia-entrega').click();
      await expect(page.getByTestId('evidencia-firma_escaneada-1')).toBeVisible();
      await page.getByTestId('archivo-evidencia').setInputFiles({
        name: 'firma-industrial.png', mimeType: 'image/png', buffer: PNG_EVIDENCIA,
      });
      await page.getByTestId('subir-evidencia-entrega').click();
      await expect(page.getByTestId('evidencia-firma_escaneada-2')).toBeVisible();
      await expect.poll(async () => {
        const { data } = await admin.from('archivos')
          .select('version, vigente').eq('entidad', 'entrega').eq('entidad_id', notaParcial!.id)
          .eq('clase', 'firma_escaneada').order('version', { ascending: true });
        return data ?? [];
      }).toEqual([
        { version: 1, vigente: false },
        { version: 2, vigente: true },
      ]);

      // La evidencia es real: el objeto vive en Storage con los bytes capturados.
      const { data: escaneada } = await admin.from('archivos')
        .select('bucket, ruta_storage, mime, tamano_bytes')
        .eq('entidad', 'entrega').eq('entidad_id', notaParcial!.id)
        .eq('clase', 'firma_escaneada').eq('version', 2).single();
      expect(escaneada?.mime).toBe('image/png');
      expect(Number(escaneada?.tamano_bytes)).toBe(PNG_EVIDENCIA.byteLength);
      const descargaEscaneada = await admin.storage
        .from(escaneada!.bucket).download(escaneada!.ruta_storage);
      expect(descargaEscaneada.error).toBeNull();
      const bytesEscaneada = Buffer.from(await descargaEscaneada.data!.arrayBuffer());
      expect(bytesEscaneada.equals(PNG_EVIDENCIA)).toBe(true);

      const { data: firmaCanvas } = await admin.from('archivos')
        .select('bucket, ruta_storage, mime')
        .eq('entidad', 'entrega').eq('entidad_id', notaParcial!.id)
        .eq('clase', 'firma').eq('version', 1).single();
      expect(firmaCanvas?.mime).toBe('image/png');
      const descargaFirma = await admin.storage
        .from(firmaCanvas!.bucket).download(firmaCanvas!.ruta_storage);
      expect(descargaFirma.error).toBeNull();
      const bytesFirma = Buffer.from(await descargaFirma.data!.arrayBuffer());
      expect(bytesFirma.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(bytesFirma.byteLength).toBeGreaterThan(0);

      // Entrega total restante: segunda nota NE-...-02, completa.
      await page.goto('/entregas');
      await page.getByTestId(`fila-pendiente-${contexto.ordenFolioSii}`)
        .getByTestId(`preparar-entrega-${contexto.ordenFolioSii}`).click();
      await expect(page.getByTestId('panel-preparar-entrega')).toBeVisible();
      await page.getByTestId('entrega-cantidad-0').fill('1');
      await page.getByTestId('recibido-por-entrega').fill('Recepción B7 E2E final');
      await page.getByTestId('confirmar-registrar-entrega').click();
      await expect(page.getByTestId('entrega-mensaje')).toContainText('NE-');
      await expect.poll(async () => {
        const { data } = await admin.from('notas_entrega')
          .select('folio_sii, es_parcial').eq('orden_id', contexto.ordenId)
          .order('creado_en', { ascending: false }).limit(1).single();
        return data ?? null;
      }).not.toBeNull();
      const { data: notaFinal } = await admin.from('notas_entrega')
        .select('id, folio_sii, es_parcial').eq('orden_id', contexto.ordenId)
        .order('creado_en', { ascending: false }).limit(1).single();
      contexto.notaIds.push(notaFinal!.id);
      expect(notaFinal?.es_parcial).toBe(false);
      expect(notaFinal?.folio_sii).toMatch(new RegExp(`^NE-${contexto.ordenFolioSii}-02$`));

      // Regresión de entrega total: archivo de la orden y activación de la AR.
      await expect.poll(async () => {
        const { data } = await admin.from('ordenes_produccion')
          .select('archivada_en').eq('id', contexto.ordenId).single();
        return data?.archivada_en ?? null;
      }).not.toBeNull();
      const { data: cuenta } = await admin.from('cuentas_por_cobrar')
        .select('cobrable_desde, estado').eq('orden_id', contexto.ordenId).maybeSingle();
      if (cuenta) {
        expect(cuenta.cobrable_desde).not.toBeNull();
      }

      // Capturas 1440/768 × claro/oscuro de la cola y del detalle.
      mkdirSync('test-results/evidencia/entregas-flujo/visual', { recursive: true });
      for (const [nombre, ancho, alto, ruta] of [
        ['cola-escritorio', 1440, 900, '/entregas'],
        ['cola-tableta', 768, 1024, '/entregas'],
        ['detalle-escritorio', 1440, 900, `/entregas/${notaParcial!.id}`],
        ['detalle-tableta', 768, 1024, `/entregas/${notaParcial!.id}`],
      ] as const) {
        await page.goto(ruta);
        await expect(
          page.getByTestId(nombre.startsWith('cola') ? 'cola-entregas' : 'detalle-entrega'),
        ).toBeVisible();
        await page.setViewportSize({ width: ancho, height: alto });
        for (const tema of ['claro', 'oscuro'] as const) {
          await page.locator('html').evaluate(
            (elemento, oscuro) => elemento.classList.toggle('dark', oscuro), tema === 'oscuro',
          );
          await page.screenshot({
            path: `test-results/evidencia/entregas-flujo/visual/entregas-${nombre}-${tema}.png`,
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

  test('cliente a crédito sin días: avisa y bloquea la entrega que completa la orden', async ({ page }) => {
    const contexto = await prepararContexto();
    try {
      // La orden nace de contado; se marca el cliente como crédito sin días,
      // que es el estado que el trigger de archivo rechaza al entregar todo.
      const { error } = await contexto.admin.from('clientes').update({
        condiciones_pago: 'credito',
        credito_habilitado: false,
        dias_credito: null,
      }).eq('id', contexto.clienteId);
      expect(error).toBeNull();

      await iniciarSesion(page, contexto.correo, contexto.contrasena);
      await page.goto('/entregas');
      const filaPendiente = page.getByTestId(`fila-pendiente-${contexto.ordenFolioSii}`);
      await expect(filaPendiente).toBeVisible();
      await filaPendiente.getByTestId(`preparar-entrega-${contexto.ordenFolioSii}`).click();

      const aviso = page.getByTestId('entrega-aviso-credito');
      await expect(aviso).toBeVisible();
      await expect(aviso).toContainText('Ir a Clientes');

      // Capturar las 2 piezas completaría la orden: el botón queda bloqueado.
      await page.getByTestId('entrega-cantidad-0').fill('2');
      await expect(page.getByTestId('confirmar-registrar-entrega')).toBeDisabled();
      await expect(aviso).toContainText('no se puede registrar');
    } finally {
      await limpiarContexto(contexto);
    }
  });

  test('anula una nota parcial con motivo y bloquea la anulación tras la cobranza', async ({ page }) => {
    const contexto = await prepararContexto();
    const { admin } = contexto;
    try {
      await iniciarSesion(page, contexto.correo, contexto.contrasena);
      await page.goto('/entregas');
      await expect(porTestIdVisible(page, 'cola-entregas')).toBeVisible();

      // Entrega parcial de 1 de 2 piezas.
      const filaPendiente = page.getByTestId(`fila-pendiente-${contexto.ordenFolioSii}`);
      await expect(filaPendiente).toBeVisible();
      await filaPendiente.getByTestId(`preparar-entrega-${contexto.ordenFolioSii}`).click();
      await expect(page.getByTestId('panel-preparar-entrega')).toBeVisible();
      await page.getByTestId('entrega-cantidad-0').fill('1');
      await page.getByTestId('recibido-por-entrega').fill('Recepción anulación E2E');
      await page.getByTestId('confirmar-registrar-entrega').click();
      await expect(page.getByTestId('entrega-mensaje')).toContainText('NE-');

      const { data: notaParcial } = await admin.from('notas_entrega')
        .select('id, folio_sii, estado, es_parcial').eq('orden_id', contexto.ordenId).single();
      expect(notaParcial?.es_parcial).toBe(true);
      expect(notaParcial?.estado).toBe('VIGENTE');
      contexto.notaIds.push(notaParcial!.id);

      // La anulación es lógica: el documento conserva sus renglones originales.
      const { data: renglonesAntes } = await admin.from('partidas_nota_entrega')
        .select('partida_id, cantidad_entregada').eq('nota_entrega_id', notaParcial!.id);
      expect(renglonesAntes).toHaveLength(1);
      expect(Number(renglonesAntes![0].cantidad_entregada)).toBe(1);

      // El motivo es obligatorio: sin él la nota no cambia de estado.
      await page.goto(`/entregas/${notaParcial!.id}`);
      await expect(page.getByTestId('detalle-entrega')).toBeVisible();
      await page.getByTestId('abrir-anulacion-nota').click();
      await expect(page.getByRole('dialog', { name: /Anular nota/ })).toBeVisible();
      await page.getByTestId('confirmar-anulacion-nota').click();
      await expect(page.getByTestId('detalle-error')).toContainText('al menos 3 caracteres');
      await expect.poll(async () => {
        const { data } = await admin.from('notas_entrega').select('estado').eq('id', notaParcial!.id).single();
        return data?.estado ?? null;
      }).toBe('VIGENTE');

      // Con motivo: la nota queda ANULADA, conserva folio y deja traza auditable.
      const motivo = 'Nota emitida por duplicado; se corrige con una nueva entrega.';
      await page.getByTestId('motivo-anulacion-nota').fill(motivo);
      await page.getByTestId('confirmar-anulacion-nota').click();
      await expect(page.getByTestId('detalle-mensaje')).toContainText('Nota anulada. El documento se conserva con su historial.');
      await expect(page.getByTestId('detalle-estado-anulada')).toContainText('ANULADA');
      await expect(page.getByTestId('detalle-motivo-anulacion')).toContainText('por duplicado');
      await expect(page.getByTestId('detalle-folio')).toContainText(notaParcial!.folio_sii!);
      await expect(page.getByTestId('abrir-anulacion-nota')).toHaveCount(0);

      const { data: anulada } = await admin.from('notas_entrega')
        .select('estado, motivo_anulacion, anulada_por, anulada_en, folio_sii')
        .eq('id', notaParcial!.id).single();
      expect(anulada).toMatchObject({
        estado: 'ANULADA', motivo_anulacion: motivo, anulada_por: contexto.usuarioId,
      });
      expect(anulada?.anulada_en).not.toBeNull();
      expect(anulada?.folio_sii).toBe(notaParcial?.folio_sii);

      // Anular no borra renglones: el documento se conserva con su historial.
      const { data: renglonesDespues } = await admin.from('partidas_nota_entrega')
        .select('partida_id, cantidad_entregada').eq('nota_entrega_id', notaParcial!.id);
      expect(renglonesDespues).toEqual(renglonesAntes);

      const { data: evento } = await admin.from('orden_eventos_cambio')
        .select('tipo, motivo, detalle')
        .eq('orden_id', contexto.ordenId).eq('tipo', 'orden_nota_anulada').single();
      expect(evento?.motivo).toBe(motivo);
      expect((evento?.detalle as { folio_sii?: string } | null)?.folio_sii).toBe(notaParcial?.folio_sii);

      // La anulación no toca producción ni la CxC: no hay cobranza activa.
      const { data: ordenTrasAnular } = await admin.from('ordenes_produccion')
        .select('estado_sii, archivada_en').eq('id', contexto.ordenId).single();
      expect(ordenTrasAnular?.estado_sii).toBe('PRODUCCION_COMPLETADA');
      expect(ordenTrasAnular?.archivada_en).toBeNull();
      const { data: cuentaAntes } = await admin.from('cuentas_por_cobrar')
        .select('cobrable_desde, saldo_pendiente, monto_total').eq('orden_id', contexto.ordenId).maybeSingle();
      if (cuentaAntes) {
        expect(cuentaAntes.cobrable_desde).toBeNull();
        expect(Number(cuentaAntes.saldo_pendiente)).toBeCloseTo(Number(cuentaAntes.monto_total), 4);
      }

      // Las piezas vuelven a pendientes: entrega total restante de 2 piezas.
      await page.goto('/entregas');
      await page.getByTestId(`fila-pendiente-${contexto.ordenFolioSii}`)
        .getByTestId(`preparar-entrega-${contexto.ordenFolioSii}`).click();
      await expect(page.getByTestId('panel-preparar-entrega')).toBeVisible();
      await page.getByTestId('entrega-cantidad-0').fill('2');
      await page.getByTestId('recibido-por-entrega').fill('Recepción final E2E');
      await page.getByTestId('confirmar-registrar-entrega').click();
      await expect(page.getByTestId('entrega-mensaje')).toContainText('NE-');

      const { data: notaTotal } = await admin.from('notas_entrega')
        .select('id, folio_sii, es_parcial').eq('orden_id', contexto.ordenId)
        .eq('estado', 'VIGENTE').single();
      contexto.notaIds.push(notaTotal!.id);
      expect(notaTotal?.es_parcial).toBe(false);

      // Con la orden entregada, Finanzas activa la CxC (el fixture no crea la
      // cuenta al aprobar). Desde ese momento la nota ya no se puede anular.
      const { data: cuentaExistente } = await admin.from('cuentas_por_cobrar')
        .select('id').eq('orden_id', contexto.ordenId).maybeSingle();
      // El monto es ilustrativo: el RPC de anulación solo mira `cobrable_desde`
      // y los movimientos de cobranza, no el importe de la cuenta.
      const montoCxc = 1160;
      const cobrable = {
        cobrable_desde: new Date().toISOString(),
        fecha_vencimiento: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        monto_total: montoCxc,
        saldo_pendiente: montoCxc,
        estado: 'pendiente' as const,
      };
      if (cuentaExistente) {
        const { error: errorCuenta } = await admin.from('cuentas_por_cobrar')
          .update(cobrable).eq('id', cuentaExistente.id);
        if (errorCuenta) throw new Error(`No se pudo activar la CxC E2E: ${errorCuenta.message}`);
      } else {
        const { error: errorCuenta } = await admin.from('cuentas_por_cobrar').insert({
          orden_id: contexto.ordenId, cliente_id: contexto.clienteId,
          moneda: 'MXN', tipo_cambio_origen: 1, ...cobrable,
        });
        if (errorCuenta) throw new Error(`No se pudo crear la CxC E2E: ${errorCuenta.message}`);
      }
      await expect.poll(async () => {
        const { data } = await admin.from('cuentas_por_cobrar')
          .select('cobrable_desde').eq('orden_id', contexto.ordenId).maybeSingle();
        return data?.cobrable_desde ?? null;
      }).not.toBeNull();

      // Con la CxC activa la anulación se bloquea y la nota sigue VIGENTE.
      await page.goto(`/entregas/${notaTotal!.id}`);
      await page.getByTestId('abrir-anulacion-nota').click();
      await page.getByTestId('motivo-anulacion-nota').fill('Intento de anulación con cobranza activa');
      await page.getByTestId('confirmar-anulacion-nota').click();
      await expect(page.getByTestId('detalle-error')).toContainText('movimientos de cobranza');
      await expect(page.getByTestId('detalle-estado-anulada')).toHaveCount(0);
      await expect.poll(async () => {
        const { data } = await admin.from('notas_entrega').select('estado').eq('id', notaTotal!.id).single();
        return data?.estado ?? null;
      }).toBe('VIGENTE');
    } finally {
      await limpiarContexto(contexto);
    }
  });
});
