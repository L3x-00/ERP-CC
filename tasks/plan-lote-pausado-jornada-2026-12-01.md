# Plan — Lote pausado por jornada en «Actualizar avance» (2026-12-01)

Nivel: **T3** — toca RPC de pausa y cierre, estado de corrida, permisos de
service_role y un flujo estabilizado de producción.

## Encargo del PO

Cuando un lote en proceso supera la jornada (8 h) y se pausa, debe seguir el
mismo flujo que un proceso independiente:

1. La pausa se aplica al lote **en conjunto**, no solo al ítem de la sesión.
2. El lote aparece en la columna **«Actualizar avance»** con acciones de avance
   para cada uno de sus ítems.
3. Al finalizar se usa el formulario de cierre del lote y se solicita el
   **motivo de las horas excedidas**, reutilizando el flujo de pausa por jornada
   de un proceso simple.

Decisión de producto confirmada por el PO: se usa el formulario actual de cierre
del lote (piezas, minutos, primera pieza y consumo por ítem), no un botón
independiente por ítem.

## Exclusiones

- No se reescribe el motor de pausa por jornada acumulada (cálculo binario del
  corte) ni el tope de 8 h.
- No se cambia el flujo de procesos simples.
- No se toca el banner de equipo ocupado de los lotes planificados (ya
  corregido en #384).
- `cerrar_sesion_lote` conserva su firma y su lógica de cierre; solo se amplía
  para aceptar la pausa automática por jornada y reactivar la sesión dentro de
  la misma transacción.
- La pausa manual de un lote y el cierre de un lote nunca pausado quedan igual.

## Causa localizada

- `pausar_sesiones_jornada_excedida` (`20261119150000_c27...sql:16-153`) pausa
  la única sesión de la corrida, marca `pendiente_actualizacion_avance=true` y
  `motivo_pausa_codigo='FIN_JORNADA'`, pero **no cambia `corridas.estado`**.
  Por eso el lote sigue percibiéndose como `EN_PROCESO`.
- `columnaOperadorLote` (`utilidades/columna-lote.ts:26`) solo mira
  `EstadoCorrida`; no consulta la sesión. El lote no puede caer en
  `actualizar_avance`.
- `vista-kanban-operador.tsx:69` filtra las tarjetas de los ítems del lote solo
  en `bandeja/en_proceso/pausada`; en `actualizar_avance` deja visible el ítem
  representante y oculta el resto.
- `cerrar_sesion_lote` exige `estado_sesion='activa'`
  (`20261130120000_cierre_lote_por_item.sql:389,503`). La sesión pausada por
  jornada no puede cerrarse desde el formulario del lote.
- `registrar_motivo_exceso_sesion` (`20261120150000_c31...sql:56`) exige sesión
  `activa`; el motivo C31 no puede registrarse antes de reabrir la sesión.

## Resolución de la auditoría adversarial (2026-12-01)

Se descartó la RPC de reapertura separada. Sus dos bloqueadores eran reales:
el barrido de jornada vuelve a pausar una sesión `activa` y borra
`fecha_fin_declarada`, y un cierre fallido dejaba la sesión `activa` sin
manera limpia de reintentar. El diseño final:

- **Cierre transaccional**: `cerrar_sesion_lote` acepta la sesión `pausada` con
  `pendiente_actualizacion_avance=true`, y dentro de la **misma transacción**
  copia el corte a `fecha_fin_declarada`, pone `fecha_fin = NULL` (una sesión
  activa no puede tener fin por constraint), limpia el pendiente y la deja
  `activa` justo antes de llamar a `cerrar_sesion_trabajo_operador`. Si algo
  falla, todo revierte y la sesión sigue pausada/pendiente.
- **Barrido protegido**: `pausar_sesiones_jornada_excedida` excluye sesiones con
  `fecha_fin_declarada` no nula y revalida esa condición en el `UPDATE`, para no
  borrar una hora real ya capturada por el operador.
- **Sin doble conteo**: `horas_netas_operador_dia` cuenta sesiones `pausada`;
  por eso la reactivación ocurre antes del cierre, en la misma transacción.
- **Sin cambios de firma**: `pausar_sesiones_jornada_excedida` conserva su
  `RETURNS TABLE`; `corrida_id` solo se lee dentro del bucle.
- **Lock canónico**: el barrido bloquea `corridas` después de la programación y
  antes de la sesión, y solo marca `PAUSADA` si no queda otra sesión activa en
  la corrida (mismo criterio que `cerrar_sesion_trabajo_operador`).
- **Un solo camino**: cuando `pendienteActualizacionAvance` es verdadero, la
  ficha del lote oculta «Continuar sesión pausada» y solo ofrece el cierre; la
  tarjeta del lote en «Actualizar avance» abre directamente el formulario.
- **Motivo (B4)**: el paso C31 se pide **solo** en la pausa automática por
  jornada (`pendienteActualizacionAvance`), que es el caso que reportó el PO;
  no se activa por superar el estimado de un lote que nunca se pausó. No se
  ofrece `horaFin` en ese cierre: el corte de la jornada es la hora válida, así
  que no hay callejón sin salida por `horas_extra_sin_autorizacion` (B5).

## Cambios (orden por dependencia)

### 1. Base de datos (migración local nueva)

`supabase/migrations/20261201090000_lote_pausado_jornada_cierre.sql`:

- `pausar_sesiones_jornada_excedida`: redefinir para leer `sesion.corrida_id`,
  bloquear la corrida en orden canónico y marcarla `PAUSADA` solo si estaba
  `EN_PROCESO` y no queda otra sesión activa.
- `registrar_motivo_exceso_sesion`: aceptar sesión `pausada` únicamente con
  `pendiente_actualizacion_avance=true` y del mismo operador.
- `cerrar_sesion_lote`: aceptar la sesión `pausada` pendiente y reactivarla
  dentro de la transacción antes del cierre principal.

### 2. Servicio

`sesiones-servicio.ts` (`cerrarSesionTrabajoServicio`):

- sin llamadas nuevas: el formulario del lote pausado **no envía `horaFin`**
  (el corte lo fija la RPC), así que no pasa por `registrar_hora_fin_sesion`.

### 3. Proyección y columna

- `SesionLote` (`tipos/corridas.ts`): agregar `fechaFin`.
- `lotes-tablero-servicio.ts`: poblar `fechaFin` desde `fecha_fin`.
- `columnaOperadorLote(estado, pendienteActualizacionAvance?)`: devolver
  `actualizar_avance` cuando el pendiente sea verdadero y la corrida no esté
  `COMPLETADA`/`CANCELADA`; el resto igual.
- `vista-kanban-operador.tsx`: pasar el pendiente de `lote.sesion`; incluir
  `actualizar_avance` en `columnasConLote` para no duplicar las tarjetas de los
  ítems del lote.

### 4. UI

- `dialogo-detalle-lote.tsx`: cuando la sesión está pendiente de actualización,
  habilitar «Actualizar avance y finalizar» aunque el lote esté `PAUSADA`,
  mostrar un aviso y **ocultar** «Continuar sesión pausada» (un solo camino).
- `espacio-operador.tsx`: la tarjeta del lote en «Actualizar avance» abre
  directamente `DialogoCierreLote`.
- `dialogo-cierre-lote.tsx`:
  - usar `sesion.fechaFin` (no `ahora`) para calcular minutos y para el texto de
    tiempo cuando la sesión quedó pausada por jornada;
  - no ofrecer «Hora real de fin» en ese caso: el corte de la jornada manda;
  - agregar el paso C31 de motivo (OLVIDE_CERRAR / OTRO con detalle ≥ 10) solo
    cuando `pendienteActualizacionAvance` es verdadero;
  - enviar `motivoExceso`/`detalleExceso` y nunca `horaFin` en ese cierre;
  - mensaje accionable si el servidor responde `horas_extra_sin_autorizacion`.

## Criterios de aceptación

- Tras la pausa automática, `corridas.estado` del lote queda `PAUSADA` y su
  tarjeta aparece en «Actualizar avance».
- En «Actualizar avance» ya no se duplican las tarjetas de los ítems: se ve la
  tarjeta del lote.
- Abrir el lote permite «Actualizar avance y finalizar»; el formulario de cierre
  muestra los ítems, calcula minutos con el corte de la jornada y pide el motivo
  antes de finalizar.
- El cierre deja la sesión `finalizada`, con piezas y consumo por ítem, y el
  motivo registrado.
- Un proceso simple y un lote no pausado conservan su comportamiento actual.

## Verificación

- pgTAP nuevo: `supabase/tests/lote_pausado_jornada_cierre.test.sql` (la pausa
  marca la corrida; el barrido respeta una hora de fin ya declarada; el motivo
  se registra sobre la pausa pendiente; el cierre del lote pausado usa el corte
  y deja la sesión finalizada; un segundo barrido no la toca).
- Unitarias focales: `columna-lote.test.ts`, `vista-kanban-operador-ui.test.ts`,
  `dialogo-detalle-lote-ui.test.ts`, `dialogo-cierre-lote.test.ts`.
- `pnpm typecheck`, lint de archivos tocados, escaneo de mojibake.
- Suites completas de unitarias, pgTAP e integración (el plan de CI clasifica
  una migración como capa total); E2E queda a cargo del CI.

## Riesgos

- El cierre usa el corte registrado por la pausa automática; si por una
  corrección manual la jornada aún se excediera, el cierre exige autorización y
  el mensaje guía a justificarla desde la ficha del proceso.
- El estado `PAUSADA` de la corrida convive con `pendiente_actualizacion_avance`
  como fuente de verdad de la columna; la UI prioriza el pendiente.
- Cualquier sesión pausada que no sea automática por jornada conserva el flujo
  actual y no puede cerrarse por el formulario del lote.
