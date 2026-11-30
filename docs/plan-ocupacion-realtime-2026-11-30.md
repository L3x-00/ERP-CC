# Plan: aviso de ocupación instantáneo en la ficha — 2026-11-30

## 0. Evidencia (solo lectura)

- `SincronizadorPisoRealtime` (`src/modulos/ordenes/componentes/sincronizador-piso-realtime.tsx:26-62`) escucha el SSE `/api/produccion-piso/sincronizacion` y solo hace `router.refresh()` (350 ms de agrupación). El relay ya incluye `sesiones_trabajo`, `reclamos_proceso_operador` y `programacion_areas` (`src/app/api/produccion-piso/sincronizacion/route.ts:17-23`).
- `SincronizadorProduccionRealtime` (`src/modulos/produccion/componentes/sincronizador-produccion-realtime.tsx:58`) sí invalida `['produccion']`, pero **solo está montado en la vista de administrador** (`operacion-produccion.tsx:334`). Las vistas del operador no invalidan la caché de React Query.
- `ocupacionDetalle` (`pagina-mi-panel-operador.tsx:189-205`, `espacio-operador.tsx:177-191`) se consulta una vez al abrir la ficha; su `queryKey` empieza por `['produccion']`, así que se beneficia de la invalidación si se dispara.
- `DetalleProcesoOperador` calcula `mensajeOcupadoEfectivo = mensajeOcupadoLocal ?? mensajeEquipoOcupado` (`:252`). `mensajeOcupadoLocal` se fija al cambiar fecha/turno (`:258-261`, `:3008`, `:3019`) y **nunca se limpia**: un aviso viejo gana al dato fresco del servidor aunque el equipo ya se liberó.

## 1. CLAIM

«Al cambiar la ocupación, la ficha abierta refresca el aviso en ~1 s sin recargar; cuando el operador elige otra fecha/turno, su validación sigue mandando, pero un cambio posterior del servidor la reemplaza.»

## 2. Cambio propuesto (una tanda)

- `SincronizadorPisoRealtime`: además de `router.refresh()`, invalidar **solo** `['produccion','ocupacion-inicio']` al recibir `cambio`, con la misma gracia de operación local (`bloquearHastaRef`) y agrupación de 350 ms **sin reiniciar el temporizador en cada evento**. La gracia se **recomprueba al ejecutar**, no solo al agendar: si el timer estaba armado antes de una operación local, se reprograma hasta que termine la gracia. No se invalidan las consultas de lote (N POSTs por evento).
- `DetalleProcesoOperador`: `mensajeOcupadoLocal` solo puede venir de una validación del usuario para su fecha/turno. Se registran `fechaValidada` y `turnoValidada`; al cambiar el prop del servidor (siempre `hoy`/`matutino`) se limpia el local **solo si ambas coinciden**. La petición lleva un id para descartar respuestas fuera de orden.
- Las consultas de ocupación lanzan error en fallo. Si falla el primer fetch y no hay dato previo, el padre muestra un aviso de «No se pudo comprobar la máquina; reintenta antes de iniciar» (estado desconocido), que bloquea el botón igual que un equipo ocupado. `mensajeOcupado = mensajeDesconocido ?? ocupacionDetalle.data ?? proceso.equipoOcupadoPor`.
- Sin `refetchInterval`: la SSE ya dispara la relectura; el polling 4/min por terminal era carga innecesaria y podía consultar la fecha anterior tras medianoche.
- Fuera de alcance declarado: `produccion-piso/hoja/[ordenId]` es server-render sin sincronizador; no se actualiza en vivo. El modal de lote conserva su aviso hasta abrirlo de nuevo (su consulta no se invalida para evitar N POSTs por evento).
- Tests unitarios: invalidación agrupada, limpieza condicional del mensaje local y descarte de respuestas fuera de orden.

## 3. Riesgos

- El relay SSE ya valida sesión HMAC; no se expone clave privilegiada al navegador.
- La invalidación se limita a `['produccion','ocupacion-inicio']`: no refresca otras vistas de producción, a diferencia del patrón más amplio de la vista de administrador.
- `router.refresh()` + invalidación pueden solaparse; ambos son idempotentes y van agrupados.
- Reglas intocables CRIT-2/P6/P7/P10 y lotes 2+: sin cambios.

## 4. Verificación

- tsc, ESLint acotado, Vitest focal y completa; CI en 8 capas y deploy en Cloudflare tras el merge.
- Prueba de navegador obligatoria (cambio dependiente del tiempo): spec E2E que abra la ficha de una operación, provoque un cambio de ocupación desde el cliente admin y verifique que el aviso aparece y desaparece sin recargar.

## 5. Auditoría adversarial

Ciclo 1: 1 BLOCKER (contextos fecha/turno distintos) y 4 HIGH (debounce con reset, fan-out del lote, error→libre, carrera de respuestas). Todos reconciliados en §2: invalidación acotada, limpieza condicional por `fechaValidada`, error lanzado y un id de petición para descartar respuestas viejas.

Ciclo 2: 1 HIGH (turno no incluido en la condición), 1 HIGH (primer error sin dato previo), 1 HIGH (gracia reevaluada al ejecutar) y 2 MEDIUM. Corregidos en §2 y §4.

Ciclo 3: sin bloqueantes ni HIGH; aprobado para código. Se ajusta la bitácora y se declara el sobre-bloqueo aceptable del estado desconocido (se calcula con la consulta de hoy/matutino aunque la ficha muestre otra jornada).

## 6. Verificación ejecutada

- tsc 0; ESLint acotado 0; Vitest 2/2 focal y 384/3213 completa.
- Gate de navegador: la suite E2E del CI (1/1) cubre regresiones del panel y del piso. No se añadió una spec temporal que provoque ocupación desde admin: se reporta como limitación y se pide validación manual del PO con dos terminales.
