# Plan: cierre de lote en un solo formulario, con trazabilidad por ítem — 2026-11-30

**Estado:** propuesta v3, sin código. Tres ciclos de auditoría adversarial
cerrados; pendiente de las decisiones del PO (§2) para autorizar la
implementación.
**Clasificación:** T3 (regla de negocio de lotes, cierre, avance y consumo,
UI de piso y pruebas).
**Entrada:** observaciones del cliente, auditoría adversarial ciclo 1 y ciclo 2.

---

## 0. Encargo del PO (en lenguaje sencillo)

«Cuando termino un lote, el cierre no puede ser un rompecabezas. Quiero **un
solo formulario** donde quede registrado, **por cada pieza del lote**:

- cuántas piezas se hicieron,
- cuánto tiempo tomó,
- qué pausas hubo,
- qué material se consumió,

y que todo quede amarrado a la sesión y al lote, sin abrir fichas de una en una
ni activar casillas técnicas.»

Además: el lote no debe manejarse con tecnicismos. Si el operador trabajó los
ítems juntos, el formulario debe dar eso por hecho.

---

## 1. Lo que descubrimos (evidencia, solo lectura)

1. **El lote de Planeación crea una programación por ítem, con recurso, fecha,
   turno y horas propios de cada uno.**
   La RPC lee esos datos por ítem
   (`supabase/migrations/20261128150000_lote_desde_planeacion.sql:79-86`),
   valida capacidad por ítem (`:130-141`) e inserta una fila en
   `programacion_areas` por ítem (`:143-149`). La UI manda el recurso y la
   fecha sugeridos de cada partida
   (`src/modulos/planeacion/componentes/operacion-planeacion.tsx:619-627`).
2. **El lote del operador no crea programaciones.**
   `crear_corrida` solo agrupa partidas en la corrida
   (`supabase/migrations/20261125130000_c2_corridas_lote_elegibilidad.sql:99-149`);
   valida material, calibre, proceso y grupo de equipo, pero no recurso, fecha
   ni turno, porque esos datos no existen todavía. El lote se crea desde
   `src/modulos/produccion/acciones/crear-lote-operador.ts:57-62`.
3. **Al iniciar se abre una sola sesión, atada al primer ítem.**
   `iniciar_sesion_trabajo_operador` inserta una sola fila en
   `sesiones_trabajo` (`supabase/migrations/20261123000000_operador_inicia_sin_liberacion.sql:280-283`)
   y bloquea en orden partida → orden → operador → programación → recurso →
   corrida → sesión (`:51-57`, `:75-79`, `:88-96`, `:102-107`, `:126-129`,
   `:148-152` para la corrida; la sesión se inserta en `:280-283`).
4. **Pausar y reanudar crea una sesión nueva.**
   `reanudar_sesion_trabajo_a20` llama a `iniciar_sesion_trabajo_operador`
   (`supabase/migrations/20261121060000_plan3_pausa_administrativa.sql:94-99`).
   La pausa guarda `fecha_fin`, motivo y el avance de esa sesión
   (`supabase/migrations/20261121030000_crit2_reclamo_por_operacion.sql:787-794`);
   la reanudación abre otra fila con nueva `fecha_inicio`.
5. **"Finalizar sesión" en la ficha del lote no cierra: desvía.**
   El botón aparece siempre, incluso en `PAUSADA`
   (`src/modulos/produccion/componentes/dialogo-detalle-lote.tsx:257-266`), y
   llama a `onFinalizar`; el espacio del operador lo traduce en
   `abrirItemDelLote(...)`
   (`src/modulos/produccion/componentes/espacio-operador.tsx:1015`). El aviso
   lo confirma (`dialogo-detalle-lote.tsx:279-281`).
6. **El cierre integrado existe, está escondido, es parcial y exige sesión
   activa.**
   La casilla `integrada` inicia en `false`
   (`src/modulos/produccion/componentes/detalle-proceso-operador.tsx:432-434`);
   con más de un ítem se envían `itemsIntegrados`
   (`detalle-proceso-operador.tsx:1193-1266`) y el servicio elige
   `cerrar_sesion_integrada`
   (`src/modulos/produccion/servicios/sesiones-servicio.ts:554-569`). Esa RPC
   exige `estado_sesion = 'activa'`
   (`supabase/migrations/20261106180000_b7_consumo_motivo.sql:547-549`).
