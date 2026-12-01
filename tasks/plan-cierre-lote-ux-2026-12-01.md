# Plan — Cierre del lote pausado sin bloqueos y horas legibles (2026-12-01)

Nivel: **T3** — lógica de formulario, acciones de servidor y una migración que
habilita la justificación del exceso desde una pausa por jornada. No toca RLS,
permisos, dinero ni tablas nuevas. Supera la decisión de
`tasks/plan-admin-lote-cierre-jornada-2026-12-01.md` sobre «exigir confirmación»
cuando el último fin queda antes del corte.

## Observación del PO (normalizada)

1. Al finalizar el lote pausado el operador queda sin salida.
2. Los avisos se repiten: el bloque ámbar y el mensaje rojo dicen lo mismo.
3. Los errores no deben bloquear: deben ofrecer una solución.
4. Para el exceso de jornada el operador debe ver **cuándo se inició**, la
   **hora exacta del corte** y capturar la **hora real de término**.
5. El «Motivo del consumo de material del lote» debe ir después de los ítems y
   antes de «Pausas del lote».

## Evidencia real (remoto, 2026-12-01)

Sesión de `LAS09` (`24b01dec…`):

| Campo | Valor |
| --- | --- |
| `fecha_inicio` | `2026-12-01 04:12:24Z` |
| `fecha_fin` (corte) | `2026-12-01 11:26:30Z` |
| `estado_sesion` | `pausada` |
| `pendiente_actualizacion_avance` | `true` |
| `fecha_fin_declarada` | `null` |
| `horas_netas` | `7.24` |

El navegador del operador está en UTC-5 y el taller en `America/Tijuana`
(UTC-8). El encabezado mostraba `30 nov · 23:12` y `1 dic · 06:26`; el campo de
hora, interpretado en Tijuana, precargaba la misma hora en otra zona.

## Causas confirmadas

1. **Redondeo del prellenado** (`dialogo-cierre-lote.tsx:135`): `Math.round`
   convierte un corte de `11:26:30` en `11:27`, 30 s después del corte. El neto
   del día supera la jornada por centésimas y el servidor responde
   `horas_extra_sin_autorizacion`. Si el corte cae antes de `:30`, redondea
   hacia abajo y dispara la segunda confirmación.
2. **Sin salida real**: `justificar_horas_extra_operador` y
   `solicitar_horas_extra_operador` exigen `estado_sesion='activa'`; desde la
   pausa no se puede justificar ni solicitar. `justificar` además mide el exceso
   solo contra la sesión, no contra el día, y la RPC de cierre compara el día.
3. **Motivo que se pierde**: `cerrar-sesion-operador.ts:49` solo registra el
   motivo si llegan `motivoExceso` y `detalleExceso`, pero el esquema los hace
   opcionales e independientes.
4. **Avisos duplicados**: badge de cabecera + bloque ámbar + mensaje rojo.
5. **Zonas mezcladas**: `etiquetaFechaHora` usa la zona del navegador; los
   campos usan Tijuana.

## Decisión del PO

Cuando la hora real termine después del corte, **el operador justifica el
exceso y cierra** en el mismo intento, con la hora real capturada. No se le
obliga a declarar un fin anterior ni a esperar al administrador. Se conserva la
trazabilidad del motivo y de la hora real.

## Diseño

### 1. Migración `20261201180000_cierre_lote_justificacion_pausa.sql`

Nueva RPC `public.registrar_justificacion_cierre_sesion(p_sesion_id,
p_operador_id, p_actor_id, p_motivo)`:

- Acepta sesión `activa` o `pausada` con `pendiente_actualizacion_avance=true`.
- Usa `coalesce(fecha_fin_declarada, now())` como fin, igual que el cierre.
- Calcula el exceso **del día**: horas netas de esta sesión hasta el fin real +
  horas de las demás sesiones `pausada`/`finalizada` del día, menos la jornada
  del recurso/turno. Es la misma fórmula de `cerrar_sesion_trabajo_operador`.
- Si no hay exceso devuelve `autorizacion_id = NULL` sin error.
- Si el actor es el operador dueño crea/actualiza una autorización
  `JUSTIFICADA` atada a la sesión; si el actor es el administrador, `VIGENTE`
  con las horas exactas del exceso.
- `SECURITY DEFINER`, `search_path=''`, solo `service_role`.

No se cambian firmas existentes ni la RPC de cierre.

### 2. Acciones

- `cerrar-sesion-operador.ts` y `cerrar-sesion-supervisor.ts`: si el cierre es
  `finalizada` y trae `motivoExceso` + `detalleExceso`, primero registran la
  hora real declarada y luego llaman a la nueva RPC; después guardan el motivo
  y cierran. Si la RPC devuelve `NULL` (sin exceso) no crea autorización.
