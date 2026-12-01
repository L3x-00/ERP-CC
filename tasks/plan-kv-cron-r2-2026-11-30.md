# Plan — Ronda 2: KV de catálogos + Cron de pausa de jornada (2026-11-30)

Fuente: `docs/prompt-ejecucion-kv-cron-r2.md`.
Base: `main` = `9650248` (tras T1–T5 y el fixture E2E de streaming).

## Triage

| Tanda | Nivel | Motivo |
| --- | --- | --- |
| R2-A (R2 + caché incremental) | T1 | Solo configuración de despliegue. **Bloqueada**: la cuenta no tiene R2 activado (`code: 10042`); lo habilita el PO en el panel. |
| KV-A (caché de catálogos) | T2 | Nueva capa compartida (`kv-cache`) + envoltorio de lectores + invalidación en los escritores. |
| CRON-A (cron de pausa) | T3 | Cambia *cuándo* corre una regla de negocio de producción (C27) y mueve una RPC fuera del render. |

## Decisiones del PO (2026-11-30)

- **KV-A**: el ERP opera en una sola planta (Tijuana). La escritura y la lectura caen en la misma ubicación de Cloudflare, así que el borrado se ve al instante; se acepta el límite de la plataforma (hasta 60 s al resto de la red) y se documenta.
- **CRON-A**: se acepta que una sesión que agotó su jornada tarde hasta 5 min en pausarse.

## KV-A — alcance

**Qué cambia**

1. `wrangler.jsonc`: `kv_namespaces: [{ binding: "ERP_KV", id: "1c267a04185b4ad6bbe20f564ef7c410" }]`.
2. `src/compartido/cache/kv-cache.ts`:
   - `almacenKV()`: `getCloudflareContext()` **síncrono** en `try/catch`; fuera del Worker devuelve `null` (no arranca el proxy de wrangler).
   - `conCacheKV(clave, cargador, ttl = 300)`: sin binding ejecuta el cargador; hit devuelve; miss ejecuta y guarda; si el cargador lanza, no escribe y propaga.
   - `claveCatalogo(entidad, variante)`: la variante `activos`/`todos` forma parte de la clave.
   - `CLAVE_RFQ`: el conjunto del RFQ se guarda como un solo valor (una lectura de KV, no cinco).
   - `invalidarCatalogosEnCache(motivo)`: borra las 17 claves conocidas; nunca lanza.
3. `src/compartido/tipos/cloudflare-bindings.d.ts`: tipa `CloudflareEnv.ERP_KV` (el `cloudflare-env.d.ts` generado está gitignored y excluido de `tsconfig`).
4. `src/modulos/catalogos/servicios/catalogos-servicio.ts`: los 8 `listar*` se sirven desde KV; los 8 escritores invalidan al confirmar.
5. `src/modulos/rfq/acciones/obtener-catalogos.ts`: las 5 lecturas de catálogo (cliente admin) pasan por `CLAVE_RFQ`. `usuarios` sigue sin caché.
6. Invalidación añadida en las mutaciones que viven fuera de `catalogos-servicio.ts`:
   - `guardarAreaTrabajoServicio` → `areas_trabajo_config`.
   - `asignarProcesosAGrupoEquipoAccion` → RPC `asignar_procesos_a_grupo_equipo` (`catalogo_procesos.grupo_equipo_id`).

**Exclusiones (deliberadas)**

- `obtenerCatalogosPropuestaAccion` **no** se cachea: sus lecturas de catálogo usan el cliente con sesión y su RLS depende de `catalogo_ver`. Cachearlas compartiría filas entre usuarios con permisos distintos. Además es la pantalla donde se cotiza, así que ahí la frescura manda.
- No se cachean usuarios, `configuracion_sistema`, recursos de planeación ni nada por usuario/permiso.
- No se tocan RLS, RPC ni firmas.

**Riesgo declarado**: una escritura se ve al instante en la ubicación que la hace y tarda hasta 60 s en propagarse al resto de la red. Con una planta y una red, el caso real es el mismo sitio.

**Criterios de aceptación**

- Segunda carga de la ficha RFQ no repite los `[KV] miss` de las 5 tablas de catálogo en `wrangler tail`.
- Editar un catálogo en Configuración se refleja en la siguiente carga (borrado en la misma mutación).
- Sin binding (Vitest, `next dev`, `next start`) todo funciona igual.
- Un cargador que falla no deja entrada en KV.

**Verificación**: `tsc --noEmit`, ESLint del diff, Vitest completo (405 archivos), unitarias nuevas de `kv-cache` (11 casos), verificación en producción con `wrangler tail` tras desplegar.

## CRON-A — alcance

**Qué cambia**

1. `src/app/api/cron/pausa-jornada/route.ts` (`runtime = 'nodejs'`): POST, valida `x-cron-secret` en tiempo constante (helper compartido `compararTokenSeguro`), llama a `pausarSesionesJornadaExcedidaServicio(admin, { operadorId: null })`, responde 200 sin cuerpo y 500 si la RPC falla. Falla cerrado sin `CRON_SECRET`.
2. `cron/pausa-jornada/`: Worker aparte (`wrangler.jsonc` propio, `tsconfig` propio, cron `*/5 * * * *`) que hace `fetch` al endpoint y lanza si no es 2xx. `ERP_URL` va en `vars`; `CRON_SECRET` va como **secreto**.
3. `src/app/(privado)/planeacion/page.tsx`: se retira la llamada del render. La RPC no se toca.
4. `tsconfig.json` y `eslint.config.mjs` excluyen `cron/**`; `package.json` añade `cron:typecheck` y `cron:deploy`.
5. `.dev.vars.example`: `CRON_SECRET`.
6. `src/nucleo/seguridad/comparar-token.ts`: comparación en tiempo constante con chequeo de longitud; el webhook de Brevo la reutiliza.

**Exclusiones**: no se modifica la RPC ni el servicio. No se añade la ventana de exclusión xx:55–xx:00 (el PO no la pidió); se documenta el orden de locks y por qué no hay deadlock.

**Riesgo aceptado**: la pausa puede llegar hasta 5 min tarde. `tablero-produccion` y `espacio-operador` siguen barriendo en su render, así que en la práctica solo se nota si nadie abre esas pantallas.

**Criterios de aceptación**

- `/planeacion` ya no ejecuta la RPC en el render.
- El endpoint responde 401 sin secreto o con secreto inválido, 200 al pausar y 500 si la RPC falla.
- El cron desplegado responde 200 cada 5 min.
- pgTAP de C27 sigue en verde (6/6); C28/C29 no existen como archivos separados en este repo.

**Verificación**: `tsc`, ESLint, Vitest completo, `cron:typecheck`, pgTAP C27, `wrangler tail` de `/planeacion` antes/después y del Worker de cron.

## Orden de ejecución

1. KV-A.
2. CRON-A (se rebasa sobre `main` con KV-A ya fusionado).
3. R2-A bloqueada hasta que el PO active R2 en el panel.

## Registro durable

- `docs/CUELLOS-DE-BOTELLA.md`: §101 (KV: invalidación desde el escritor real, consumidores directos, tipado del binding, límite de propagación) y §102 (cron: por qué la pausa sale del render y cómo se protege el endpoint).
- `.ai-shared`: estado del corte y R2 bloqueada.