7. **La primera pieza se aprueba por ítem y vive en otra acción.**
   `privado.primera_pieza_aprobada` exige una inspección `APROBADA` por cada
   ítem (`supabase/migrations/20261125140000_c3_primera_pieza_por_item.sql:16-35`).
   La inspección se registra con `registrar_inspeccion_b2`
   (`supabase/migrations/20261106140000_b2_produccion_calidad.sql:621-798`), que
   permite aprobar ítems extra sin sesión activa (`:677-695`). El diálogo ya
   permite elegir el ítem (`detalle-proceso-operador.tsx:3540-3567`).
8. **Avance por ítem: un solo registro por sesión.**
   `registros_avance_partida` tiene un índice único por `sesion_trabajo_id`
   (`supabase/migrations/20260814044158_fase_7_motor_sesiones.sql:14-16`). Los
   ítems extra se registran con `sesion_trabajo_id = NULL` vía
   `privado.registrar_avance_corrida_b4`
   (`supabase/migrations/20261106150000_b4_corridas_integradas.sql:230-236`).
   La tabla no tiene `corrida_id` (`20260812052820_endurecimiento_seguridad_realtime.sql:214-223`).
9. **Lo que hoy sí se reparte por ítem:** piezas y minutos opcionales en
   `sesion_item_tiempos`, atados a **una** sesión
   (`supabase/migrations/20261104120000_c13_4_corrida_integrada.sql:10-26`), y el
   avance de los ítems extra (`b7_consumo_motivo.sql:622-633`).
10. **Lo que hoy NO se reparte por ítem:**
    - **Tiempo:** se calcula solo con la sesión que se cierra (`b7:567-568`).
    - **Pausas:** no hay tabla de historial; el motivo vive en cada fila de
      `sesiones_trabajo` que quedó pausada.
    - **Consumo:** se registra una sola vez, contra la partida principal
      (`b7:617-620` y `469-478`), aunque el material pertenezca a otro ítem.
    - **Programaciones de los ítems extra:** no se resuelven al cerrar.
11. **Material: hay dos columnas distintas.**
    `partidas_orden_produccion.material_id` apunta a la tabla legacy `materiales`
    (`20260812000000_fase_5_ordenes_produccion.sql:117`) y es lo que lee la
    tarjeta del lote (`src/modulos/produccion/servicios/lotes-tablero-servicio.ts:136-140`).
    El consumo real usa `catalogo_material_id`
    (`20261106140000_b2_produccion_calidad.sql:105-129`).
12. **Material del cliente no exige consumo valorizado.**
    `partida_requiere_consumo_material` devuelve `false` si no hay
    `catalogo_material_id` o si el cliente aporta el material
    (`b2_produccion_calidad.sql:111-120`). El registro de consumo exige material
    de catálogo activo con costo vigente (`b7:446-455`).
13. **Restricción física:** el índice único de recurso activo
    `idx_programacion_areas_candado_recurso_activo`
    (`supabase/migrations/20260813201729_fase_6_planeacion_base.sql:117-119`).
14. **El cierre actual hace mucho más que cerrar.** Calcula jornada y horas
    extra (`crit2:653-700`), marca autorizaciones `USADA` (`:781-785`), actualiza
    `tiempo_real_minutos` (`:797`), resuelve programaciones por metas/secuencia
    (`:801-865`), escribe `registros_tiempo_operador` (`:866-871`) y cambia el
    estado de la corrida y de la orden (`:873-909`). Reimplementarlo sin copiar
    esos efectos rompe controles.

### Consecuencia

La idea literal «cada ítem con su propia sesión» **no es viable**: el lote es
una operación física con un equipo compartido y las horas se duplicarían. Lo
que falta es **repartir el detalle dentro de las sesiones del lote**. Es la
Opción B reconciliada.

---

## 2. Decisiones que requiere el PO antes de codificar

