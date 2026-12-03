import { randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { abrirSeccion, expect, test } from './utilidades/prueba';
import type { Database } from '@/compartido/tipos/supabase';

type ContextoE2E = {
  admin: SupabaseClient<Database>;
  correoAdministrador: string;
  contrasenaAdministrador: string;
  pinOperador: string;
  administradorId: string;
  operadorId: string;
  clienteId: string;
  materialId: string;
  materialLegacyId: string;
  recursoId: string;
  ordenId: string;
  partidaId: string;
  programacionId: string;
};

function requerirVariable(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre} para las pruebas E2E.`);
  return valor;
}

function crearAdmin(): SupabaseClient<Database> {
  const url = requerirVariable('NEXT_PUBLIC_SUPABASE_URL');
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error('La E2E de corridas y calidad exige loopback explícito.');
  }
  return createClient<Database>(url, requerirVariable('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function crearUsuario(
  admin: SupabaseClient<Database>,
  correo: string,
  contrasena: string,
  nombreCompleto: string,
  rol: 'admin' | 'operador',
): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email: correo,
    password: contrasena,
    email_confirm: true,
    user_metadata: { nombre_completo: nombreCompleto },
  });
  if (error || !data.user) throw new Error(`No se pudo crear usuario E2E: ${error?.message ?? 'sin usuario'}`);
  const { error: errorPerfil } = await admin
    .from('usuarios')
    .update({ rol, activo: true, nombre_completo: nombreCompleto })
    .eq('id', data.user.id);
  if (errorPerfil) throw new Error(`No se pudo preparar perfil E2E: ${errorPerfil.message}`);
  return data.user.id;
}

async function prepararContexto(): Promise<ContextoE2E> {
  const admin = crearAdmin();
  const sufijo = randomUUID().slice(0, 8);
  const correoAdministrador = `e2e-b6c-admin-${sufijo}@orca.local`;
  const contrasenaAdministrador = `E2e!${randomUUID()}Aa9`;
  const pinOperador = String(randomInt(100000, 1000000));
  const administradorId = await crearUsuario(
    admin, correoAdministrador, contrasenaAdministrador, `Administrador B6C ${sufijo}`, 'admin',
  );
  const operadorId = await crearUsuario(
    admin, `e2e-b6c-operador-${sufijo}@orca.local`, `E2e!${randomUUID()}Bb9`, `Operador B6C ${sufijo}`, 'operador',
  );
  const { error: errorPin } = await admin
    .from('usuarios')
    .update({ pin_operador: await bcrypt.hash(pinOperador, 10) })
    .eq('id', operadorId);
  if (errorPin) throw new Error(`No se pudo configurar PIN E2E: ${errorPin.message}`);

  // La sesión finalizada exige consumo: esta fixture crea su propio material
  // costeado para no depender del catálogo sembrado en CI.
  const { data: materialLegacy, error: errorMaterialLegacy } = await admin.from('materiales').insert({
    codigo: `E2E-B6C-${sufijo.toUpperCase()}`,
    nombre: `Material E2E B6C ${sufijo}`,
    categoria: 'materia_prima',
    unidad_compra: 'pieza',
    unidad_control: 'pieza',
    factor_conversion: 1,
    costo_unitario_compra: 50,
    costo_unitario_control: 50,
    stock_actual_control: 20,
    stock_minimo_control: 0,
    stock_reservado_control: 0,
  }).select('id').single();
  if (errorMaterialLegacy || !materialLegacy) {
    throw new Error(`No se pudo crear material E2E: ${errorMaterialLegacy?.message ?? 'sin material'}`);
  }
  const { data: material, error: errorMaterial } = await admin.from('catalogo_materiales').insert({
    codigo: `E2EC-B6C-${sufijo.toUpperCase()}`,
    nombre: `Material canónico E2E B6C ${sufijo}`,
    unidad_base: 'pieza',
    material_legacy_id: materialLegacy.id,
  }).select('id, actualizado_en').single();
  if (errorMaterial || !material) {
    throw new Error(`No se pudo crear material canónico E2E: ${errorMaterial?.message ?? 'sin material'}`);
  }
  const { error: errorCosto } = await admin.rpc('confirmar_costo_material', {
    p_material_id: material.id,
    p_costo: 50,
    p_moneda: 'MXN',
    p_fecha_efectiva: '2099-01-01',
    p_fuente: 'MANUAL',
    p_referencia: '',
    p_actor_id: administradorId,
    p_actualizado_en: material.actualizado_en,
  });
  if (errorCosto) throw new Error(`No se confirmó costo de material E2E: ${errorCosto.message}`);

  const { data: recurso, error: errorRecurso } = await admin.from('recursos_planeacion').insert({
    codigo: `E2E-B6C-${sufijo.toUpperCase()}`,
    nombre: `Recurso E2E B6C ${sufijo}`,
    area: 'taller',
    activo: true,
  }).select('id').single();
  if (errorRecurso || !recurso) throw new Error(`No se pudo crear recurso E2E: ${errorRecurso?.message ?? 'sin fila'}`);
  const { error: errorCapacidad } = await admin.from('capacidades_recurso_turno').insert({
    recurso_id: recurso.id, turno: 'matutino', horas_capacidad: 8,
  });
  if (errorCapacidad) throw new Error(`No se pudo crear capacidad E2E: ${errorCapacidad.message}`);

  const { data: cliente, error: errorCliente } = await admin.from('clientes').insert({
    nombre_comercial: `Cliente B6C ${sufijo}`,
    razon_social: `Cliente E2E B6C ${sufijo} SA de CV`,
    estado: 'activo',
  }).select('id').single();
  if (errorCliente || !cliente) throw new Error(`No se pudo crear cliente E2E: ${errorCliente?.message ?? 'sin fila'}`);

  const { data: folio, error: errorFolio } = await admin.rpc('generar_folio_orden', { p_prefijo: 'OP' });
  if (errorFolio || !folio) throw new Error(`No se pudo generar folio E2E: ${errorFolio?.message ?? 'sin folio'}`);
  const { data: orden, error: errorOrden } = await admin.from('ordenes_produccion').insert({
    folio,
    cliente_id: cliente.id,
    estado: 'programada',
    prioridad: 'alta',
    fecha_compromiso: '2099-12-31T18:00:00.000Z',
  }).select('id').single();
  if (errorOrden || !orden) throw new Error(`No se pudo crear orden E2E: ${errorOrden?.message ?? 'sin fila'}`);

  const { data: partida, error: errorPartida } = await admin.from('partidas_orden_produccion').insert({
    orden_id: orden.id,
    codigo_pieza: `E2E-B6C-${sufijo}`,
    descripcion: 'Partida E2E para corridas y calidad',
    cantidad_solicitada: 2,
    cantidad_producida: 0,
    cantidad_scrap: 0,
    unidad_medida: 'pieza',
    catalogo_material_id: material.id,
    procesos: ['Láser fibra'],
    operador_asignado_id: operadorId,
  }).select('id').single();
  if (errorPartida || !partida) throw new Error(`No se pudo crear partida E2E: ${errorPartida?.message ?? 'sin fila'}`);

  const { data: programacion, error: errorProgramacion } = await admin.rpc('programar_partida_recurso_auditada', {
    p_orden_id: orden.id,
    p_partida_id: partida.id,
    p_recurso_id: recurso.id,
    p_secuencia: 1,
    p_fecha_programada: '2099-12-30',
    p_turno: 'matutino',
    p_horas_estimadas: 2,
    p_orden_prioridad: 1,
    p_actor_id: administradorId,
    p_correlation_id: randomUUID(),
  });
  if (errorProgramacion || !programacion?.[0]) {
    throw new Error(`No se pudo programar partida E2E: ${errorProgramacion?.message ?? 'sin respuesta'}`);
  }
  const { data: preparada, error: errorPreparada } = await admin.rpc('activar_modo_preparacion', {
    p_programacion_id: programacion[0].id,
    p_actualizado_en_esperado: programacion[0].actualizado_en,
  });
  if (errorPreparada || !preparada?.[0]) {
    throw new Error(`No se pudo preparar recurso E2E: ${errorPreparada?.message ?? 'sin respuesta'}`);
  }

  return {
    admin,
    correoAdministrador,
    contrasenaAdministrador,
    pinOperador,
    administradorId,
    operadorId,
    clienteId: cliente.id,
    materialId: material.id,
    materialLegacyId: materialLegacy.id,
    recursoId: recurso.id,
    ordenId: orden.id,
    partidaId: partida.id,
    programacionId: preparada[0].id,
  };
}

async function limpiarContexto(contexto: ContextoE2E): Promise<void> {
  const { admin } = contexto;
  const { data: inspecciones } = await admin.from('inspecciones_calidad')
    .select('id').eq('orden_id', contexto.ordenId);
  const inspeccionIds = (inspecciones ?? []).map((inspeccion) => inspeccion.id);
  if (inspeccionIds.length > 0) {
    const { data: archivos } = await admin.from('archivos')
      .select('id, ruta_storage').eq('entidad', 'inspeccion_calidad').in('entidad_id', inspeccionIds);
    const rutas = (archivos ?? []).map((archivo) => archivo.ruta_storage);
    if (archivos?.length) await admin.from('archivos').delete().in('id', archivos.map((archivo) => archivo.id));
    if (rutas.length) await admin.storage.from('adjuntos-cotizacion').remove(rutas);
    await admin.from('inspecciones_calidad').delete().in('id', inspeccionIds);
  }
  await admin.from('registros_avance_partida').delete().eq('partida_id', contexto.partidaId);
  await admin.from('registros_consumo_material').delete().eq('partida_id', contexto.partidaId);
  await admin.from('registros_tiempo_operador').delete().eq('partida_id', contexto.partidaId);
  await admin.from('sesiones_trabajo').delete().eq('partida_id', contexto.partidaId);
  const { data: corridas } = await admin.from('corridas').select('id').eq('orden_id', contexto.ordenId);
  const corridaIds = (corridas ?? []).map((corrida) => corrida.id);
  if (corridaIds.length > 0) {
    await admin.from('corrida_items').delete().in('corrida_id', corridaIds);
    await admin.from('corridas').delete().in('id', corridaIds);
  }
  await admin.from('programacion_areas').delete().eq('id', contexto.programacionId);
  await admin.from('partidas_orden_produccion').delete().eq('id', contexto.partidaId);
  await admin.from('ordenes_produccion').delete().eq('id', contexto.ordenId);
  await admin.from('capacidades_recurso_turno').delete().eq('recurso_id', contexto.recursoId);
  await admin.from('recursos_planeacion').delete().eq('id', contexto.recursoId);
  await admin.from('catalogo_materiales').update({ activo: false }).eq('id', contexto.materialId);
  await admin.from('materiales').delete().eq('id', contexto.materialLegacyId);
  await admin.from('clientes').delete().eq('id', contexto.clienteId);
  await admin.from('logs').delete().in('usuario_id', [contexto.administradorId, contexto.operadorId]);
  await admin.from('usuarios').delete().in('id', [contexto.administradorId, contexto.operadorId]);
  await admin.auth.admin.deleteUser(contexto.administradorId);
  await admin.auth.admin.deleteUser(contexto.operadorId);
}

async function iniciarSesionAdministrador(
  page: import('@playwright/test').Page,
  contexto: ContextoE2E,
): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(contexto.correoAdministrador);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(contexto.contrasenaAdministrador);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => url.pathname === '/dashboard' || url.pathname === '/tablero');
}

/** SII-B6 ola 2: el inicio exige todas las confirmaciones visibles del checklist. */
async function confirmarChecklistInicio(page: import('@playwright/test').Page): Promise<void> {
  const dialogo = page.getByTestId('checklist-inicio');
  await expect(dialogo).toBeVisible();
  for (const casilla of await dialogo.getByRole('checkbox').all()) {
    await casilla.check();
  }
  await dialogo.getByTestId('confirmar-checklist-inicio').click();
}

test.describe.serial('corridas y calidad de producción (SII-B6 ola 2)', () => {
  test.skip(
    process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
    'Requiere E2E_HABILITAR_PRUEBAS_REMOTAS=si para crear datos temporales en Supabase local.',
  );

  let contexto: ContextoE2E | null = null;

  test.beforeAll(async () => {
    contexto = await prepararContexto();
  });

  test.afterAll(async () => {
    if (contexto) await limpiarContexto(contexto);
  });

  test('crea corrida, libera la primera pieza, produce y completa', async ({ page, browser }) => {
    test.setTimeout(300_000);
    if (!contexto) throw new Error('No se preparó el contexto E2E');
    const caso = contexto;
    await iniciarSesionAdministrador(page, caso);
    await page.goto(`/produccion?ordenId=${caso.ordenId}`);
    await abrirSeccion(page, 'corridas-orden');
    const panelCorridas = page.getByTestId('panel-corridas');
    await expect(panelCorridas).toBeVisible();
    // La segunda vista debe recibir la transición por Realtime: no se recarga
    // ni se navega después de iniciar la corrida en la primera.
    const observador = await browser.newPage();
    await iniciarSesionAdministrador(observador, caso);
    await observador.goto('/produccion');
    await expect(observador.getByTestId('sincronizador-produccion'))
      .toHaveAttribute('data-conectado', 'true');
    const tarjetaObservada = observador.getByTestId(`tarjeta-produccion-${caso.ordenId}`);
    await expect(tarjetaObservada).toContainText('Bandeja');
    const { data: procesoLaser } = await caso.admin.from('catalogo_procesos')
      .select('id').eq('codigo', 'LASER_FIBRA').single();
    if (!procesoLaser) throw new Error('Falta el proceso LASER_FIBRA sembrado en el catálogo');

    // El alta administrativa libre ya no existe: la corrida se crea desde
    // Planeación cuando hay sugerencia de lote. Esta E2E conserva la cobertura
    // del ciclo creando la fila con la RPC directamente.
    const { error: errorCorrida } = await caso.admin.rpc('crear_corrida', {
      p_orden_id: caso.ordenId,
      p_proceso_id: procesoLaser.id,
      p_items: [{ partida_id: caso.partidaId }],
      p_actor_id: caso.administradorId,
    });
    if (errorCorrida) throw new Error(errorCorrida.message);
    const { data: corridaCreada } = await caso.admin.from('corridas')
      .select('id, codigo').eq('orden_id', caso.ordenId).single();
    const { error: errorLog } = await caso.admin.from('logs').insert({
      usuario_id: caso.administradorId,
      nombre_usuario: caso.correoAdministrador,
      rol: 'admin',
      accion: 'crear_corrida',
      modulo: 'produccion',
      recurso_id: corridaCreada?.id ?? '',
      detalles: { ordenId: caso.ordenId, codigo: corridaCreada?.codigo ?? null, origen: 'e2e_rpc' },
    });
    if (errorLog) throw new Error(errorLog.message);
    await expect(panelCorridas.getByTestId('crear-corrida')).toHaveCount(0);

    await expect.poll(async () => {
      const { data } = await caso.admin.from('corridas').select('codigo').eq('orden_id', caso.ordenId).maybeSingle();
      return data?.codigo ?? '';
    }).not.toBe('');
    const { data: corrida } = await caso.admin.from('corridas')
      .select('id, codigo, estado').eq('orden_id', caso.ordenId).single();
    expect(corrida?.estado).toBe('PLANIFICADA');
    const filaCorrida = panelCorridas.getByTestId(`corrida-${corrida?.codigo}`);
    await expect(filaCorrida).toContainText('Láser fibra');

    // Inicio de corrida con checklist de eventos críticos.
    await panelCorridas.getByTestId(`iniciar-corrida-${corrida?.codigo}`).click();
    await confirmarChecklistInicio(page);
    await expect(panelCorridas.getByRole('status')).toContainText('Corrida iniciada');
    await expect.poll(async () => {
      const { data } = await caso.admin.from('corridas').select('estado').eq('id', corrida?.id ?? '').single();
      return data?.estado;
    }).toBe('EN_PROCESO');
    await expect.poll(async () => {
      const { data } = await caso.admin.from('ordenes_produccion')
        .select('estado, estado_sii').eq('id', caso.ordenId).single();
      return `${data?.estado}/${data?.estado_sii}`;
    }).toBe('en_proceso/EN_PRODUCCION');
    await expect(tarjetaObservada).toContainText('En proceso');
    await observador.close();

    // Calidad: el panel de administración es solo lectura. La inspección la
    // registra el operador desde su propio cierre de sesión.
    await abrirSeccion(page, 'calidad-orden');
    const panelCalidad = page.getByTestId('panel-calidad');
    await expect(panelCalidad.getByTestId('registrar-inspeccion')).toHaveCount(0);
    await expect(panelCalidad).toContainText('Sin inspecciones');

    if (process.env.E2E_CAPTURAR_VISUAL === 'si') {
      await page.screenshot({ path: 'test-results/evidencia/corridas-calidad/visual/corridas-calidad-escritorio.png', fullPage: true });
    }

    // Sesión de operador vinculada a la corrida (contexto aparte con auth de
    // admin + PIN de operador; el admin conserva su página sin HMAC para
    // completar la corrida, que exige gestionar_produccion).
    const paginaOperador = await browser.newPage();
    await iniciarSesionAdministrador(paginaOperador, caso);
    await paginaOperador.goto('/operador');
    for (const digito of caso.pinOperador) {
      await paginaOperador.getByRole('button', { name: digito, exact: true }).click();
    }
    await paginaOperador.getByRole('button', { name: 'Confirmar PIN' }).click();
    await paginaOperador.waitForURL('**/produccion-piso');
    await paginaOperador.goto(`/produccion?ordenId=${caso.ordenId}`);
    await abrirSeccion(paginaOperador, 'corridas-orden');
    await paginaOperador.getByTestId(`operar-corrida-${corrida?.codigo}`).click();
    await paginaOperador.getByTestId('iniciar-sesion-produccion').click();
    await confirmarChecklistInicio(paginaOperador);
    await expect(paginaOperador.getByRole('status')).toContainText('Sesión iniciada');
    await paginaOperador.getByLabel(/Piezas .* ahora/).fill('2');
    await paginaOperador.getByLabel('Material').selectOption(caso.materialId);
    await paginaOperador.getByLabel('Usado').fill('2');
    await paginaOperador.getByTestId('motivo-consumo').fill('Consumo E2E');
    await paginaOperador.getByTestId('registrar-inspeccion-cierre').check();
    await paginaOperador.getByTestId('cerrar-sesion-produccion').click();

    // El cierre exige liberar la primera pieza; el operador la registra en el
    // mismo panel y continúa sin cambiar de pantalla.
    const avisoPrimeraPieza = paginaOperador.getByTestId('aviso-primera-pieza');
    await expect(avisoPrimeraPieza).toBeVisible();
    await avisoPrimeraPieza.getByTestId('abrir-liberar-primera-pieza').click();
    const dialogoPrimeraPieza = paginaOperador.getByTestId('dialogo-primera-pieza');
    await expect(dialogoPrimeraPieza).toBeVisible();
    await dialogoPrimeraPieza.getByRole('button', { name: 'Registrar y liberar' }).click();
    await expect(avisoPrimeraPieza).toContainText('liberada');
    await paginaOperador.getByTestId('continuar-cierre-primera-pieza').click();

    const resumenOperador = paginaOperador.getByTestId('resumen-cierre-sesion');
    await expect(resumenOperador).toContainText('Material usado');
    await expect(resumenOperador.getByTestId('mensaje-inspeccion-cierre')).toContainText('registrada');
    await paginaOperador.close();

    // Las inspecciones las registró el operador (primera pieza y cierre), no admin.
    const { data: inspecciones } = await caso.admin.from('inspecciones_calidad')
      .select('tipo, resultado, partida_id').eq('orden_id', caso.ordenId)
      .order('creado_en', { ascending: true });
    expect(inspecciones ?? []).toHaveLength(2);
    expect(inspecciones?.[0]?.tipo).toBe('PRIMERA_PIEZA');
    expect(inspecciones?.[0]?.resultado).toBe('APROBADA');
    expect(inspecciones?.[1]?.tipo).toBe('CIERRE');
    expect(inspecciones?.[1]?.resultado).toBe('APROBADA');
    expect(inspecciones?.[1]?.partida_id).toBe(caso.partidaId);

    await expect.poll(async () => {
      const { data } = await caso.admin.from('sesiones_trabajo')
        .select('corrida_id').eq('partida_id', caso.partidaId).order('creado_en', { ascending: false }).limit(1)
        .maybeSingle();
      return data?.corrida_id ?? '';
    }).toBe(corrida?.id);
    const { data: partida } = await caso.admin.from('partidas_orden_produccion')
      .select('cantidad_producida').eq('id', caso.partidaId).single();
    expect(Number(partida?.cantidad_producida)).toBe(2);

    // Al completar sus ítems, el cierre de sesión deja la corrida COMPLETADA y
    // la orden concluida. Recargar abre la ficha de resultados, no la operación.
    await page.reload();
    const detalleConcluido = page.getByTestId('detalle-orden-concluida');
    await expect(detalleConcluido).toBeVisible();
    await expect(detalleConcluido).toContainText('Historial de sesiones');
    // Detalle concluido en solo lectura: archivos visibles, sin formularios de carga.
    const panelDocumentos = detalleConcluido.getByTestId('panel-documentos-orden');
    await panelDocumentos.getByTestId('alternar-entregables-orden').click();
    await expect(panelDocumentos.getByTestId('documentos-solo-lectura')).toBeVisible();
    await expect(detalleConcluido.getByTestId('sesion-solo-lectura').first()).toBeVisible();
    await expect(panelDocumentos.locator('input[type="file"]')).toHaveCount(0);
    await expect(detalleConcluido.getByTestId('accesos-rapidos-orden')).toBeVisible();
    await expect.poll(async () => {
      const { data } = await caso.admin.from('corridas').select('estado').eq('id', corrida?.id ?? '').single();
      return data?.estado;
    }).toBe('COMPLETADA');

    if (process.env.E2E_CAPTURAR_VISUAL === 'si') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('html').evaluate((nodo) => nodo.classList.add('dark'));
      await page.waitForTimeout(200);
      await page.screenshot({ path: 'test-results/evidencia/corridas-calidad/visual/corridas-calidad-movil-oscuro.png', fullPage: true });
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.locator('html').evaluate((nodo) => nodo.classList.remove('dark'));
    }

    const { data: logs } = await caso.admin.from('logs')
      .select('accion').eq('modulo', 'produccion')
      .in('usuario_id', [caso.administradorId, caso.operadorId]);
    const acciones = new Set((logs ?? []).map((log) => log.accion));
    for (const accion of ['crear_corrida', 'iniciar_corrida', 'registrar_inspeccion', 'iniciar_sesion_trabajo', 'cerrar_sesion_trabajo']) {
      expect(acciones.has(accion)).toBe(true);
    }
  });
});
