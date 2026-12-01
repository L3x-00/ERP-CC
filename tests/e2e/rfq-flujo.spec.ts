import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Page } from './utilidades/prueba';
import type { Database } from '@/compartido/tipos/supabase';

// playwright.config.ts exige URL de loopback antes de importar esta prueba.
const correoAdmin = process.env.E2E_CONFIGURACION_ADMIN_EMAIL;
const contrasenaAdmin = process.env.E2E_CONFIGURACION_ADMIN_PASSWORD;
const carpetaVisual = 'test-results/evidencia/rfq-flujo/visual';

function clienteAdmin(): SupabaseClient<Database> {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function iniciarSesion(page: Page): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(correoAdmin!);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(contrasenaAdmin!);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => ['/dashboard', '/tablero'].includes(url.pathname));
}

type ContextoRfq = {
  admin: SupabaseClient<Database>;
  sufijo: string;
  empresa: string;
  clienteId: string;
  contactoId: string;
  materialId: string;
  espesorId: string;
  procesoId: string;
  procesoCodigo: string;
  procesoNombre: string;
  materialNombre: string;
  rfqId?: string;
};

async function prepararContexto(): Promise<ContextoRfq> {
  const admin = clienteAdmin();
  const sufijo = randomUUID().slice(0, 8).toUpperCase();

  const empresa = `QA RFQ Flujo ${sufijo}`;
  const cliente = await admin
    .from('clientes')
    .insert({
      razon_social: empresa,
      nombre_comercial: `RFQ Flujo ${sufijo}`,
      estado: 'activo',
    })
    .select('id')
    .single();
  if (cliente.error || !cliente.data) throw new Error(cliente.error?.message ?? 'Sin cliente');

  const contacto = await admin
    .from('contactos_cliente')
    .insert({
      cliente_id: cliente.data.id,
      nombre: `Contacto RFQ ${sufijo}`,
      es_principal: true,
      activo: true,
    })
    .select('id')
    .single();
  if (contacto.error || !contacto.data) throw new Error(contacto.error?.message ?? 'Sin contacto');

  const materialNombre = `Material E2E ${sufijo}`;
  const material = await admin
    .from('catalogo_materiales')
    .insert({ codigo: `E2E_${sufijo}`, nombre: materialNombre, activo: true })
    .select('id')
    .single();
  if (material.error || !material.data) throw new Error(material.error?.message ?? 'Sin material');

  const espesor = await admin
    .from('catalogo_espesores')
    .insert({ material_id: material.data.id, etiqueta: '5 mm', espesor_mm: 5, activo: true })
    .select('id')
    .single();
  if (espesor.error || !espesor.data) throw new Error(espesor.error?.message ?? 'Sin espesor');

  const procesoCodigo = `E2E_${sufijo.slice(0, 6)}`;
  const procesoNombre = `Proceso E2E ${sufijo}`;
  const proceso = await admin
    .from('catalogo_procesos')
    .insert({
      codigo: procesoCodigo,
      nombre: procesoNombre,
      prefijo_corrida: 'QAR',
      requiere_archivo_tecnico: true,
      activo: true,
    })
    .select('id')
    .single();
  if (proceso.error || !proceso.data) throw new Error(proceso.error?.message ?? 'Sin proceso');

  return {
    admin,
    sufijo,
    empresa,
    clienteId: cliente.data.id,
    contactoId: contacto.data.id,
    materialId: material.data.id,
    espesorId: espesor.data.id,
    procesoId: proceso.data.id,
    procesoCodigo,
    procesoNombre,
    materialNombre,
  };
}