- `validaciones/produccion.ts`: `motivoExceso` exige `detalleExceso` en los
  esquemas de operador y supervisor (evita perder el motivo en silencio).

### 3. Diálogo de cierre

- **Una sola zona:** `etiquetaFechaHoraNegocio` para inicio, corte, pausas y
  mensajes. Las etiquetas dicen «hora del taller».
- **Un solo aviso:** se elimina el bloque ámbar duplicado; la cabecera muestra
  inicio y «Pausada por jornada · corte …». Si el último ítem queda antes o
  después del corte se muestra **una** nota informativa no bloqueante
  (`data-testid="nota-fin-corte"`, sin `role="status"`).
- **Un solo clic:** en pausa por jornada el motivo del exceso es un campo
  visible junto al pie, con `OLVIDE_CERRAR` preseleccionado y detalle
  automático. «Actualizar avance y finalizar» envía el cierre con el motivo.
- **Sin bloqueo:** si aun así el servidor responde
  `horas_extra_sin_autorizacion`, se muestra un bloque con «Usar el corte de
  jornada» (reaplica el prellenado con techo en el corte a **todas** las filas)
  y el formulario sigue editable.
- **Prellenado** con `Math.floor` al minuto, para no proponer un instante
  posterior al corte. Tope de 60 s para no mostrar la nota por diferencias de
  segundos.
- **Orden:** cabecera → ítems → motivo del consumo del lote → pausas del lote →
  motivo del exceso (si aplica) → nota general → mensajes → pie.
- El panel de motivo del cierre **normal** que supera el estimado se conserva,
  se dibuja junto al pie y hace scroll a la vista al abrirse.

### 4. Detalle del lote

`dialogo-detalle-lote.tsx` muestra corte e inicio en hora del taller para que la
tarjeta y el formulario coincidan.

## Archivos

- `supabase/migrations/20261201180000_cierre_lote_justificacion_pausa.sql` (nuevo).
- `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx`.
- `src/modulos/produccion/componentes/dialogo-detalle-lote.tsx`.
- `src/modulos/produccion/acciones/cerrar-sesion-operador.ts`.
- `src/modulos/produccion/acciones/cerrar-sesion-supervisor.ts`.
- `src/modulos/produccion/servicios/corridas-servicio.ts` y `servicios/indice.ts`.
- `src/modulos/produccion/validaciones/produccion.ts`.
- `src/modulos/produccion/utilidades/formato-operador.ts` (`hourCycle: 'h23'`).
- `tests/unitarias/dialogo-cierre-lote.test.ts`.
- `tests/unitarias/cerrar-sesion-supervisor-accion.test.ts`.
- `tests/e2e/lotes-ciclo-completo.spec.ts` (solo si cambia el cableado).
- `supabase/tests/` pgTAP focal de la nueva RPC.
- `errores.md`, `docs/CUELLOS-DE-BOTELLA.md` y el plan anterior.

## Criterios de aceptación

- Cerrar un lote pausado por jornada se logra con **un solo** clic, con el
  motivo preseleccionado y la hora real capturada.
- Un corte con segundos (`:30`) no genera un fin posterior al corte.
- El exceso posterior al corte se justifica y el cierre se completa sin
  intervención del administrador, dejando autorización y motivo trazables.
- No hay avisos duplicados ni un segundo «Finalizar».
- Inicio, corte, pausas y horas usan la hora del taller y coinciden.
- `horas_extra_sin_autorizacion` ofrece «Usar el corte» y no deja callejón sin
  salida.
- El motivo de consumo aparece después de los ítems y antes de las pausas.
- El cierre normal y el administrativo conservan su comportamiento; el
  administrativo autoriza con `VIGENTE` en nombre del administrador.

## Verificación

- `tsc --noEmit`, ESLint focal, escaneo de mojibake.
- Unitarias focales (diálogo, acción supervisor), luego suite completa.
- pgTAP focal de la RPC nueva en el stack local.
- E2E `lotes-ciclo-completo`.
- CI de 8 capas en verde.
- Migración remota y despliegue Cloudflare con la autorización permanente.

## Riesgos y deuda

- El operador puede justificar horas extra reales por sí mismo; es la decisión
  explícita del PO y el sistema ya lo permitía en sesiones activas (C15).
- Declarar un fin anterior al corte reduce las horas del día; ahora se avisa en
  vivo, sin bloquear.
- Las tarjetas del operador (`tarjeta-orden-operador`, `detalle-proceso-operador`)
  siguen usando la zona del navegador en otros textos; se documenta como deuda
  para no ampliar este corte.
