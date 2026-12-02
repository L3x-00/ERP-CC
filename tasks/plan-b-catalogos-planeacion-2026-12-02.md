# Plan — B: catálogos de Planeación leídos una vez por petición (2026-12-02)

## Nivel

**T2.** Solo cambia el origen de lecturas de catálogo; no toca reglas de
negocio, permisos ni datos. Sin migración.

## Causa

La auditoría del 2026-11-30 midió 45 peticiones a Supabase por carga de
`/planeacion`. El mapa del 2026-12-02 confirma el total y encuentra tres
catálogos que se leen varias veces en la misma petición porque cada servicio
los pide por su cuenta:

| Catálogo | Lecturas | Origen |
| --- | --- | --- |
| `grupos_equipo` (`id, nombre`) | 3 idénticas | `planeacion-servicio.ts:643`, `bolsa-planeacion-servicio.ts:284`, `compatibilidad-servicio.ts:46` |
| `catalogo_procesos` (`codigo, nombre, grupo_equipo_id`) | 2 idénticas | `bolsa-planeacion-servicio.ts:283`, `compatibilidad-servicio.ts:44` |
| `recursos_planeacion` con `activo=true` | 2, una con superconjunto de columnas | `planeacion-servicio.ts:638`, `bolsa-planeacion-servicio.ts:252` |

Los tres servicios reciben **el mismo cliente RLS** (`cliente`) creado una vez
en `page.tsx:65`, así que una lectura memoizada por identidad de cliente
comparte resultado sin cambiar la autorización.

## Cambio

1. Nuevo `src/modulos/planeacion/servicios/catalogos-planeacion-servicio.ts`
   con lectores `cache()` de React. Cada lector es una función `async` que
   construye la consulta **dentro** del cuerpo cacheado y devuelve filas crudas
   con `{ data, error }` normalizado (`error` como texto), sin lanzar:
   - `obtenerGruposEquipoPlaneacionServicio(cliente)` → `{ id, nombre }[]`
   - `obtenerCatalogoProcesosPlaneacionServicio(cliente)` → `{ codigo, nombre, grupo_equipo_id }[]`
   - `obtenerRecursosActivosPlaneacionServicio(cliente)` → `FilaRecursoPlaneacionOperativo[]`
     con `activo = true` y las columnas de
     `COLUMNAS_RECURSO_PLANEACION_OPERATIVO` (`tipos/planeacion.ts:259`), sin
     repetir el literal.
   El JSDoc de cada lector documenta la invariante: **debe recibir la misma
   instancia de cliente** creada una vez por petición; `cache()` indexa por
   identidad de argumentos (CUELLOS §93) y con un cliente nuevo no deduplica
   (no hay regresión, solo se pierde el ahorro).
2. `planeacion-servicio.ts` (calendario) consume los tres lectores. Conserva su
   política: si `recursos` viene con error, `lanzarErrorPlaneacion(error)`; si
   fallan grupos, sigue con el mapa vacío como hoy.
3. `bolsa-planeacion-servicio.ts` consume grupos, procesos y recursos activos.
   **Conserva su política exacta**: error en recursos ⇒
   `throw new Error('No se pudo calcular la bolsa de Planeación')`
   (`bolsa-planeacion-servicio.ts:254`); error en grupos o procesos ⇒
   `console.error` y seguir sin filtrar (`:286-288`). Recibe las 8 columnas y
   usa solo `id`, `codigo` y `grupo_equipo_id`, como hoy.
4. `compatibilidad-servicio.ts` consume **solo** los lectores de
   `grupos_equipo` y `catalogo_procesos`. **Mantiene su propia lectura de
   `recursos_planeacion` sin filtro `activo`**: necesita las máquinas inactivas
   para resolver el grupo de una máquina ya asignada (`:64-84`); usar el lector
   activo haría desaparecer el aviso y podría permitir guardar una asignación
   incompatible. Si esa lectura falla, devuelve `SIN_COMPATIBILIDAD` como hoy.
5. Sin cambios en `page.tsx`, en las Server Actions ni en las firmas públicas.
   `page.tsx:65` ya crea el cliente una vez y lo pasa a los tres servicios
   (`:118`, `:122`, `:445`).
6. `obtenerCargaEquiposServicio` (`planeacion-servicio.ts:492`, usado por
   `produccion-piso` con cliente `admin`) **no se toca**: usa `service_role` y
   cambiar su cliente alteraría la visibilidad.

## Ahorro esperado

De 45 a **41 peticiones** en el escenario base (admin, sin reclamo, ids < 100):
`grupos_equipo` 3→1, `catalogo_procesos` 2→1, `recursos_planeacion(activo=true)`
2→1.

`recursos_planeacion` seguirá con **2 peticiones** (una con `activo=true` para
calendario y bolsa, otra sin filtro para compatibilidad): el contrato real es
«una petición por variante de consulta», no «una por tabla». Unificarlas en una
sola lectura sin `activo` y filtrar en JavaScript ahorraría una petición más,
pero cambia el filtro de dos consumidores; queda como alternativa para una
tanda posterior, no en este corte.

