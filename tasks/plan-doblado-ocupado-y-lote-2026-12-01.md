# Plan — Doblar ocupado desde el detalle y motivo de «Crear lote» (2026-12-01)

Nivel global: **T2** — Obs. 1 toca lógica de ocupación/flujo en 4 archivos; Obs. 2 es **T1** (solo copy/UI, sin regla de negocio). Una sola rama y un solo PR.

Rama: `fix/doblado-ocupado-y-lote-crear-2026-12-01` en worktree aislado desde `main`.

## Contexto y evidencia (solo lectura)

### Obs. 1 — «Iniciar proceso de DOB» con el proceso ya en curso
- `O-1126_20` IT01: CORTE LASER está 200/200. La ficha calcula `siguientePendiente` como el primer paso no completado del ruteo (`detalle-proceso-operador.tsx:269-271`) y pinta siempre «Iniciar proceso de <paso>» (`:3155-3174`).
- Ese bloque no mira si el paso siguiente se puede iniciar. El clic llama `onIniciarSiguiente` → `abrirInicio` (`espacio-operador.tsx:545-600`) o `prepararInicio` (`pagina-mi-panel-operador.tsx:290-338`), que consultan ocupación del equipo y devuelven `null` cuando la operación ya tiene programación propia (`validar_ocupacion_inicio_operacion.sql:51-55`, `validar_ocupacion_inicio_reclamo.sql:52-56`). Resultado: se abre el checklist de un paso que ya está reservado por otro operador o con sesión en marcha.
- Datos remotos: `O-1126_20` IT01 DOB tiene reclamo `activo` de `alex` y la programación DOB-01 en `en_proceso`. El servicio ya calcula `puedeIniciar=false` y `motivoNoInicia='Otro operador tiene el proceso'` para ese proceso (`espacio-operador-servicio.ts:864-884`), pero el detalle no usa ese dato para el paso siguiente.

### Obs. 2 — Sin botón «Crear lote» en `O-1126_21`
- IT01 usa `LAM-CR-16` (calibre 16) e IT02 usa `LAM-CR-14` (calibre 14): material/calibre distintos.
- La regla vigente exige mismo material, calibre y proceso inicial para sugerir un lote (`agrupacion-corridas.ts:38-65`) y la RPC `crear_corrida` lo revalida. No es una regresión de render.
- Decisión del PO (2026-12-01): **mantener la regla** y explicar en pantalla por qué no hay botón.

## Alcance

1. `src/modulos/produccion/tipos/espacio-operador.ts`
   - Exportar `siguientePasoRuteo(proceso)` (primer paso no completado cuando el proceso está completo y no pertenece a un lote).
   - Exportar `mensajeProcesoNoInicia(proceso)`: `null` si `puedeIniciar`; si no, texto con causa y opciones (reserva de otro operador, sesión en marcha, equipo ocupado, motivo genérico).
2. `src/modulos/produccion/componentes/detalle-proceso-operador.tsx`
   - Nueva prop `procesoSiguiente?: ProcesoEspacioOperador | null` y `motivoSinLote?: string | null`.
   - Usar `siguientePasoRuteo`; si el paso siguiente no puede iniciarse, mostrar aviso `siguiente-proceso-no-inicia` con el mensaje (incluye opciones) en vez del botón.
   - Mostrar `motivoSinLote` como nota informativa cuando no hay sugerencia de lote.
3. `src/modulos/produccion/componentes/espacio-operador.tsx`
   - Calcular `procesoSiguiente` desde `procesos` y pasarlo al detalle.
   - Pasar `motivoSinLote` calculado con `motivoSinSugerenciaLote(detalleActual, procesos)`.
   - En `abrirInicio`, cortar antes de abrir el checklist si `!proceso.puedeIniciar`, con el mismo mensaje.
4. `src/modulos/produccion/componentes/pagina-mi-panel-operador.tsx`
   - Mismas tres integraciones; `motivoSinLote` se calcula sobre `misProcesos` (la misma lista que alimenta `sugerenciasDeAgrupacion`).
   - `prepararInicio` corta si `!proceso.puedeIniciar`.