| # | Decisión | Recomendación |
|---|---|---|
| D1 | ¿Un lote de Planeación puede mezclar recursos, fechas o turnos? | **No.** Un lote = un proceso, un recurso, una fecha y un turno. Si Planeación necesita dos máquinas, crea dos lotes. El lote del operador no crea programaciones: se trabaja en su máquina y se valida que los ítems no tengan programaciones activas en otro recurso. |
| D2 | ¿La primera pieza por ítem se captura dentro del formulario del lote? | **Sí**, con el mismo diálogo de inspección reutilizado y una fila por ítem. |
| D3 | ¿El tiempo por ítem es obligatorio? | **Sí para lotes de 2+ ítems**, con un botón «Repartir el tiempo de esta sesión». La suma no puede superar el tiempo de la sesión activa. |
| D4 | ¿Las pausas se atribuyen a un ítem? | **No en este corte.** Se muestran como historial del lote. Atribuirlas a un ítem exige una tabla nueva (fase 2). |
| D5 | ¿Se registra consumo de material del cliente? | **No valorizado.** El formulario lo muestra como «material del cliente» y controla la cantidad por piezas; no inventa costo ni toca catálogo. |

---

## 3. Decisión propuesta (Opción B reconciliada)

**Un lote = un bloque de trabajo en un equipo. Se cierra con un solo formulario
que reparte piezas, tiempo, consumo y primera pieza por ítem, y muestra las
pausas del lote. Las programaciones de todos los ítems quedan resueltas al
cerrar.**

Reglas de producto:

1. **El lote se cierra desde el lote**, no desde la ficha de un ítem.
2. **El cierre integrado es el comportamiento normal** cuando el lote tiene 2+
   ítems; desaparece la casilla técnica `integrada`.
3. **Cada ítem captura:** piezas **de esta sesión** (no acumuladas), minutos de
   esta sesión, primera pieza (aprobar/rechazar) y consumo si el ítem lo
   requiere. El formulario muestra además el total acumulado del lote, de solo
   lectura.
4. **Las pausas se muestran una sola vez para el lote**, leídas del historial de
   sesiones pausadas de la corrida.
5. **Al cerrar, los ítems extra también se resuelven:** avance, consumo y
   programación.
6. **Sin tecnicismos en pantalla:** «lote», «ítems del lote», «pausas del lote».

### Por qué «piezas de esta sesión» y no «total del lote»

Una pausa ya registra las piezas producidas en esa sesión y las suma a la
partida (`crit2:787-794`). Si el formulario pidiera el total y el cierre lo
insertara de nuevo, el ítem principal se sumaría dos veces. Por eso:

- el campo captura el **delta de la sesión activa**;
- el formulario muestra el **acumulado del lote** (sesiones pausadas + delta) de
  solo lectura;
- los ítems extra no tienen avance previo, así que su delta es su total.

---

## 4. Alcance técnico

### 4.1 Precondición de datos (D1)

- **`crear_lote_y_programar_planeacion`**: validar que todos los ítems
  compartan `recurso_id`, `fecha` y `turno`; si no, devolver
  `lote_recursos_distintos` con un mensaje claro. Se mantiene la capacidad por
  ítem y el índice único de recurso.
- **UI de Planeación** (`operacion-planeacion.tsx`) y agrupación de sugerencias:
  incluir recurso/fecha/turno en la clave de agrupación y avisar antes de
  enviar.
- **`crear_corrida` (lote del operador)**: no exige programaciones porque no las
  crea; se agrega una validación al cerrar: si un ítem extra tiene una
  programación activa en otro `recurso_id` que el de la sesión, el cierre lo
  rechaza con `item_en_otro_recurso` y un mensaje que indica crear un lote
  aparte.
- **Datos existentes:** no se reescriben. Los lotes históricos con varios
  equipos **no usan el formulario nuevo en este corte**: siguen con el cierre
  por ítem actual, porque la primera pieza se exige para toda la corrida y un
  cierre parcial fallaría. Se documenta como excepción y se propone un plan
  aparte para separarlos en Planeación.

### 4.2 UI

- **Nuevo componente**
  `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx`:
  - encabezado: lote, operador, hora de inicio del lote y un solo cronómetro
    en vivo;
  - tabla de ítems: código, material visible, **piezas de esta sesión**, total
    acumulado, minutos de esta sesión, primera pieza, consumo (material, usada,
    merma, motivo);
  - botón «Repartir el tiempo de esta sesión»;
  - sección «Pausas del lote» de solo lectura (motivo, nota y hora de cada
    pausa), visible solo cuando el lote tiene pausas;
  - pie: nota general y botón «Finalizar lote».