Si `cache()` no deduplicara en algún camino (por ejemplo, una Server Action
fuera de un render), el comportamiento es el actual: no hay regresión, solo no
se cobra el ahorro. En el render de la página sí deduplica porque el cliente es
el mismo objeto.

## Lo que NO cambia

- La RPC `obtener_carga_capacidad_diaria` y la RPC de piezas disponibles.
- Los filtros de negocio (`estado_sii`, estados activos, canceladas, metas).
- El cliente usado por cada lectura: todos siguen con el RLS del usuario.
- Las lecturas de `recursos_planeacion` sin filtro de la compatibilidad.
- La semántica de errores de cada servicio (ver punto 2 y 3 del cambio).
- La bolsa y el calendario siguen tolerando fallos de catálogo como hoy.

## Riesgos

- **`cache()` indexa por identidad de argumentos.** Si un llamador pasa un
  cliente nuevo, no deduplica (CUELLOS §93). Mitigación: JSDoc en los lectores
  y en `page.tsx:65`; la medición del punto de verificación lo detecta.
- **Mapeo prematuro.** El lector devuelve filas crudas: no aplica
  `filaARecursoPlaneacion`, que valida `area` y lanzaría por un dato que la
  bolsa hoy ignora.
- **Columnas de más en la bolsa.** Pasa de 3 a 8 columnas de recursos activos;
  el volumen es de decenas de filas.
- **Pruebas con cliente falso.** Fuera de un render, `cache()` no memoriza; las
  pruebas siguen viendo una lectura por servicio, así que no cambian. Eso mismo
  significa que **no cubren el ahorro**: por eso la medición es puerta.

## Verificación

- `tsc --noEmit`, ESLint del diff y escaneo de mojibake.
- Unitarias focales de planeación (bolsa, acciones, compatibilidad).
- **Test nuevo de compatibilidad** con cliente falso que afirme:
  (a) un error en `grupos_equipo` devuelve la forma `SIN_COMPATIBILIDAD`;
  (b) `recursos_planeacion` se pide **sin** `.eq('activo', ...)`;
  (c) un recurso `activo = false` sigue resolviendo su grupo.
- **Test de conteo de lecturas** en bolsa y calendario: un solo `from` por
  catálogo compartido dentro del mismo servicio; el fake cuenta cada `.then`
  para que un doble `await` del builder sea visible.
- **Medición en un RSC real (hecha el 2026-12-02):** una página temporal que
  llamaba **dos veces** a cada lector con el mismo cliente renderizó
  `{"grupos_equipo":1,"catalogo_procesos":1,"recursos_planeacion":1}`. Es la
  prueba de que `cache()` deduplica dentro de la petición; la página se retiró
  después. Con eso el total del escenario base queda en 41 (45 − 2 − 1 − 1).
  El proxy de CUELLOS §92 no se repitió: mediría el total de la página, no la
  deduplicación, y habría exigido sesión y datos reales.
- Unitarias completas e integración.
- E2E de Planeación por CI.
- Sin migración.

## Rollback

Revertir el commit devuelve las lecturas a cada servicio; no hay datos que
deshacer.

## Reconciliación adversarial (1 ciclo)

Revisor con contexto fresco. Hallazgos y resolución:

- **BLOQUEADOR 1 — el plan decía que la bolsa «degrada» ante error de
  recursos.** Falso: `bolsa-planeacion-servicio.ts:254` lanza. Corregido: la
  bolsa conserva el lanzamiento para recursos y el `console.error` + continuar
  solo para grupos/procesos.
- **BLOQUEADOR 2 — «los tres servicios consumen los lectores» contradecía
  «compatibilidad conserva su lectura sin `activo`».** Corregido: el lector de
  recursos activos tiene dos consumidores (calendario y bolsa); compatibilidad
  tiene su propia lectura sin filtro. Se añade test de que no lleva `activo` y
  de que un recurso inactivo sigue resolviendo grupo.
- **ACCIONABLE 3 — mapear a `RecursoPlaneacion` en el lector podía lanzar por
  `area`.** Corregido: filas crudas y constante de columnas reutilizada.
- **ACCIONABLE 4 — la verificación propuesta no probaba la deduplicación.**
  Corregido: la medición del proxy pasa a ser puerta (dev y preview) y se añade
  un test de conteo de `.then`.
- **ACCIONABLE 5 — la invariante del mismo cliente era silenciosa.** Corregido:
  documentada en los lectores y en `page.tsx:65`; no se usan lectores de cero
  argumentos porque romperían la inyección del cliente y las pruebas.
- **ACCIONABLE 6 — compatibilidad no tenía test de servicio.** Añadido al plan.
- **TRADE-OFF 7 — `recursos_planeacion` sigue con 2 peticiones.** Aceptado y
  reescrito el contrato como «una petición por variante».
- **RUIDO 8 — fuga entre peticiones.** `cache()` ya se usa por petición en
  `obtenerUsuarioServidor` y `configuracion-servicio`; el riesgo real es el
  no-op silencioso, cubierto por la medición.