5. `src/modulos/produccion/utilidades/agrupacion-corridas.ts`
   - Exportar `motivoSinSugerenciaLote(proceso, procesos)`: explica el choque de material/calibre con los demás ítems del mismo proceso inicial; `null` si no aplica.
6. Pruebas
   - `tests/unitarias/corridas-agrupacion.test.ts`: motivo con calibres distintos, `null` con mismos calibres, `null` sin compañeros.
   - `tests/unitarias/detalle-proceso-operador.test.ts`: siguiente paso reservado por otro → aviso y sin botón; siguiente paso libre → botón sigue; nota de motivo de lote.

## Exclusiones

- No se cambia la regla de material+calibre ni la RPC `crear_corrida` (decisión del PO).
- No se toca la RPC de ocupación ni migraciones: el servidor sigue siendo la autoridad final del inicio; este cambio evita ofrecer/abrir el checklist antes de tiempo.
- No se refactoriza el flujo de lotes ni el de cierre.
- No se incluyen cambios ajenos sin confirmar de `D:\ERP-CC`.

## Criterios de aceptación

1. Con el proceso anterior completo y el siguiente reservado por otro operador, la ficha muestra el aviso (nombra al reclamante y ofrece opciones) y no muestra el botón de inicio.
2. Si el siguiente paso ya tiene sesión activa, tampoco se ofrece el botón y el aviso lo explica.
3. Si el siguiente paso está libre, el botón «Iniciar proceso de X» sigue apareciendo y arranca el checklist.
4. Si el siguiente paso no se puede ubicar en el tablero, se conserva el comportamiento actual.
5. Un ítem de primer proceso con material/calibre distinto al de otro ítem de la orden muestra la explicación de por qué no hay «Crear lote».
6. Con material y calibre iguales, la sugerencia y el botón «Crear Lote» no cambian.
7. `tsc --noEmit`, ESLint del diff y escaneo de mojibake en verde.

## Verificación

- `pnpm exec tsc --noEmit`
- `pnpm exec eslint <archivos tocados>`
- `pnpm exec vitest run tests/unitarias/corridas-agrupacion.test.ts tests/unitarias/detalle-proceso-operador.test.ts tests/unitarias/espacio-operador.test.ts tests/unitarias/espacio-operador-tablero-ui.test.ts`
- Escaneo de secuencias de mojibake en los archivos del diff.
- Revisión manual descrita en el PR (ficha de CORTE LASER completo con DOB reservado/activo).

## Dependencias y orden

1. Utilidades y tipos (helpers puros + pruebas unitarias, TDD).
2. Detalle (props y render).
3. Padres (cálculo y guardas).
4. Registro durable (`errores.md`, coordinación) en el mismo PR.

## Riesgos

- El paso siguiente puede no estar en el tablero del operador (filtros por área): en ese caso se conserva el botón actual para no bloquear un flujo que hoy funciona.
- `puedeIniciar` también es `false` por falta de piezas del proceso previo; mostrar el motivo es correcto, pero debe verificarse que no aparezca justo después de completar el proceso anterior (la disponibilidad se calcula con `hechoPiezas` del previo menos lo consumido).

## Reconciliación de la auditoría adversarial (ciclo 1)

Hallazgos aceptados y cómo se corrigen en la implementación:

1. **Guarda muda (bloqueante).** La guarda `!proceso.puedeIniciar` no puede devolver `false` en silencio: fija `setEquipoOcupadoMensaje(mensajeProcesoNoInicia(proceso))`, que abre un diálogo visible, y el título/descripción del diálogo pasa a ser neutro («No se puede iniciar» / «No se abrió el checklist…»).
2. **Orden de la guarda.** Va al final de `abrirInicio`/`prepararInicio`, después de las RPC de ocupación y del reclamo, para no perder los mensajes ricos del servidor.
3. **`mi-panel` y procesos ajenos.** `procesoSiguiente` se busca en `procesos` (todo el tablero), no en `misProcesos` (`obtenerMisProcesos` excluye procesos reclamados por otros y ocultaría el caso de la Obs. 1). `motivoSinLote` sí usa `misProcesos`, la misma lista que alimenta las sugerencias.
4. **Motivo de lote falso.** `motivoSinSugerenciaLote` empieza por `motivoNoAgrupable` (reclamo, sesión, lote, sin calibre) y solo compara cuando el ítem es elegible; exige mismo `ordenId`, `secuencia === 1` y `procesoNombre`.
5. **Aviso sin salida.** `mensajeProcesoNoInicia` nombra al reclamante u operador, distingue pausa/avance pendiente/equipo ocupado y cierra con acciones (pedir liberación, continuar desde el tablero, reprogramar). El aviso incluye un botón «Ver proceso de …» que abre la ficha del paso siguiente.
6. **Fecha del siguiente paso.** `espacio-operador.onIniciarSiguiente` deja de reutilizar la fecha/turno del proceso anterior y usa `fechaInicioSugerida`/`turnoInicioSugerido` del paso siguiente (como ya hace `mi-panel`).
7. **Emparejamiento.** El paso se ubica por `partidaId === actual.partidaId && metaProcesoId === paso.id`; nunca por `proceso.id` (que es `claveOperacion`).
8. **Semántica de la prop.** `procesoSiguiente` ausente (`undefined`) o `null` conserva el botón actual; solo un proceso concreto con `puedeIniciar === false` lo reemplaza por el aviso. No se gatea por el `puedeIniciar` del proceso actual (los tests existentes dependen de ello).
9. **Ruido del aviso de lote.** La nota se suprime con sugerencia existente, `soloDetalle`, proceso no inicial o ítem ya en lote.

Trade-offs documentados: el helper de paso siguiente conserva la semántica actual («primer paso no completado») para no alterar el caso ya estabilizado de rutas con avance parcial; en piso el motivo de lote se evalúa sobre todo el tablero y en mi-panel sobre lo del operador, por lo que el mismo ítem puede verlo en una pantalla y no en la otra. La guarda de cliente no sustituye la autoridad del servidor: solo evita abrir el checklist con datos ya conocidos.

Verificación ampliada: agregar `tests/unitarias/mi-panel-operador-ui.test.ts`, `tests/unitarias/mi-panel-operador.test.ts` y `tests/unitarias/inicio-directo-mi-panel.test.ts`.

## Reconciliación de la revisión del diff (ciclo 2)

1. **Equipo ocupado**: el servicio calcula `equipoOcupadoPor` después de `puedeIniciar` y no lo niega, así que `mensajeProcesoNoInicia` ahora también considera ese caso (`puedeIniciar && !equipoOcupadoPor` para devolver `null`). La ficha del siguiente paso ya avisa y no ofrece el botón.
2. **Motivo real conservado**: el aviso del servicio manda; el lote se añade al final como salida en vez de sustituir la causa real (pausa con avance, sin piezas, orden inactiva).
3. **Motivo de lote honesto**: solo compara con compañeros que de verdad podrían agruparse; si el compañero ya está en lote, reclamado, sin piezas o sin calibre, no culpa al calibre. Se agrega el caso del propio ítem sin material confirmado.
4. **Diálogo neutral**: el contenedor compartido también recibe errores de reclamar/mover/cerrar, así que su título pasa a «No se pudo completar la acción» en vez de afirmar que se trataba del inicio.
5. **Paso siguiente**: se exige `secuencia > proceso.secuencia` para no proponer una operación anterior que quedó incompleta.
6. **Datos remotos**: `O-1126_21` no tiene reclamos activos en IT01 ni IT02; el caso se observa en el tablero de piso y la nota se evalúa sobre `procesos`.
7. **Registro**: se corrigió un carácter de control en `errores.md` y el texto de pruebas para que refleje lo realmente cubierto.

Nota sobre fechas: el paso siguiente se abre con `fechaInicioSugerida`/`turnoInicioSugerido` (misma regla que mi-panel), que respeta la programación futura y nunca programa al pasado.