- **`espacio-operador.tsx`**, **`pagina-mi-panel-operador.tsx`** y
  **`panel-operador-produccion.tsx`**: cuando la operación es un lote, abren el
  formulario del lote; para ítems sueltos se conserva el cierre actual. Hoy
  `panel-operador-produccion.tsx` tiene su propio formulario y no usa
  `itemsIntegrados`; se conecta al mismo componente para no dejar dos caminos.
- **`dialogo-detalle-lote.tsx`**: «Finalizar sesión» se deshabilita en `PAUSADA`
  con el texto «Continúa la sesión pausada para finalizar». La RPC mantiene el
  rechazo `sesion_no_activa` aunque la UI falle.
- **`detalle-proceso-operador.tsx`**: se retira la casilla `integrada`; el
  diálogo de primera pieza se extrae a un componente compartido.
- **Material visible:** la tarjeta y el formulario leen `catalogo_material_id`
  (con respaldo a `material_id` solo para mostrar texto).

### 4.3 Servidor (una sola acción, sin caminos paralelos)

- `src/modulos/produccion/validaciones/produccion.ts`: `itemsIntegrados` agrega
  `consumo` (uno por ítem, **opcional** en el esquema para no romper
  llamadores); la obligatoriedad por ítem la decide la RPC según
  `partida_requiere_consumo_material`. **No** se agrega `primeraPieza` al
  payload: la inspección se registra antes con su propia acción y la RPC solo
  revalida.
- `src/modulos/produccion/tipos/corrida-integrada.ts`: `ItemIntegrado` agrega
  `consumo`.
- `src/modulos/produccion/servicios/sesiones-servicio.ts`: cuando hay 2+ ítems,
  llama a `cerrar_sesion_lote`; conserva el guardado previo de hora de fin
  (`sesiones-servicio.ts:535-543`) y de motivo de exceso.
- `src/modulos/produccion/acciones/cerrar-sesion-operador.ts`: sin cambio de
  contrato externo; sigue siendo el único punto de cierre del operador.
- **Primera pieza en dos fases:** el formulario llama a
  `registrarInspeccionAccion` por ítem antes de cerrar; solo habilita
  «Finalizar lote» cuando todos los ítems que la requieren están aprobados.

### 4.4 Base de datos (una migración nueva)

`supabase/migrations/20261130XXXXXX_cierre_lote_por_item.sql`:

1. **`public.cerrar_sesion_lote(p_sesion_id, p_items jsonb, p_notas, p_actor_id)`**:
   - no recibe hora de fin: se guarda antes con la ruta C20 existente;
   - **toma todos los locks en el orden canónico** antes de tocar nada:
     partidas por `id` ASC → órdenes por `id` → operador → metas de proceso por
     `id` → programaciones por `id` → recursos por `id` → corrida → sesiones por
     `id`. Las metas se incluyen porque `registrar_avance_corrida_b4` y el
     cierre las bloquean;
   - **valida la primera pieza de todos los ítems del lote antes de escribir**
     (la RPC de cierre la revalida; la inspección se registró en la fase previa);
   - **registra el consumo de todos los ítems, incluido el principal**, con la
     función nueva, antes de cerrar. El trigger `validar_consumo_cierre_b2`
     exige consumo cuando la sesión declara piezas y la partida lo requiere
     (`supabase/migrations/20261119180000_c31_pausa_orden_terminada_sin_consumo.sql:28-32`
     y `:49-53`), y `cerrar_sesion_trabajo_operador` no lo inserta;
   - **después registra el avance de los ítems extra** con
     `registrar_avance_corrida_b4` (ya con locks y consumo asentados);
   - luego llama a **`cerrar_sesion_trabajo_operador` para el ítem principal**,
     sin reimplementarlo: así conserva jornada, horas extra, autorizaciones,
     `tiempo_real_minutos`, `registros_tiempo_operador`, estado de corrida y de
     orden;
   - por último actualiza la programación de cada ítem extra con la regla de
     §4.4.5;
   - guarda `sesion_item_tiempos` de la sesión activa (piezas y minutos
     capturados), igual que hoy;
   - valida minutos contra las horas netas de **la sesión activa** (no contra el
     acumulado), para no romper la distribución de costo por ítem
     (`src/modulos/cierres/servicios/cierre-administrativo-servicio.ts:231-250`);
   - devuelve el cierre y el detalle por ítem.
