# Plan: iniciar desde el panel y autocompletar la jornada — 2026-11-30

## 0. Hallazgos (investigación, solo lectura)

- `src/modulos/produccion/componentes/tarjeta-orden-mis-procesos.tsx:260` — el botón «Iniciar proceso» llama a `onIniciar(proceso)`.
- `src/modulos/produccion/componentes/pagina-mi-panel-operador.tsx:737` — `onIniciar` solo hace `setProcesoSeleccionadoId(proceso.id)`, abre el modal «Gestionar proceso»; hay que scrollear y pulsar de nuevo «Iniciar proceso» (`detalle-proceso-operador.tsx:3302`) para llegar al checklist (`pagina-mi-panel-operador.tsx:868`).
- `src/modulos/produccion/componentes/detalle-proceso-operador.tsx:239` — `fecha` se inicializa con `hoy`, aunque `proceso.reclamo.fecha` y `proceso.programacion.fecha` ya traen la fecha que programó el administrador (`tipos/espacio-operador.ts:52,200`). `turno` ya usa `reclamo?.turno` (`:241`).
- El estado `inicioPendienteId` + `DialogoChecklistInicio` ya existe y es la ruta correcta; solo falta invocarla desde el panel sin pasar por el detalle.

## 1. CLAIM

««Iniciar proceso» del panel abre directamente el checklist, conserva las validaciones de ocupación/disponibilidad y no cambia «Gestionar proceso»; la fecha del detalle se autocompleta con la programación del administrador sin permitir operar en un día distinto sin querer.»

## 2. Cambio propuesto (una tanda)

- Nuevas utilidades puras en `src/modulos/produccion/utilidades/mi-panel-operador.ts`:
  - `fechaInicioSugerida(proceso, hoy)` → entre `reclamo` y `programacion`, se toma el registro con `actualizadoEn` más reciente (evita `stale` tras reprogramación o «mover reserva»); si esa fecha es **anterior a hoy**, se usa `hoy` (decisión del PO: no mover la programación al pasado, porque el RPC sobrescribe `fecha_programada` con la del reclamo).
  - `turnoInicioSugerido(proceso, defecto='matutino')` → el turno de ese mismo registro más reciente.
- `detalle-proceso-operador.tsx`: inicializar `fecha` y `turno` con esas utilidades (el usuario puede seguir editando el campo; `min={hoy}` ya es coherente porque la sugerencia nunca es pasada).
- `pagina-mi-panel-operador.tsx`: `onIniciar` ramifica **antes** de validar: si `equipoOcupadoPor`, abre el detalle (conserva «Ocupado · Ver detalles»); si no, aplica los guards `procesando`/`puedeIniciar`, llama a `prepararInicio` con la fecha/turno sugeridos y fija `inicioPendienteId` sin abrir el detalle. «Gestionar proceso» queda intacto.
- `confirmarInicio`: `limpiarInicio()` **solo en éxito**; en error se mantiene el checklist abierto para que se vea el mensaje inline.
- `DialogoChecklistInicio`: props opcionales `fecha`/`turno` y una línea visible en la cabecera con el día y turno que se va a registrar.
- `onIniciarSiguiente` usa la fecha/turno sugeridos del proceso **siguiente**, no los del proceso A.
- Tests unitarios: utilidades puras, botón del panel, fecha inicial del detalle y checklist con fecha visible.

## 3. Riesgos

- `prepararInicio` ya valida fecha no vacía, ocupación, disponibilidad y reclamo; se reutiliza sin duplicar lógica.
- El servidor **no rechaza** una fecha pasada: `preparar_reclamo_operador` sobrescribe `programacion_areas.fecha_programada` con la fecha del reclamo (`20261123000000_operador_inicia_sin_liberacion.sql:641-649`). Por decisión del PO, la sugerencia nunca es pasada: si la programada venció se usa `hoy`.
- No hay sincronización entre `reclamo.fecha` y `programacion.fecha` (reprogramar actualiza solo la programación; mover reserva actualiza solo el reclamo): se resuelve comparando `actualizadoEn`.
- Reglas intocables CRIT-2/P6/P7/P10 y lotes de 2+ ítems: no se tocan.

## 4. Cuestionamiento adversarial (ciclo 1)

Modelo `opengateway/deepseek/deepseek-v4.1-flash-eco`: 1 BLOCKER (fecha pasada), 3 HIGH (stale de fechas, checklist sin fecha y que se cierra al fallar, `min={hoy}`), 3 MEDIUM. Todos reconciliados en §2–§3 antes de escribir código; el BLOCKER requirió decisión del PO (`hoy` si venció), ya recibida.

## 5. Auditoría adversarial

Ciclo 2 pendiente de verificación del plan corregido.

## 6. Verificación

- pnpm typecheck, ESLint acotado, Vitest focal y completa; E2E del panel si aplica; CI en 8 capas antes de fusionar.

## 7. Cierre del cuestionamiento y verificación

- Ciclo 2: un HIGH nuevo (doble modal al fallar por `recurso_ocupado`) resuelto con `silenciarEquipoOcupado` en `confirmarInicio`, descripción neutral del diálogo de error y test específico. Sin bloqueantes; plan aprobado para código.
- Verificado: `tsc --noEmit` 0; ESLint acotado 0; Vitest focal 5/5; suite completa 382 archivos / 3201 pruebas; sin mojibake nuevo. CI debe correr E2E (el worktree no puede construir el bundle por el junction de `node_modules`).