async function limpiarContexto(contexto: ContextoRfq): Promise<void> {
  const { admin, rfqId } = contexto;
  if (rfqId) {
    const { data: items } = await admin.from('rfq_items').select('id').eq('rfq_id', rfqId);
    // La subida directa (H-B1-29) anida `<entidad>/<id>/<usuario>/<archivo>`: se recorren subcarpetas.
    const pendientes = [`rfq/${rfqId}`, ...(items ?? []).map((item) => `rfq_item/${item.id}`)];
    while (pendientes.length > 0) {
      const carpeta = pendientes.pop()!;
      const { data: objetos } = await admin.storage.from('adjuntos-cotizacion').list(carpeta, { limit: 100 });
      for (const objeto of objetos ?? []) {
        if (objeto.id === null) pendientes.push(`${carpeta}/${objeto.name}`);
      }
      const rutas = (objetos ?? []).filter((objeto) => objeto.id !== null).map((objeto) => `${carpeta}/${objeto.name}`);
      if (rutas.length > 0) await admin.storage.from('adjuntos-cotizacion').remove(rutas);
    }
    await admin.from('archivos').delete().eq('entidad', 'rfq').eq('entidad_id', rfqId);
    if (items && items.length > 0) {
      await admin.from('archivos').delete().eq('entidad', 'rfq_item').in('entidad_id', items.map((item) => item.id));
    }
    await admin.from('pipeline').delete().eq('id', rfqId);
  }
  // Los catálogos no se borran (trigger `catalogo_sin_borrado`): las fixtures se desactivan.
  await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_procesos').eq('entidad_id', contexto.procesoId);
  await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_espesores').eq('entidad_id', contexto.espesorId);
  await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_materiales').eq('entidad_id', contexto.materialId);
  await admin.from('catalogo_espesores').update({ activo: false }).eq('id', contexto.espesorId);
  await admin.from('catalogo_procesos').update({ activo: false }).eq('id', contexto.procesoId);
  await admin.from('catalogo_materiales').update({ activo: false }).eq('id', contexto.materialId);
  await admin.from('contactos_cliente').delete().eq('id', contexto.contactoId);
  await admin.from('clientes').delete().eq('id', contexto.clienteId);
}