2. **`privado.registrar_consumo_item_lote(...)`**: valida el material de **esa**
   partida (`catalogo_material_id`), que el ítem requiera consumo
   (`partida_requiere_consumo_material`) y que no exista ya un consumo para esa
   partida; inserta con `partida_id`, `sesion_id`, `corrida_id`, material de
   catálogo, costo congelado y motivo. El principal usa el mismo camino: el
   `material_id`/`motivo` que hoy viaja suelto se enruta a esta función.
3. **Avance de ítems extra:** se conserva `sesion_trabajo_id = NULL` por el
   índice único (`20260814044158_fase_7_motor_sesiones.sql:14-16`). La
   trazabilidad se lee de `sesion_item_tiempos` (sesión + partida) y de
   `registros_consumo_material` (partida + sesión + corrida). **No** se agrega
   `corrida_id` a `registros_avance_partida`: evita tocar tipos generados,
   llamadores y pruebas legacy.
4. **`cerrar_sesion_integrada` queda como camino legacy**, sin cambio de firma
   ni semántica, para no romper llamadores ni las pruebas `b4` y `c13_4`. La app
   deja de usarla para lotes nuevos; se marca con comentario `LEGACY` y no se
   reimplementa.
5. **Resolución de programaciones de los extra:** se resuelve la meta con
   `privado.meta_proceso_corrida_b4` y se marca `completada` si la suma de
   avances de **esa meta** alcanzó `meta_piezas`; si no, `programada`. No se usa
   `partida_produccion_completa` (exige todas las metas y dejaría reprocesable
   una operación ya terminada) ni la variable local `es_ultima_secuencia` del
   cierre. Si el ítem tiene una programación activa en otro recurso, se rechaza
   antes de escribir con `item_en_otro_recurso`.
6. **Material del cliente:** si `partida_requiere_consumo_material` es `false`,
   el ítem no exige consumo y el formulario lo indica.
7. **Horas extra:** se conserva el guardado previo de `motivoExceso` y la
   validación que ya hace `cerrar_sesion_trabajo_operador`.
8. **Seguridad:** `SECURITY DEFINER`, `search_path = ''`, `REVOKE` de
   `PUBLIC/anon/authenticated`, `GRANT EXECUTE` solo a `service_role`.
9. **Orden de locks y concurrencia:** el orden canónico es el del inicio real.
   Se agregan pruebas de concurrencia **inicio vs cierre** y **cierre vs cierre**;
   no se anida el cierre viejo después de locks invertidos.

### 4.5 Pruebas

- **pgTAP nuevo** `supabase/tests/cierre_lote_por_item.test.sql`:
  - 3 ítems con materiales distintos: cada consumo queda en su partida, sesión y
    corrida;
  - minutos que superan la sesión activa → error; minutos válidos → pasa;
  - material de un ítem usado en otro → error;
  - ítem que requiere consumo y no lo trae → error;
  - **el ítem principal que requiere material y trae su consumo** cierra sin
    `consumo_material_requerido`;
  - ítem extra con su meta de corrida completa y metas posteriores pendientes
    queda `completada` (no `programada`);
  - ítem con material del cliente → no exige consumo;
  - **lote con pausa + reanudación + cierre final:** `cantidad_producida` y
    `registros_avance_partida` no se duplican y reflejan la suma de sesiones;
  - cierre deja todas las programaciones resueltas;
  - ítem con programación activa en otro recurso → `item_en_otro_recurso`;
  - lote pausado rechazado con mensaje claro;
  - repetición del cierre → `sesion_no_activa`.
- **Regresión** de `supabase/tests/c13_4_corrida_integrada.test.sql` y
  `supabase/tests/b4_corridas_integradas.test.sql`, sin cambios de contrato.
- **Regresión de efectos del cierre:** horas extra/jornada, autorización
  `USADA`, `tiempo_real_minutos`, `registros_tiempo_operador`, estado de orden y
  corrida.
- **Unitarias**: actualizar
  `tests/unitarias/detalle-proceso-operador.test.ts:367-393` (ya no existe la
  casilla `corrida-integrada`) y confirmar
  `tests/unitarias/produccion-esquemas.test.ts:124-136` (nuevos campos
  opcionales).
