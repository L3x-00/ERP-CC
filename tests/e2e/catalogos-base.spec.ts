import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Page } from './utilidades/prueba';
import type { Database } from '@/compartido/tipos/supabase';

type Credenciales = { correo: string; contrasena: string };

function credenciales(nombre: string): Credenciales | null {
  const correo = process.env[`E2E_CONFIGURACION_${nombre}_EMAIL`];
  const contrasena = process.env[`E2E_CONFIGURACION_${nombre}_PASSWORD`];
  return correo && contrasena ? { correo, contrasena } : null;
}

async function iniciarSesion(page: Page, acceso: Credenciales): Promise<void> {
  await page.goto('/iniciar-sesion');
  await page.getByLabel('Correo electrónico').fill(acceso.correo);
  await page.getByRole('textbox', { name: 'Contraseña' }).fill(acceso.contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL((url) => ['/dashboard', '/produccion'].includes(url.pathname));
}

function clienteAdmin(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && clave
    ? createClient<Database>(url, clave, { auth: { autoRefreshToken: false, persistSession: false } })
    : null;
}

test.describe('Catálogos base configurables (SII-B1.3–B1.8)', () => {
  test.beforeEach(() => {
    test.skip(
      process.env.E2E_HABILITAR_PRUEBAS_REMOTAS !== 'si',
      'Requiere E2E_HABILITAR_PRUEBAS_REMOTAS=si y credenciales de configuración.',
    );
  });

  test('el admin edita un proceso y administra canales, con historial', async ({ page }) => {
    const acceso = credenciales('ADMIN');
    test.skip(!acceso, 'Faltan E2E_CONFIGURACION_ADMIN_EMAIL/PASSWORD.');
    if (!acceso) return;
    const admin = clienteAdmin();
    test.skip(!admin, 'Faltan NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY.');
    if (!admin) return;

    const codigoCanal = 'E2E_CANAL_QA';
    let canalId: string | null = null;
    let canalPreexistente = false;
    let procesoId: string | null = null;
    let procesoOriginal: boolean | null = null;

    const canalExistente = await admin
      .from('catalogo_canales')
      .select('id')
      .eq('codigo', codigoCanal)
      .maybeSingle();
    if (canalExistente.error) throw canalExistente.error;
    if (canalExistente.data) {
      canalId = canalExistente.data.id;
      canalPreexistente = true;
      const reactivar = await admin
        .from('catalogo_canales')
        .update({ nombre: 'Canal E2E QA', activo: true, orden: 90 })
        .eq('id', canalId);
      if (reactivar.error) throw reactivar.error;
    }

    try {
      await iniciarSesion(page, acceso);
      await page.goto('/configuracion');
      await expect(page.getByTestId('pagina-configuracion')).toBeVisible();
      await page.getByRole('tab', { name: 'Catálogos', exact: true }).click();
      await page.getByRole('tab', { name: 'Operativos', exact: true }).click();
      await expect(page.getByTestId('pagina-catalogos-base')).toBeVisible();
      await page.getByTestId('toggle-catalogo-canales-rfq').click();
      await expect(page.getByTestId('toggle-catalogo-canales-rfq')).toHaveAttribute('aria-expanded', 'true');

      // Obs. cliente 2026-10-13 (8): Materiales/Espesores se administran en
      // «Materiales y costos»; aquí ya no se ofrecen sus secciones.
      await expect(page.getByTestId('catalogo-material-nuevo')).toHaveCount(0);
      await expect(page.getByTestId('catalogo-espesor-nuevo')).toHaveCount(0);
      await expect(page.getByTestId('lista-materiales')).toHaveCount(0);

      // --- Proceso: alternar requiere_archivo_tecnico ---
      const proceso = await admin
        .from('catalogo_procesos')
        .select('id, requiere_archivo_tecnico')
        .eq('codigo', 'ACABADO')
        .single();
      if (proceso.error) throw proceso.error;
      procesoId = proceso.data.id;
      procesoOriginal = proceso.data.requiere_archivo_tecnico;

      await page.getByTestId('editar-proceso-ACABADO').click();
      const casillaArchivo = page.getByTestId('catalogo-proceso-archivo-tecnico');
      if (procesoOriginal) {
        await casillaArchivo.uncheck();
      } else {
        await casillaArchivo.check();
      }
      await page.getByTestId('catalogo-proceso-guardar').click();
      await expect(page.getByTestId('catalogos-confirmacion')).toContainText('Proceso guardado');
      await expect
        .poll(async () => {
          const { data } = await admin
            .from('catalogo_procesos')
            .select('requiere_archivo_tecnico')
            .eq('id', procesoId!)
            .single();
          return data?.requiere_archivo_tecnico;
        })
        .toBe(!procesoOriginal);

      // --- Historial de versiones del proceso editado ---
      await page.getByTestId('historial-proceso-ACABADO').click();
      await expect(page.getByTestId('catalogos-historial')).toBeVisible();
      await expect(page.getByTestId('catalogos-historial-lista')).toContainText('Versión 2');
      await expect(page.getByTestId('catalogos-historial-lista')).toContainText('requiere_archivo_tecnico');
      await page.getByTestId('catalogos-historial-cerrar').click();

      // --- Canal RFQ configurable ---
      if (!canalPreexistente) {
        await page.getByTestId('catalogo-canal-nuevo').click();
        await page.getByTestId('catalogo-canal-codigo').fill(codigoCanal);
        await page.getByTestId('catalogo-canal-nombre').fill('Canal E2E QA');
        await page.getByTestId('catalogo-canal-orden').fill('90');
        await page.getByTestId('catalogo-canal-guardar').click();
        await expect(page.getByTestId('catalogos-confirmacion')).toContainText('Canal guardado');
      }
      await expect(page.getByTestId(`fila-canal-${codigoCanal}`)).toBeVisible();
      const canalCreado = await admin
        .from('catalogo_canales')
        .select('id, codigo, activo')
        .eq('codigo', codigoCanal)
        .single();
      if (canalCreado.error) throw canalCreado.error;
      canalId = canalCreado.data.id;
      expect(canalCreado.data.activo).toBe(true);

      await page.getByTestId(`editar-canal-${codigoCanal}`).click();
      await expect(page.getByTestId('catalogo-canal-codigo')).toBeDisabled();
      await page.getByTestId('catalogo-canal-nombre').fill('Canal actualizado E2E');
      await page.getByTestId('catalogo-canal-guardar').click();
      await expect(page.getByTestId('catalogos-confirmacion')).toContainText('Canal guardado');

      // --- Capturas 1440/768 × claro/oscuro ---
      mkdirSync('test-results/evidencia/catalogos-base/visual', { recursive: true });
      for (const [nombre, ancho, alto] of [
        ['escritorio', 1440, 900],
        ['tableta', 768, 1024],
      ] as const) {
        await page.setViewportSize({ width: ancho, height: alto });
        for (const tema of ['claro', 'oscuro'] as const) {
          await page
            .locator('html')
            .evaluate((elemento, oscuro) => elemento.classList.toggle('dark', oscuro), tema === 'oscuro');
          await page.screenshot({
            path: `test-results/evidencia/catalogos-base/visual/catalogos-base-${nombre}-${tema}.png`,
            fullPage: true,
            animations: 'disabled',
          });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('html').evaluate((elemento) => elemento.classList.remove('dark'));

      // --- Canales RFQ: escritorio/móvil × claro/oscuro ---
      for (const [nombre, ancho, alto] of [
        ['escritorio', 1440, 900],
        ['movil', 320, 1800],
      ] as const) {
        await page.setViewportSize({ width: ancho, height: alto });
        for (const tema of ['claro', 'oscuro'] as const) {
          await page
            .locator('html')
            .evaluate((elemento, oscuro) => elemento.classList.toggle('dark', oscuro), tema === 'oscuro');
          await expect(page.getByRole('region', { name: 'Canales RFQ' })).toHaveCount(1);
          const seccionCanales = page.getByTestId('catalogo-desplegable-canales-rfq');
          await seccionCanales.scrollIntoViewIfNeeded();
          if (ancho === 320) {
            const sinDesborde = await seccionCanales.evaluate(
              (seccion) => seccion.scrollWidth <= seccion.clientWidth + 1,
            );
            expect(sinDesborde).toBe(true);
            const anchoDocumento = await page.evaluate(() => document.documentElement.scrollWidth);
            expect(anchoDocumento).toBeLessThanOrEqual(320);
          }
          await seccionCanales.screenshot({
            path: `test-results/evidencia/catalogos-base/visual/catalogos-canales-${nombre}-${tema}.png`,
            animations: 'disabled',
          });
        }
      }
    } finally {
      // Los catálogos no se borran (trigger `catalogo_sin_borrado`): la limpieza del
      // fixture es desactivar, y las versiones del fixture se retiran para no acumular.
      if (procesoId && procesoOriginal !== null) {
        await admin.from('catalogo_procesos').update({ requiere_archivo_tecnico: procesoOriginal }).eq('id', procesoId);
      }
      if (canalId) {
        await admin.from('catalogo_canales').update({ activo: false }).eq('id', canalId);
        await admin.from('versiones_catalogo').delete().eq('entidad', 'catalogo_canales').eq('entidad_id', canalId);
      }
    }
  });

  test('el tarifario es uno solo en Tarifas y costos: vínculo con una estación, tarifa propia y máquina (C3.2)', async ({ page }) => {
    const acceso = credenciales('ADMIN');
    test.skip(!acceso, 'Faltan E2E_CONFIGURACION_ADMIN_EMAIL/PASSWORD.');
    if (!acceso) return;
    const admin = clienteAdmin();
    test.skip(!admin, 'Faltan NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY.');
    if (!admin) return;

    const sufijo = randomUUID().slice(0, 6).toUpperCase();
    const grupo = await admin
      .from('grupos_equipo')
      .insert({ codigo: `E2E_GRP_${sufijo}`, nombre: `Grupo E2E ${sufijo}`, orden: 99 })
      .select('id, codigo, nombre')
      .single();
    if (grupo.error) throw grupo.error;
    const recurso = await admin
      .from('recursos_planeacion')
      .insert({ codigo: `E2E-REC-${sufijo}`, area: 'sheet_metal', nombre: `Máquina E2E ${sufijo}`, grupo_equipo_id: grupo.data.id })
      .select('id, codigo, nombre')
      .single();
    if (recurso.error) throw recurso.error;

    try {
      await iniciarSesion(page, acceso);
      await page.goto('/configuracion');

      // Obs. cliente 2026-10-13: las tarifas por grupo y por máquina viven solo en
      // «Tarifas / TC»; «Catálogos base» ya no las duplica.
      await page.getByRole('tab', { name: 'Catálogos', exact: true }).click();
      await page.getByRole('tab', { name: 'Operativos', exact: true }).click();
      await expect(page.getByTestId('catalogos-tarifas-en-tarifas-tc')).toBeVisible();
      await expect(page.getByTestId('seccion-tarifas-grupos')).toHaveCount(0);
      await page.getByRole('tab', { name: 'Tarifas y costos' }).click();
      await expect(page.getByTestId('tarifario-ruteo')).toBeVisible();
      // El tarifario nace plegado: el encabezado ya avisa que hay grupos sin tarifa y se despliega para editar.
      const encabezadoTarifario = page
        .getByTestId('tarifario-ruteo')
        .getByRole('button', { name: /^Tarifario del ruteo/ });
      await expect(encabezadoTarifario).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('tarifario-resumen-sin-tarifa')).toBeVisible();
      if (['1', 'si'].includes(process.env.E2E_CAPTURAR_VISUAL ?? '')) {
        await page.screenshot({
          path: 'test-results/evidencia/catalogos-base/visual/config-tarifas-tc-1440-colapsado.png',
          fullPage: true,
          animations: 'disabled',
        });
      }
      await encabezadoTarifario.click();
      await expect(encabezadoTarifario).toHaveAttribute('aria-expanded', 'true');

      // Grupo sin tarifa ni estación: se marca y se avisa.
      const filaGrupo = page.getByTestId(`tarifa-grupo-${grupo.data.codigo}`);
      await expect(filaGrupo).toContainText('Sin tarifa');
      if (['1', 'si'].includes(process.env.E2E_CAPTURAR_VISUAL ?? '')) {
        await page.screenshot({
          path: 'test-results/evidencia/catalogos-base/visual/propuesta-config-tarifas-tc-1440-claro.png',
          fullPage: true,
          animations: 'disabled',
        });
      }

      // Se vincula a una estación de Tarifas y costos: ya no queda sin tarifa.
      const tarifaRouter = await admin.rpc('tarifa_estacion_hora', { p_estacion: 'router' });
      expect(tarifaRouter.error).toBeNull();
      const textoRouter = new Intl.NumberFormat('es-MX', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      }).format(Number(tarifaRouter.data));
      await filaGrupo.getByRole('button', { name: 'Editar tarifa' }).click();
      await filaGrupo
        .getByLabel(`Estación de Tarifas y costos de ${grupo.data.nombre}`)
        .selectOption('router');
      await filaGrupo.getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByTestId('tarifario-confirmacion')).toContainText(`Tarifa de ${grupo.data.nombre} guardada`);
      await expect(filaGrupo).toContainText(`${textoRouter} MXN/h`);
      await expect(filaGrupo).toContainText('Tarifas y costos · Router CNC');
      const vinculado = await admin
        .from('grupos_equipo')
        .select('tarifa_hora, estacion_tarifa')
        .eq('id', grupo.data.id)
        .single();
      expect(vinculado.data).toEqual({
        tarifa_hora: Number(tarifaRouter.data),
        estacion_tarifa: 'router',
      });
      const resuelta = await admin.rpc('resolver_tarifa_hora', { p_grupo_equipo_id: grupo.data.id });
      expect(resuelta.error).toBeNull();
      expect(resuelta.data).toMatchObject({
        fuente: 'GRUPO',
        moneda: 'MXN',
        tarifa: Number(tarifaRouter.data),
      });

      // Una tarifa propia (texto libre) sustituye a la de la estación.
      await filaGrupo.getByRole('button', { name: 'Editar tarifa' }).click();
      await filaGrupo.getByLabel(`Tarifa por hora de ${grupo.data.nombre}`).fill('$850.50');
      await filaGrupo.getByLabel(`Moneda de la tarifa de ${grupo.data.nombre}`).selectOption('USD');
      await filaGrupo.getByRole('button', { name: 'Guardar' }).click();
      await expect(filaGrupo).toContainText('USD/h');
      await expect(filaGrupo).toContainText('Tarifa del grupo');

      const grupoGuardado = await admin
        .from('grupos_equipo')
        .select('tarifa_hora, tarifa_moneda, estacion_tarifa')
        .eq('id', grupo.data.id)
        .single();
      expect(grupoGuardado.data).toEqual({ tarifa_hora: 850.5, tarifa_moneda: 'USD', estacion_tarifa: 'router' });
      const versiones = await admin
        .from('versiones_catalogo')
        .select('version')
        .eq('entidad', 'grupos_equipo')
        .eq('entidad_id', grupo.data.id);
      expect(versiones.data?.length ?? 0).toBeGreaterThanOrEqual(2);

      // Tarifa propia en cero: válida y explícita, distinta de "sin tarifa".
      const filaRecurso = page.getByTestId(`tarifa-recurso-${recurso.data.codigo}`);
      await expect(filaRecurso).toContainText(`Usa la tarifa de ${grupo.data.nombre}`);
      await filaRecurso.getByRole('button', { name: 'Editar tarifa' }).click();
      await filaRecurso.getByLabel('Tarifa propia', { exact: true }).check();
      await filaRecurso.getByLabel(`Tarifa propia por hora de ${recurso.data.nombre}`).fill('0');
      await filaRecurso.getByRole('button', { name: 'Guardar' }).click();
      await expect(filaRecurso).toContainText('Tarifa propia: 0.00 MXN/h');
      const conOverride = await admin
        .from('recursos_planeacion')
        .select('tarifa_override_activa, tarifa_override_hora, tarifa_override_moneda')
        .eq('id', recurso.data.id)
        .single();
      expect(conOverride.data).toEqual({ tarifa_override_activa: true, tarifa_override_hora: 0, tarifa_override_moneda: 'MXN' });

      // Retirarla vuelve a la tarifa del grupo.
      await filaRecurso.getByRole('button', { name: 'Editar tarifa' }).click();
      await filaRecurso.getByLabel('Tarifa propia', { exact: true }).uncheck();
      await filaRecurso.getByRole('button', { name: 'Guardar' }).click();
      await expect(filaRecurso).toContainText(`Usa la tarifa de ${grupo.data.nombre}`);
      const sinOverride = await admin
        .from('recursos_planeacion')
        .select('tarifa_override_activa, tarifa_override_hora')
        .eq('id', recurso.data.id)
        .single();
      expect(sinOverride.data).toEqual({ tarifa_override_activa: false, tarifa_override_hora: null });
    } finally {
      await admin.from('recursos_planeacion').delete().eq('id', recurso.data.id);
      await admin.from('versiones_catalogo').delete().eq('entidad', 'grupos_equipo').eq('entidad_id', grupo.data.id);
      await admin.from('grupos_equipo').update({ activo: false }).eq('id', grupo.data.id);
    }
  });

  test('alta guiada de un equipo: grupo, tarifa heredada y excepción en un solo flujo', async ({ page }) => {
    const acceso = credenciales('ADMIN');
    test.skip(!acceso, 'Faltan E2E_CONFIGURACION_ADMIN_EMAIL/PASSWORD.');
    if (!acceso) return;
    const admin = clienteAdmin();
    test.skip(!admin, 'Faltan NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY.');
    if (!admin) return;

    const sufijo = randomUUID().slice(0, 6).toUpperCase();
    const grupo = await admin
      .from('grupos_equipo')
      .insert({
        codigo: `E2E_EQ_${sufijo}`,
        nombre: `Grupo equipo E2E ${sufijo}`,
        orden: 99,
        estacion_tarifa: 'laser',
        tarifa_hora: 777.25,
        tarifa_moneda: 'MXN',
      })
      .select('id, codigo, nombre')
      .single();
    if (grupo.error) throw grupo.error;
    const codigoEquipo = `E2E-MAQ-${sufijo}`;

    try {
      await iniciarSesion(page, acceso);
      await page.goto('/configuracion');
      await page.getByRole('tab', { name: 'Tarifas y costos' }).click();
      await page
        .getByTestId('tarifario-ruteo')
        .getByRole('button', { name: /^Tarifario del ruteo/ })
        .click();

      await page.getByTestId('alta-guiada-equipo-nuevo').click();
      await page.getByTestId('alta-guiada-equipo-codigo').fill(codigoEquipo);
      await page.getByTestId('alta-guiada-equipo-nombre').fill(`Máquina guiada ${sufijo}`);
      await page.getByTestId('alta-guiada-equipo-grupo').selectOption(grupo.data.id);
      // El grupo de prueba no tiene procesos: el área se elige a mano. La
      // deducción automática se cubre en la unitaria del tarifario.
      await page.getByTestId('alta-guiada-equipo-area').selectOption('sheet_metal');
      await expect(page.getByTestId('alta-guiada-equipo-heredada')).toContainText(
        'Tarifa heredada:',
      );
      await expect(page.getByTestId('alta-guiada-equipo-heredada')).toContainText(
        'Tarifa del grupo',
      );
      await expect(page.getByTestId('alta-guiada-equipo-tarifa')).toHaveCount(0);
      await page.getByTestId('alta-guiada-equipo-guardar').click();

      await expect(page.getByTestId('tarifario-confirmacion')).toContainText(
        'creado y listo para usar',
      );
      const fila = page.getByTestId(`tarifa-recurso-${codigoEquipo}`);
      await expect(fila).toBeVisible();
      await expect(fila).toContainText(`Usa la tarifa de ${grupo.data.nombre}`);

      const creado = await admin
        .from('recursos_planeacion')
        .select('grupo_equipo_id, area, tarifa_override_activa, activo')
        .eq('codigo', codigoEquipo)
        .single();
      expect(creado.data).toEqual({
        grupo_equipo_id: grupo.data.id,
        area: 'sheet_metal',
        tarifa_override_activa: false,
        activo: true,
      });
    } finally {
      await admin.from('recursos_planeacion').delete().eq('codigo', codigoEquipo);
      await admin.from('grupos_equipo').update({ activo: false }).eq('id', grupo.data.id);
    }
  });
});