/** Llena el modal "Nuevo RFQ", finaliza con la próxima acción y abre la ficha. */
async function completarAlta(page: Page, contexto: ContextoRfq): Promise<string> {
  const { admin, empresa } = contexto;
  // Obs. cliente 2026-10-13: nombre y teléfono del contacto son obligatorios.
  await page.getByLabel('Nombre del contacto').fill('Contacto QA');
  await expect(page.getByRole('button', { name: 'Continuar con ítems' })).toBeDisabled();
  await page.getByLabel('Teléfono', { exact: true }).fill('664 111 2233');
  await page.getByLabel('Empresa', { exact: true }).fill(empresa);
  await page.getByLabel('Cliente (opcional)', { exact: true }).fill(empresa);
  await page.getByRole('button', { name: new RegExp(empresa) }).first().click();
  await expect(page.getByLabel('Fecha de registro')).toBeDisabled();
  await expect(page.locator('#prospecto-responsable')).toBeDisabled();
  await page.getByLabel('Canal', { exact: true }).selectOption('CORREO');
  await page.getByLabel('Descripción', { exact: true }).fill(`Alta modal ${contexto.sufijo}`);
  // Obs. cliente 2026-10-21: sin fecha pedida se captura un plazo comercial en
  // texto libre; la fecha requerida no se inventa y la compromiso queda pendiente.
  await page.getByLabel(/Plazo comercial/).fill('Fabricación 5-7 días');
  await page.getByRole('button', { name: 'Continuar con ítems' }).click();

  // El asistente sigue en el mismo modal: ítems y archivos sin cambiar de pantalla.
  await expect(page.getByTestId('alta-rfq-items')).toBeVisible();
  const rfqCreado = await admin.from('pipeline').select('id').eq('empresa', empresa).single();
  if (rfqCreado.error || !rfqCreado.data) {
    throw new Error(rfqCreado.error?.message ?? 'RFQ no creado');
  }
  contexto.rfqId = rfqCreado.data.id;

  // Sin ítem activo no se avanza; el estado vacío avisa qué falta.
  await expect(page.getByRole('button', { name: 'Continuar con archivos' })).toBeDisabled();
  await expect(page.getByTestId('alta-rfq-items-requerido')).toBeVisible();
  await agregarItem(page, contexto, 'Pieza E2E', '3');
  await expect(page.getByTestId('tabla-items-rfq')).toContainText('IT01');
  await expect(page.getByTestId('alta-rfq-items-requerido')).toBeHidden();

  await page.getByRole('button', { name: 'Continuar con archivos' }).click();
  await expect(page.getByTestId('alta-rfq-archivos')).toBeVisible();

  // Sin archivo no se finaliza. La clase OTROS no cuenta como archivo técnico:
  // el gate LISTO del flujo sigue pidiéndolo más adelante.
  await expect(page.getByRole('button', { name: 'Finalizar captura' })).toBeDisabled();
  await expect(page.getByTestId('archivo-rfq-requerido')).toBeVisible();
  await page.getByLabel('Tipo').selectOption('OTROS');
  await page.getByLabel('Archivo').setInputFiles({
    name: 'referencia-alta-e2e.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('pieza,cantidad\nPieza E2E,3\n'),
  });
  await page.getByRole('button', { name: 'Subir archivo' }).click();
  await expect(page.getByTestId('panel-archivos-rfq')).toContainText('referencia-alta-e2e.csv');
  await expect(page.getByTestId('archivo-rfq-requerido')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Finalizar captura' })).toBeEnabled();

  // «Finalizar captura» muestra el resumen ya capturado y sólo pide la
  // próxima acción. El responsable queda asociado al creador del RFQ.
  await page.getByRole('button', { name: 'Finalizar captura' }).click();
  const dialogo = page.getByTestId('dialogo-finalizar-captura');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByRole('region', { name: 'Resumen del RFQ' })).toContainText(
    `Alta modal ${contexto.sufijo}`,
  );
  await dialogo.getByLabel('Acción a seguir', { exact: true }).selectOption({ index: 1 });
  await dialogo
    .getByLabel('Fecha de la acción')
    .fill(new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10));
  if (process.env.E2E_CAPTURAR_VISUAL === '1') {
    for (const [nombre, ancho, alto] of [
      ['movil', 320, 800],
      ['escritorio', 1440, 900],
    ] as const) {
      await page.setViewportSize({ width: ancho, height: alto });
      for (const tema of ['claro', 'oscuro'] as const) {
        await page.locator('html').evaluate((nodo, oscuro) => nodo.classList.toggle('dark', oscuro), tema === 'oscuro');
        await page.screenshot({
          path: `${carpetaVisual}/rfq-finalizar-captura-${nombre}-${tema}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
  }
  await dialogo.getByRole('button', { name: 'Guardar y finalizar' }).click();
  await expect(dialogo).toBeHidden();

  // El seguimiento quedó persistido y el responsable único alimentó ambos campos.
  const rfq = await admin
    .from('pipeline')
    .select('id, canal, descripcion_general, fecha_solicitud, fecha_requerida, plazo_comercial, responsable_id, proxima_accion_codigo, fecha_proxima_accion, responsable_proxima_accion_id')
    .eq('empresa', empresa)
    .single();
  if (rfq.error || !rfq.data) throw new Error(rfq.error?.message ?? 'RFQ no persistido');
  expect(rfq.data.canal).toBe('CORREO');
  expect(rfq.data.plazo_comercial).toBe('Fabricación 5-7 días');
  expect(rfq.data.fecha_requerida).toBeNull();
  expect(rfq.data.descripcion_general).toBe(`Alta modal ${contexto.sufijo}`);
  expect(rfq.data.fecha_solicitud).toBeTruthy();
  expect(rfq.data.responsable_id).toBeTruthy();
  expect(rfq.data.proxima_accion_codigo).toBeTruthy();
  expect(rfq.data.fecha_proxima_accion).toBeTruthy();
  expect(rfq.data.responsable_proxima_accion_id).toBe(rfq.data.responsable_id);
  contexto.rfqId = rfq.data.id;

  // Obs. cliente 2026-10-13: abrir el RFQ recién creado desde la cola es una
  // navegación en cliente (la caché del alta sigue viva). El Resumen debe mostrar
  // lo guardado en «Finalizar captura», no el RFQ leído antes de ese modal.
  await page
    .getByRole('row', { name: new RegExp(empresa) })
    .getByRole('link', { name: 'Continuar captura' })
    .click();
  await page.getByRole('tab', { name: 'Resumen' }).click();
  await expect(page.getByTestId('rfq-descripcion')).toContainText(`Alta modal ${contexto.sufijo}`);
  await expect(page.getByTestId('rfq-datos-generales')).toContainText('Correo');
  await expect(page.getByTestId('rfq-datos-generales')).toContainText('Fabricación 5-7 días');
  await expect(page.getByTestId('rfq-datos-generales')).toContainText('Se confirma al aceptar la propuesta');
  await expect(page.getByTestId('rfq-datos-generales').locator('[data-faltante="si"]')).toHaveCount(0);
  await expect(page.getByTestId('rfq-proxima-accion').locator('[data-faltante="si"]')).toHaveCount(0);

  // La ficha del MISMO RFQ continúa la captura (DC-03), sin crear otro folio.
  await page.goto(`/rfq?rfq=${rfq.data.id}&continuar=1`);
  await expect(page.getByTestId('ficha-rfq')).toContainText('Incompleto');
  return rfq.data.id;
}

/** Agrega un ítem con material, espesor y la operación de la fixture. */
async function agregarItem(page: Page, contexto: ContextoRfq, descripcion: string, cantidad: string): Promise<void> {
  await page.getByRole('button', { name: 'Agregar ítem' }).click();
  await page.getByLabel('Descripción', { exact: true }).fill(descripcion);
  await page.getByLabel('Cantidad').fill(cantidad);
  await page.getByLabel('Material').selectOption({ label: contexto.materialNombre });
  await page.getByLabel('Espesor').selectOption({ label: '5 mm' });
  await page.getByLabel(contexto.procesoNombre).check();
  await page.getByRole('button', { name: 'Guardar ítem' }).click();
}

/**
 * Regresa de la ficha a la cola con la navegación del menú lateral (cliente, sin
 * recarga completa): la cola se monta de nuevo y debe volver a validar.
 */
async function volverALaCola(page: Page): Promise<void> {
  await page.locator('a[href="/rfq"]').first().click();
  await expect(page.getByTestId('cola-rfq')).toBeVisible();
}

test.describe.serial('SII-B3 ola 2 — flujo RFQ por UI', () => {
  test('crear RFQ, ítems con espesor y operaciones, archivo, gate LISTO y ITxx sin reutilizar', async ({ page }) => {
    test.skip(!correoAdmin || !contrasenaAdmin, 'Requiere administrador del stack local');
    const contexto = await prepararContexto();
    const { admin, sufijo } = contexto;

    try {
      await iniciarSesion(page);
      await page.goto('/rfq');
      await expect(page.getByTestId('cola-rfq')).toBeVisible();

      // 1. Alta del RFQ desde la cola.
      await page.getByRole('button', { name: 'Nuevo RFQ' }).click();
      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        for (const [nombre, ancho, alto] of [
          ['movil', 320, 800],
          ['tablet', 768, 900],
          ['escritorio', 1440, 900],
        ] as const) {
          await page.setViewportSize({ width: ancho, height: alto });
          for (const tema of ['claro', 'oscuro'] as const) {
            await page.locator('html').evaluate((nodo, oscuro) => nodo.classList.toggle('dark', oscuro), tema === 'oscuro');
            await page.screenshot({
              path: `${carpetaVisual}/rfq-alta-${nombre}-${tema}.png`,
              fullPage: true,
              animations: 'disabled',
            });
          }
        }
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
      }
      const rfqId = await completarAlta(page, contexto);
      const ficha = page.getByTestId('ficha-rfq');

      // 2. Ítems: material con espesor dependiente y operaciones del catálogo.
      await ficha.getByRole('tab', { name: 'Ítems' }).click();
      await expect(page.getByTestId('tabla-items-rfq')).toContainText('IT01');
      await page.getByRole('button', { name: 'Agregar ítem' }).click();
      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        const dialogoItem = page.getByRole('dialog', { name: 'Nuevo ítem' });
        for (const [nombre, ancho, alto] of [
          ['movil', 320, 800],
          ['escritorio', 1440, 900],
        ] as const) {
          await page.setViewportSize({ width: ancho, height: alto });
          for (const tema of ['claro', 'oscuro'] as const) {
            await page.locator('html').evaluate((nodo, oscuro) => nodo.classList.toggle('dark', oscuro), tema === 'oscuro');
            await dialogoItem.screenshot({
              path: `${carpetaVisual}/rfq-item-espesor-${nombre}-${tema}.png`,
              animations: 'disabled',
            });
          }
        }
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
      }
      // IT01 «Pieza E2E» (material, espesor y operación) se creó en el alta.
      await page.getByLabel('Descripción', { exact: true }).fill('Pieza cancelada E2E');
      await page.getByLabel('Cantidad').fill('1');
      await page.getByRole('button', { name: 'Guardar ítem' }).click();
      await expect(page.getByTestId('tabla-items-rfq')).toContainText('IT02');

      const filaIt02 = page.getByRole('row', { name: /IT02/ });
      await filaIt02.getByRole('button', { name: 'Cancelar' }).click();
      await page.getByLabel('Motivo (opcional)').fill('pieza duplicada');
      await page.getByRole('button', { name: 'Confirmar cancelación' }).click();
      await expect(page.getByRole('row', { name: /IT02/ })).toContainText('Cancelado');

      await agregarItem(page, contexto, 'Pieza siguiente E2E', '2');
      // IT02 cancelado no se reutiliza: el siguiente código es IT03.
      await expect(page.getByRole('row', { name: /IT03/ })).toBeVisible();
      await expect(page.getByRole('row', { name: /IT03/ })).toContainText('Pieza siguiente E2E');

      // 3. Gate LISTO incompleto: faltantes visibles.
      await page.getByRole('button', { name: 'Marcar listo' }).click();
      const validacion = page.getByTestId('validacion-listo');
      await expect(validacion).toContainText('Faltan requisitos');
      await expect(validacion).toContainText('archivo técnico');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

      // 3b. Coherencia con la cola (captura incompleta): faltan el archivo técnico y
      // el Resumen, así que la MISMA fila sigue «Incompleto» y nunca «Listo para validar».
      await volverALaCola(page);
      const filaCola = page.getByRole('row', { name: new RegExp(contexto.empresa) });
      const indicadorCola = filaCola.getByTestId('indicador-estado-rfq');
      await expect(indicadorCola).toBeVisible();
      await page.waitForLoadState('networkidle');
      const folioCola = (await filaCola.locator('td').first().innerText()).trim();
      expect(folioCola).not.toBe('');
      await expect(indicadorCola).toHaveAttribute('data-estado-rfq', 'INCOMPLETE');
      await expect(indicadorCola).toHaveAttribute('data-captura', 'incompleta');
      await expect(indicadorCola).toContainText('Incompleto');
      await expect(filaCola).not.toContainText('Listo para validar');
      await filaCola.getByRole('link', { name: 'Continuar captura' }).click();
      await expect(ficha).toContainText('Incompleto');

      // 4. Completar Resumen (general + seguimiento).
      await ficha.getByRole('tab', { name: 'Resumen' }).click();
      await page.getByRole('button', { name: 'Editar resumen' }).click();
      await page.getByLabel('Canal').selectOption('OTRO');
      await page.getByLabel('Detalle del canal Otro').fill(`Feria industrial ${sufijo}`);
      await page.getByLabel('Fecha de solicitud').fill('2026-10-05');
      await page.getByLabel('Descripción general').fill(`Solicitud E2E ${sufijo}`);
      await page.getByLabel('Contacto del cliente').selectOption({ label: `Contacto RFQ ${sufijo}` });
      const selectoresResponsable = page.getByLabel('Responsable', { exact: true });
      const valorResponsableGeneral = await selectoresResponsable.locator('option').nth(1).getAttribute('value');
      await selectoresResponsable.selectOption(valorResponsableGeneral!);
      await page.getByLabel('Acción', { exact: true }).selectOption('FOLLOW_UP');
      // C2.2 rechaza fechas pasadas: la próxima acción va una semana adelante.
      await page.getByLabel('Fecha', { exact: true }).fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
      const responsables = page.getByLabel('Responsable de la acción');
      const opcionesResponsable = await responsables.locator('option').all();
      const valorResponsable = await opcionesResponsable[1]?.getAttribute('value');
      await responsables.selectOption(valorResponsable!);
      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        for (const [nombre, ancho, alto] of [
          ['movil', 320, 900],
          ['escritorio', 1440, 900],
        ] as const) {
          await page.setViewportSize({ width: ancho, height: alto });
          for (const tema of ['claro', 'oscuro'] as const) {
            await page.locator('html').evaluate(
              (nodo, oscuro) => nodo.classList.toggle('dark', oscuro),
              tema === 'oscuro',
            );
            await page.evaluate(() => {
              (document.activeElement as HTMLElement | null)?.blur();
              window.scrollTo(0, 0);
            });
            await page.screenshot({
              path: `${carpetaVisual}/rfq-canal-otro-${nombre}-${tema}.png`,
              fullPage: true,
              animations: 'disabled',
            });
          }
        }
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
      }
      const exitoResumen = page.getByText('Datos guardados.');
      // Un re-render de Realtime puede perder el clic: reintenta una vez y
      // expón el error real de la acción si el guardado fue rechazado. El
      // resumen puede volver al modo lectura antes de que la prueba observe el
      // botón, así que el estado de éxito se comprueba primero.
      for (let intento = 0; intento < 2; intento += 1) {
        if (await exitoResumen.isVisible()) break;
        const botonGuardar = page.getByRole('button', { name: 'Guardar datos' });
        if ((await botonGuardar.count()) === 0) {
          await expect(exitoResumen).toBeVisible({ timeout: 10_000 });
          break;
        }
        if (await botonGuardar.isEnabled()) await botonGuardar.click();
        try {
          await expect(exitoResumen).toBeVisible({ timeout: 10_000 });
          break;
        } catch (error) {
          const alerta = page.getByRole('alert');
          if ((await alerta.count()) > 0) {
            throw new Error(
              `El guardado del Resumen falló: ${(await alerta.first().innerText()).trim()}`,
            );
          }
          if (intento === 1) throw error;
        }
      }

      const canalGuardado = await admin
        .from('pipeline')
        .select('canal, canal_detalle')
        .eq('id', rfqId)
        .single();
      expect(canalGuardado.error).toBeNull();
      expect(canalGuardado.data).toMatchObject({
        canal: 'OTRO',
        canal_detalle: `Feria industrial ${sufijo}`,
      });

      const propuestasTrasEditar = await admin
        .from('propuestas')
        .select('id', { count: 'exact', head: true })
        .eq('rfq_id', rfqId);
      expect(propuestasTrasEditar.error).toBeNull();
      expect(propuestasTrasEditar.count).toBe(0);

      // 5. Archivo técnico general de 2 MiB: supera el límite de 1 MiB de las
      // Server Actions, así que prueba la subida directa a Storage (H-B1-29).
      await ficha.getByRole('tab', { name: 'Archivos' }).click();
      await page.getByLabel('Tipo').selectOption('DIBUJO');
      await page.getByLabel('Archivo').setInputFiles({
        name: 'plano-e2e.dxf',
        mimeType: 'application/octet-stream',
        buffer: Buffer.alloc(2 * 1024 * 1024, '0\n'),
      });
      await page.getByRole('button', { name: 'Subir archivo' }).click();
      await expect(page.getByTestId('panel-archivos-rfq')).toContainText('plano-e2e.dxf');
      // El nombre en el selector aparece al elegirlo, no al terminar la subida:
      // espera la fila persistida antes de reemplazarlo con la segunda versión.
      await expect
        .poll(async () => {
          const { count } = await admin
            .from('archivos')
            .select('id', { count: 'exact', head: true })
            .eq('entidad', 'rfq')
            .eq('entidad_id', rfqId)
            .eq('nombre_original', 'plano-e2e.dxf');
          return count ?? 0;
        })
        .toBe(1);

      // C2.3: repetir el mismo nombre crea otra versión sin borrar la anterior.
      await page.getByLabel('Archivo').setInputFiles({
        name: 'plano-e2e.dxf',
        mimeType: 'application/octet-stream',
        buffer: Buffer.alloc(2 * 1024 * 1024 + 64, '1\n'),
      });
      await page.getByRole('button', { name: 'Subir archivo' }).click();
      const panelArchivos = page.getByTestId('panel-archivos-rfq');
      await expect(panelArchivos.getByRole('button', { name: 'Ver versiones (1)' })).toBeVisible();

      const versionesArchivo = await admin
        .from('archivos')
        .select('id, version, vigente')
        .eq('entidad', 'rfq')
        .eq('entidad_id', rfqId)
        .eq('nombre_original', 'plano-e2e.dxf')
        .order('version', { ascending: false });
      expect(versionesArchivo.error).toBeNull();
      expect(versionesArchivo.data).toHaveLength(2);
      const versionVigente = versionesArchivo.data?.find((fila) => fila.vigente);
      const versionHistorica = versionesArchivo.data?.find((fila) => !fila.vigente);
      expect(versionVigente?.version).toBe(2);
      expect(versionHistorica?.version).toBe(1);

      await expect(panelArchivos.getByTestId(`archivo-rfq-${versionVigente!.id}`)).toContainText(
        'Vigente',
      );
      await panelArchivos.getByRole('button', { name: 'Ver versiones (1)' }).click();
      const filaHistorica = panelArchivos.getByTestId(`archivo-rfq-${versionHistorica!.id}`);
      await expect(filaHistorica).toContainText('Histórica');
      await expect(panelArchivos.getByRole('button', { name: /Quitar|Eliminar/ })).toHaveCount(0);
      const [lecturaHistorica] = await Promise.all([
        page.waitForEvent('popup'),
        filaHistorica.getByRole('button', { name: /^Abrir / }).click(),
      ]);
      await expect.poll(async () => (await page.request.get(lecturaHistorica.url())).status()).toBe(200);
      await lecturaHistorica.close();

      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        await panelArchivos.screenshot({
          path: `${carpetaVisual}/rfq-archivos-versiones-escritorio-claro.png`,
          animations: 'disabled',
        });
      }

      // 5b. Coherencia con la cola (captura completa, ANTES de marcar listo): al volver
      // de la ficha la misma fila pasa de «Incompleto» a «Listo para validar», pero el
      // estado de negocio sigue INCOMPLETE y ninguna propuesta existe.
      await volverALaCola(page);
      await expect(indicadorCola).toHaveAttribute('data-captura', 'lista', { timeout: 20_000 });
      await expect(indicadorCola).toContainText('Listo para validar');
      await expect(indicadorCola).toHaveAttribute('data-estado-rfq', 'INCOMPLETE');
      expect((await filaCola.locator('td').first().innerText()).trim()).toBe(folioCola);
      const estadoAntesDeMarcar = await admin.from('pipeline').select('estado_rfq').eq('id', rfqId).single();
      expect(estadoAntesDeMarcar.error).toBeNull();
      expect(estadoAntesDeMarcar.data?.estado_rfq).toBe('INCOMPLETE');
      await filaCola.getByRole('link', { name: 'Continuar captura' }).click();
      // La ficha del mismo RFQ muestra la misma indicación (misma validación).
      await expect(ficha.getByTestId('indicador-estado-rfq')).toHaveAttribute('data-captura', 'lista', {
        timeout: 20_000,
      });

      // 6. Marcar listo con todo completo.
      await page.getByRole('button', { name: 'Marcar listo' }).click();
      await expect(page.getByTestId('validacion-listo')).toContainText('cumple todos los requisitos');
      await page.getByRole('button', { name: 'Confirmar y marcar listo' }).click();
      await expect(ficha).toContainText('Listo para propuesta');

      const estado = await admin.from('pipeline').select('estado_rfq').eq('id', rfqId).single();
      expect(estado.data?.estado_rfq).toBe('READY_FOR_PROPOSAL');

      // C2.1: Listo sigue editable hasta crear Rev A (CV-01) y cada guardado dejó versión.
      await ficha.getByRole('tab', { name: 'Resumen' }).click();
      await expect(page.getByRole('button', { name: 'Editar resumen' })).toBeVisible();
      const versiones = await admin
        .from('rfq_versiones')
        .select('numero, causa')
        .eq('rfq_id', rfqId)
        .order('numero');
      expect(versiones.error).toBeNull();
      expect(versiones.data?.map((version) => version.causa)).toEqual(
        expect.arrayContaining(['ITEM', 'CABECERA']),
      );

      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        await ficha.getByRole('tab', { name: 'Resumen' }).click();
        await expect(page.getByTestId('rfq-datos-generales')).toBeVisible();
        for (const [nombre, ancho, alto] of [
          ['movil', 320, 900],
          ['tableta', 768, 1024],
          ['laptop', 1024, 900],
          ['escritorio', 1440, 900],
        ] as const) {
          await page.setViewportSize({ width: ancho, height: alto });
          for (const tema of ['claro', 'oscuro'] as const) {
            await page.locator('html').evaluate((nodo, oscuro) => nodo.classList.toggle('dark', oscuro), tema === 'oscuro');
            await page.screenshot({
              path: `${carpetaVisual}/rfq-ficha-${nombre}-${tema}.png`,
              fullPage: true,
              animations: 'disabled',
            });
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
      }
    } finally {
      await limpiarContexto(contexto);
    }
  });

  test('interrumpir la captura y continuarla en el mismo RFQ sin perder datos (C1.2b)', async ({ page }) => {
    test.skip(!correoAdmin || !contrasenaAdmin, 'Requiere administrador del stack local');
    const contexto = await prepararContexto();
    const { admin, empresa } = contexto;

    try {
      await iniciarSesion(page);
      await page.goto('/rfq');
      await page.getByRole('button', { name: 'Nuevo RFQ' }).click();
      const rfqId = await completarAlta(page, contexto);
      const ficha = page.getByTestId('ficha-rfq');

      // Ítem guardado antes de interrumpir.
      await ficha.getByRole('tab', { name: 'Ítems' }).click();
      await agregarItem(page, contexto, 'Pieza reanudada E2E', '4');
      await expect(page.getByTestId('tabla-items-rfq')).toContainText('IT01');

      // Interrupción: se abandona la ficha y se vuelve a la cola.
      await page.goto('/rfq');
      const fila = page.getByRole('row', { name: new RegExp(empresa) });
      await fila.getByRole('link', { name: 'Continuar captura' }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get('continuar')).toBe('1');
      await expect.poll(() => new URL(page.url()).searchParams.get('rfq')).toBe(rfqId);

      // Reanuda en el primer paso con faltantes (con la sección unificada ya
      // capturada, el primer pendiente de este fixture son los archivos).
      const navegacion = page.getByTestId('navegacion-captura-rfq');
      await expect(navegacion).toBeVisible();
      const pasoActual = navegacion.locator('[aria-current="step"]');
      await expect(pasoActual).toHaveAttribute('data-faltantes', 'si');
      expect(['cliente', 'solicitud', 'items', 'archivos']).toContain(
        await pasoActual.getAttribute('data-paso'),
      );

      // Lo guardado antes de interrumpir sigue en el mismo RFQ.
      await navegacion.getByRole('button', { name: /Ítems/ }).click();
      await expect(page.getByTestId('tabla-items-rfq')).toContainText('Pieza reanudada E2E');

      // Revisar agrupa los faltantes y no cambia el estado.
      await navegacion.getByRole('button', { name: /Revisar/ }).click();
      const revision = page.getByTestId('panel-revision-rfq');
      await expect(revision.getByTestId('revision-checklist')).toBeVisible();
      await expect(revision.getByTestId('revision-seccion-archivos')).toHaveAttribute('data-faltantes', 'si');
      await expect(revision.getByRole('button', { name: 'Ir a Archivos' })).toBeVisible();

      if (process.env.E2E_CAPTURAR_VISUAL === '1') {
        for (const [nombre, ancho, alto] of [
          ['movil', 320, 900],
          ['escritorio', 1440, 900],
        ] as const) {
          await page.setViewportSize({ width: ancho, height: alto });
          for (const tema of ['claro', 'oscuro'] as const) {
            await page.locator('html').evaluate((nodo, oscuro) => nodo.classList.toggle('dark', oscuro), tema === 'oscuro');
            const anchoDocumento = await page.evaluate(() => document.documentElement.scrollWidth);
            expect(anchoDocumento).toBeLessThanOrEqual(ancho);
            await page.screenshot({
              path: `${carpetaVisual}/rfq-captura-revisar-${nombre}-${tema}.png`,
              fullPage: true,
              animations: 'disabled',
            });
          }
        }
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
      }

      // Sin duplicados ni propuesta implícita: el mismo RFQ sigue incompleto.
      const filas = await admin.from('pipeline').select('id, estado_rfq').eq('empresa', empresa);
      expect(filas.error).toBeNull();
      expect(filas.data).toEqual([{ id: rfqId, estado_rfq: 'INCOMPLETE' }]);
      const propuestas = await admin
        .from('propuestas')
        .select('id', { count: 'exact', head: true })
        .eq('rfq_id', rfqId);
      expect(propuestas.count).toBe(0);
    } finally {
      await limpiarContexto(contexto);
    }
  });
});