- **Integración**: acción de servidor con lote de 2+ ítems y consumo por ítem.
- **E2E** `tests/e2e/lotes-ciclo-completo.spec.ts`: iniciar lote, pausar,
  continuar, finalizar desde la tarjeta, capturar piezas/minutos/consumo/primera
  pieza por ítem, ver las pausas y el lote cerrado.
- **Concurrencia:** inicio vs cierre y cierre vs cierre.
- **Gates**: `tsc`, ESLint acotado, Vitest focal + suite, pgTAP, integración,
  E2E y escaneo de mojibake.

### 4.6 Documentación

- `content/docs/` del manual: capítulo de lotes con el nuevo cierre, la regla de
  un solo equipo por lote de Planeación, el reparto de tiempo y el material del
  cliente.
- `errores.md`: caso nuevo (cierre desviado, consumo atribuido al principal,
  doble conteo tras pausa y lotes con varios recursos).
- `docs/CUELLOS-DE-BOTELLA.md`: fallos nuevos de migración, CI o concurrencia.
- Memoria: `.ai-shared/memory/PROJECT_STATE.md` y ADR «una sesión activa por
  lote, detalle por ítem, un solo recurso por lote de Planeación».

---

## 5. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Doble conteo de piezas tras pausa | Se captura el delta de la sesión activa; el acumulado es de solo lectura; pgTAP de pausa + reanudación. |
| Duplicar horas al dar sesión por ítem | No se hace: una sesión activa por lote. |
| Pausas/reanudaciones con varias sesiones | El cierre suma para mostrar; valida minutos contra la sesión activa. |
| Romper la exclusividad del recurso | No se toca el índice; se exige un solo recurso por lote de Planeación. |
| Consumo mal atribuido | `partida_id`, `sesion_id` y `corrida_id` por ítem. |
| Ítems extra con programación colgada | Se resuelven en la misma transacción; si están en otro recurso, se rechaza con aviso. |
| Interbloqueo con 200 ítems | Orden canónico global y pruebas inicio vs cierre. |
| Repetir efectos del cierre | Se reutiliza `cerrar_sesion_trabajo_operador` para el principal; regresiones de horas extra y estados. |
| Material del cliente | No se valoriza; se controla por piezas. |
| Lote pausado | «Finalizar» deshabilitado; la RPC también rechaza. |
| Lotes históricos multi-recurso | No se reescriben ni usan el formulario nuevo; conservan el cierre por ítem actual. |
| Cambio de contrato | `cerrar_sesion_integrada` conserva firma y semántica; se agrega `cerrar_sesion_lote`. |

---

## 6. Exclusiones explícitas

- **No** se crea una sesión por ítem ni se cambia el modelo de sesiones.
- **No** se agrega pausa por ítem (fase 2 si el PO lo pide).
- **No** se reescriben lotes históricos ni datos existentes.
- **No** se cambia la regla de jornada, horas extra ni primera pieza (solo se
  reutilizan su validación y su diálogo).
- **No** se admite más de un material por ítem.
- **No** se valoriza material del cliente.
- **No** se aplica la migración en remoto; solo local, y el PO autoriza el
  remoto con su procedimiento.

---

## 7. Verificación de aceptación

1. Un lote de 2+ ítems, de un solo recurso/fecha/turno, se cierra desde la
   tarjeta del lote con un solo formulario.
2. Cada ítem queda con piezas de la sesión, total acumulado visible, minutos,
   primera pieza, consumo (si aplica) y avance propios, sin doble conteo.
3. El consumo de cada ítem aparece en su partida, su sesión y su corrida.
4. La suma de minutos no supera el tiempo de la sesión activa.
5. Las pausas del lote se ven con su motivo y su hora.
6. Para lotes creados bajo D1, ninguna programación queda colgada. Los lotes
   históricos multi-equipo **no usan el formulario nuevo**: conservan el cierre
   por ítem actual y se tratan en un plan aparte.
7. Un ítem suelto conserva su cierre actual sin regresiones.
8. Un lote pausado no permite finalizar hasta continuar la sesión.
9. Gates de §4.5 en verde y sin mojibake.

---

## 8. Auditoría adversarial

### Ciclo 1 (2026-11-30)

| Hallazgo | Corrección |
|---|---|
| B1. Lote puede mezclar recursos/fechas/turnos | D1 + validación en Planeación + validación de recurso al cerrar. |
| B2. Pausa/reanudación crea varias sesiones | Delta de sesión, acumulado de solo lectura, historial de pausas. |
| B3. Lote `PAUSADA` no se puede cerrar | Botón deshabilitado y rechazo en la RPC. |
| B4. Primera pieza fuera del formulario | D2 + diálogo reutilizado en dos fases. |
| B5. Orden de locks indefinido | Orden canónico del inicio + pruebas de concurrencia. |
| B6. Consumo sin sesión/corrida | Se fijan `partida_id`, `sesion_id` y `corrida_id`. |
| B7. `material_id` vs `catalogo_material_id` | Lectura unificada y material del cliente excluido. |
| I1–I8, M1–M6 | Citas, pruebas, horas extra, pausas, un material por ítem y `panel-operador-produccion.tsx` incorporados. |

### Ciclo 2 (2026-11-30)

| Hallazgo | Corrección |
|---|---|
| B1. Doble conteo de piezas del principal | Se captura el delta de la sesión activa; el total del lote es de solo lectura; pgTAP de pausa + reanudación. |
| B2. Orden de locks corrida-primero invertía el inicio | Se usa el orden canónico del inicio: partidas → órdenes → operador → programaciones → recursos → corrida → sesiones. |
| B3. Índice único de avance por sesión | Extras con `sesion_trabajo_id = NULL`; la trazabilidad se lee de `sesion_item_tiempos` y del consumo. |
| B4. Reimplementar el cierre perdía efectos | Se reutiliza `cerrar_sesion_trabajo_operador` para el principal; regresiones de efectos. |
| B5. D1 no cubría la ruta del operador | `crear_corrida` no crea programaciones; se valida el recurso al cerrar y se rechaza `item_en_otro_recurso`. |
| IMPORTANTE 1. Primera pieza no se registra en el cierre | Flujo en dos fases con `registrarInspeccionAccion`. |
| IMPORTANTE 2. Compatibilidad de `cerrar_sesion_integrada` | No cambia: conserva firma, consumo principal y validación por sesión. |
| IMPORTANTE 3. Minutos con varias sesiones | Se validan contra la sesión activa; el acumulado es informativo. |
| IMPORTANTE 4. Material del cliente | D5: no se valoriza. |
| IMPORTANTE 5. Lotes históricos multi-recurso | Excepción redactada y criterio 6 ajustado. |
| IMPORTANTE 6. `panel-operador-produccion.tsx` | Se conecta al mismo formulario para lotes. |
| MENORES | Citas corregidas, campos opcionales en el esquema y rechazo de sesión inactiva. |

### Ciclo 3 (2026-11-30)

| Hallazgo | Corrección |
|---|---|
| B1. El consumo del ítem principal no se registraba antes del cierre | Se registra el consumo de **todos** los ítems, incluido el principal, antes de `cerrar_sesion_trabajo_operador`; pgTAP con principal que requiere material. |
| B2. La programación extra se resolvía por “partida completa” | Se resuelve por la meta de la corrida (`meta_proceso_corrida_b4` + suma de avances de esa meta); pgTAP con metas posteriores pendientes. |
| B3. El cierre parcial de lotes históricos chocaba con la primera pieza de toda la corrida | Los lotes históricos multi-equipo quedan fuera del formulario nuevo y conservan el cierre por ítem actual. |
| R1. Estado stale de corrida/orden | Extras y consumo se registran antes del cierre principal; las programaciones extra se actualizan después. |
| R2. Horas acumuladas | Se etiquetan como informativas y se validan minutos solo contra la sesión activa. |
| R3. `corrida_id` en avances | Se descarta la columna; la trazabilidad usa las tablas que ya tienen sesión y corrida. |
| R4. `primeraPieza` en el payload | Se elimina; la inspección se registra en su acción y la RPC solo revalida. |
| R5. Citas menores | Corregidas la del lock de sesión y la de `es_ultima_secuencia`. |

**Veredicto del ciclo 3:** con B1–B3 corregidos, la arquitectura es
implementable. No quedan bloqueantes estructurales; los riesgos residuales
(R1–R5) quedan cubiertos por el orden de operaciones y las pruebas de §4.5.
