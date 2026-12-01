# Plan — Lote pausado en la vista admin y cierre por hora real (2026-12-01)

> **Superado parcialmente el 2026-12-01.** La decisión de pedir una segunda
> confirmación cuando el último fin queda antes del corte, y de bloquear el
> cierre cuando el fin real supera la jornada, se sustituyó por
> `tasks/plan-cierre-lote-ux-2026-12-01.md`: el operador ve inicio, corte y hora
> real, justifica el exceso en el mismo clic y siempre tiene salida. Este plan
> conserva el historial de la pausa por jornada y del cierre administrativo.

Nivel: **T3** — toca dos RPC de sesión (`registrar_hora_fin_sesion` y
`limpiar_hora_fin_sesion`), un backfill de `corridas.estado`, la cadena de cierre
administrativo (esquema, action, servicio), UI del tablero admin y el formulario
de cierre de lote. La relajación de predicados de estado en funciones
`SECURITY DEFINER` es una decisión de autorización: se trata con el rigor de T3
aunque no cambie firmas ni RLS. No toca dinero ni el motor de pausa por jornada
ya fusionado.

## Encargo del PO (normalizado)

### OBS-A — Tarjeta duplicada en el tablero de administración

Con un lote pausado por jornada, el tablero de Producción del administrador
muestra dos representaciones del mismo trabajo:

1. La tarjeta del **lote** en «En proceso» (corrida con estado viejo y contador
   vivo «11:55:01 / 0.25 h»).
2. La tarjeta de la **orden** en «Pausada» (derivada de la sesión pausada).

Regla pedida: **una sola tarjeta** del trabajo pausado. La vista del operador lo
resuelve en «Actualizar avance» con `columnaOperadorLote`; el tablero admin no
tiene esa columna, así que la tarjeta única debe quedar en «Pausada». El detalle
del lote pausado no debe mostrar un cronómetro corriendo; debe mostrar el corte
de jornada, como ya hace la ficha de la orden en pausa.

### OBS-B — Motivo de consumo duplicado en el cierre del lote

En el formulario de finalización, cada ítem del lote pide su propio «Motivo del
consumo». El motivo es el mismo para todos los ítems del lote: debe quedar **un
solo campo** y aplicarse a cada consumo.

### OBS-C — «Repartir el tiempo» y «Minutos de esta sesión» confunden

El cierre de lote pide minutos manuales por ítem y ofrece un botón para
repartirlos. El operador no sabe qué poner. Debe seguir la regla del **ítem
normal en proceso**: cuando el proceso supera su límite, se pide la **hora real
en que terminó** y el motivo «Olvidé cerrar la sesión»; el tiempo real se
registra **por ítem** porque el lote guarda minutos por ítem.

## Evidencia del estado real (remoto, 2026-12-01)

Consulta de solo lectura al proyecto enlazado para el lote `LAS09`:

| corrida.estado | sesión.estado | pendiente avance | fecha_fin (corte) | fecha_fin_declarada | horas_netas |
| --- | --- | --- | --- | --- | --- |
| `EN_PROCESO` | `pausada` | `true` | `2026-12-01 11:26:30Z` | `null` | `7.24` |

Conclusión: la pausa por jornada ocurrió **antes** del despliegue de la
migración `20261201090000`. La sesión quedó pendiente, pero la corrida conservó
`EN_PROCESO` porque el barrido que sincroniza `corridas.estado` no existía aún.
No es un fallo de la lógica nueva: es dato histórico sin backfill. La vista del
operador ya lo disimula con `columnaOperadorLote(..., pendiente)`, pero la del
administrador usa solo `corrida.estado` y por eso pinta el lote en «En proceso».

## Causas localizadas

### OBS-A

- `src/modulos/produccion/utilidades/columna-lote.ts:46` — `columnaAdminLote`
  solo mira `EstadoCorrida`; ignora `pendienteActualizacionAvance`.
- `src/modulos/produccion/componentes/kanban-produccion.tsx:157-161` — la orden
  y el lote se filtran por columna de forma independiente. La orden sigue
  apareciendo en «Pausada» (`obtenerEstadoKanbanProduccion`, líneas 129-137) y el
  lote en «En proceso» por el estado histórico de la corrida.
- `src/modulos/produccion/componentes/dialogo-detalle-lote.tsx:166-181` — el
  `ContadorSesionVivo` se pinta para cualquier lote `enCurso` con sesión, sin
  mirar `estadoSesion` ni `pendienteActualizacionAvance`. Por eso sigue corriendo
  aunque la sesión esté pausada.
- La vista del operador ya resuelve el caso:
  `vista-kanban-operador.tsx:80-83` pasa el pendiente a `columnaOperadorLote`.

### OBS-B

- `dialogo-cierre-lote.tsx:35-41,52-54` — `FilaItem.motivo` es por ítem.
- `dialogo-cierre-lote.tsx:543-552` — se renderiza un «Motivo del consumo» dentro
  de cada bloque de consumo.
- `dialogo-cierre-lote.tsx:304-316` — la validación y el payload usan
  `fila.motivo` por ítem.
- El servidor guarda el motivo por ítem (`registrar_consumo_item_lote`), pero
  acepta el mismo texto en todos; no hay que cambiar SQL.

### OBS-C

- `dialogo-cierre-lote.tsx:500-510` — campo «Minutos de esta sesión» por ítem.
- `dialogo-cierre-lote.tsx:435-446` — botón «Repartir el tiempo de esta sesión».
- `dialogo-cierre-lote.tsx:177-193` — `repartirTiempo()` reparte por partes
  iguales entre los ítems con piezas.
- El flujo del ítem normal ya tiene la regla correcta:
  `detalle-proceso-operador.tsx:957-1006` abre `dialogo-motivo-demora`, exige
  hora real con `OLVIDE_CERRAR`, valida con `resolverHoraFinSesion` y usa esa
  hora para el cierre. El cierre de lote no lo replica: solo pide motivo cuando
  `pendienteActualizacionAvance` y calcula minutos a mano.
- `cerrar_sesion_lote` ya valida los minutos contra
  `calcular_horas_sesion_trabajo(fecha_inicio, fecha_fin_declarada)`
  (`20261201090000:486-493`). Si logramos declarar el fin real, el servidor
  recalcula las horas del día y no hay que tocar el cuerpo de la RPC.
- `registrar_hora_fin_sesion` exige `estado_sesion = 'activa'`
  (`20261117000000:456-460`), por eso hoy **no se puede** declarar la hora real
  de un lote pausado antes de su cierre. Es el único bloqueo de servidor.

## Auditoría adversarial (ciclo 1, 2026-12-01)

Revisor con contexto fresco; no modificó archivos. Hallazgos y disposición:

| Hallazgo | Disposición |
| --- | --- |
| B1 prellenado futuro/posterior al corte o fin anterior silencioso | Techo `min(ahora-2m, corte)`, anclaje, advertencia y confirmación explícita |
| B2 ocultar la orden con fuente distinta a `lotesColumna` | Se calcula sobre el lote visible y se usa una sola lista por columna |
| B3 `gerente` con permiso ve la acción pero el action exige rol admin | UI y action gatean `rol admin` + `gestionar_produccion` |
| B4 `actorId` no cableado | Se pasa explícito `actorId: usuario.id` + prueba |
| A1 `limiteHoras = 0` sin base | Fallback al neto real repartido |
| A2 primer tramo absorbe setup | Aceptado y documentado; prueba con setup > 0 |
| A3 doble registro de hora real | Solo el servicio registra; el action propaga `horaFin` |
| A4 payload supervisor incompleto | Se define completo, `.min(2)` y gate a 2+ ítems |
| A5 motivo de exceso solo en pausa | Se dispara por neto > estimado/jornada |
| A6 caché del tablero admin | `invalidateQueries` en `onCerrado` |
| A7 pruebas de regresión de las RPC | Casos negativos y backfill idempotente añadidos |
| T1 backfill cambia datos históricos | Fixtures locales + revisión de `iniciar_sesion`; remoto con autorización |
| T2 redondeo por tramo | `floor` por tramo y tope `max(floor(neto*60),1)` |
| T3 pausa manual duplicada | Límite conocido documentado, fuera de este corte |
| T4 backfill no verificable en local con dato real | Fixtures sintéticos; `LAS09` se valida tras aplicar |

## Diseño propuesto

### 1. Admin: una sola tarjeta, la del lote en Pausada

- `columna-lote.ts`: `columnaAdminLote(estado, pendienteActualizacionAvance = false)`
  devuelve `pausada` cuando hay pendiente (salvo `COMPLETADA`/`CANCELADA`). No es
  idéntica a `columnaOperadorLote` (esa devuelve `actualizar_avance`), pero sí usa
  el mismo predicado de pendiente.
- `kanban-produccion.tsx`:
  - Pasa `lote.sesion?.pendienteActualizacionAvance === true` a `columnaAdminLote`.
  - Calcula `ordenesConLotePendiente` **sobre `lotesColumna` ya filtrado por
    `columnaActiva`**, no sobre la prop completa. Así, si la columna «Pausada»
    está apagada, el lote no se pinta y su orden tampoco desaparece.
  - Oculta la tarjeta de la orden solo cuando `orden.estadoKanban === 'pausada'`
    y su lote pendiente está visible en esa columna. Si la orden tiene otro
    proceso activo en «En proceso», su tarjeta se conserva.
  - Usa la misma lista `ordenesVisibles` para el render, la insignia de la
    columna, el resumen «X órdenes y Y lotes visibles» y el estado vacío.
  - Pasa a `TarjetaLote` un estado efectivo (`pendiente ? 'PAUSADA' : lote.estado`)
    para que la insignia diga «Pausada» y el encabezado «Lote pausado», aunque
    `corridas.estado` siga en `EN_PROCESO` por un dato previo al backfill.
- `dialogo-detalle-lote.tsx`:
  - El `ContadorSesionVivo` se pinta **solo** si `sesion.estadoSesion === 'activa'`.
  - Si está pausada, se muestra una insignia:
    - pendiente por jornada → «Pausada por jornada · corte {fechaFin}».
    - pausa manual → «Pausada {fechaFin}» + motivo.
  - Se conserva «Sesión iniciada …» y el tiempo acumulado.

### 1 bis. Admin también cierra el lote pausado por jornada (decisión del PO)

El servidor ya lo permite a medias: `cerrar_sesion_lote` autoriza a un actor con
`gestionar_produccion` distinto del operador
(`20261201090000_lote_pausado_jornada_cierre.sql:332-334`). Falta la cadena de
aplicación:

- `esquemaCerrarSesionSupervisor` (`validaciones/produccion.ts:129`): añadir
  `horaFin` e `itemsIntegrados` con la misma forma que `esquemaCerrarSesion`,
  incluido `.min(2)` y el mensaje claro para un lote incompleto. El payload
  supervisor completo es `sesionId`, `piezasProducidas` (las del ítem principal),
  `estadoDestino: 'finalizada'`, `itemsIntegrados`, `horaFin` y
  `motivoExceso`/`detalleExceso` cuando aplique.
- `cerrar-sesion-supervisor.ts`:
  - Mantener la autorización actual (`rol === 'admin'` **y**
    `can('gestionar_produccion')`). La UI debe gatear con el mismo criterio, no
    solo con el permiso: un `gerente` con `gestionar_produccion` no ve la acción.
  - Propagar `horaFin` al servicio; **no** registrar la hora por separado (evita
    doble RPC y una ventana intermedia). El servicio ya la registra antes de
    `cerrar_sesion_lote`.
  - Limpiar la hora declarada si el cierre falla, igual que el action de operador.
  - Pasar `itemsIntegrados` y **`actorId: usuario.id`** de forma explícita.
- `cerrarSesionTrabajoServicio`: aceptar `actorId` opcional; `p_actor_id` usa
  `actorId ?? operadorId`. El cierre de operador no cambia de comportamiento.
- `DialogoCierreLote`: prop `modo?: 'operador' | 'supervisor'`. En `supervisor`
  llama a `cerrarSesionSupervisorAccion`, muestra «Cierre administrativo» y el
  operador dueño; el resto del formulario es idéntico.
- `operacion-produccion.tsx`:
  - Monta `DialogoCierreLote` y lo abre desde «Finalizar lote» del detalle.
  - Pasa `puedeCerrarPendiente={esAdmin && puedeReasignar}` al detalle (rol admin
    y `gestionar_produccion`, alineado con el action); **no** se pone
    `puedeOperar=true` para no exponer pausas ni captura de piezas del operador.
  - En `onCerrado`, invalida `CLAVE_TABLERO_PRODUCCION` con `useQueryClient` para
    que la tarjeta pendiente desaparezca sin recargar la página.
- `dialogo-detalle-lote.tsx`: nueva prop `puedeCerrarPendiente`; en
  `pendienteAvance` muestra «Cerrar lote pausado» aunque `puedeOperar` sea
  `false`, solo si `lote.items.length >= 2`. El resto de controles de operación
  sigue oculto para el admin.

### 2. Cierre del lote: un motivo de consumo y hora real por ítem

- `dialogo-cierre-lote.tsx`:
  - **Un solo** `motivoConsumo` en el estado del formulario; se elimina
    `FilaItem.motivo`. El campo se pinta una vez, junto a la cabecera de ítems o
    en el primer bloque de consumo, con `data-testid="cierre-motivo-lote"`.
  - Se elimina el campo «Minutos de esta sesión» y el botón «Repartir el tiempo».
  - Cada ítem muestra «Hora real de fin» (`type="time"`,
    `data-testid="cierre-fin-${codigoItem}"`), **prellenada con inicio de la
    sesión + estimado acumulado** (misma regla que el ítem individual: inicio +
    tiempo estimado; en un lote los ítems se procesan en orden, así que el
    estimado se acumula).
  - Prellenado acotado (corrección de auditoría):
    - Techo = `min(ahora - 2 min, corte de jornada)` cuando hay pausa pendiente.
    - Si el estimado acumulado supera el techo, no se propone una hora inválida:
      se ancla al techo.
    - Ítems sin estimado: se reparte el tiempo neto real restante entre los ítems
      sin estimado, descontando lo ya asignado; nunca se usa `lote.limiteHoras`
      como si cubriera solo a los ítems sin estimado. Si no hay base alguna, se
      reparte `minutosNetosSesion` entre todos.
    - El primer tramo incluye el setup de la sesión. El servidor no lo resta del
      neto de `cerrar_sesion_lote`, así que la suma sigue siendo válida; se
      documenta y se prueba con `minutos_setup > 0`.
  - Al enviar:
    1. Resolver cada hora con `resolverHoraFinSesion(hora, sesion.fechaInicio, ahora)`.
    2. Ordenar los ítems por instante de fin.
    3. Exigir instantes estrictamente crecientes y posteriores al inicio.
    4. Calcular minutos por ítem como la diferencia neta entre el fin anterior y
       el fin del ítem, con `calcularHorasSesion` (descuenta comida igual que el
       servidor) y `Math.floor`. Si un tramo da 0 minutos, pedir corregir la hora.
    5. `totalMinutos` = suma de tramos; validar contra
       `max(floor(neto hasta el último fin * 60), 1)`. No hay gracia adicional: el
       servidor compara contra `greatest(neto*60, 1)`.
    6. `horaFin` del payload = `valor` del último fin (el máximo). Viaja también
       en el cierre pausado, para que `fecha_fin_declarada` sea la hora real.
    7. Si el último fin queda **antes** del corte de jornada, mostrar una
       advertencia explícita («la sesión se pausó a las HH:MM; vas a declarar un
       fin anterior») y exigir confirmación. No se reduce el tiempo en silencio.
  - El motivo del exceso (`OLVIDE_CERRAR`/`OTRO`) es uno por lote. El paso se
    dispara cuando el neto real supera el estimado del lote o la jornada, no solo
    cuando la sesión está pendiente por jornada (misma regla que el ítem normal).
    El detalle de `OLVIDE_CERRAR` incluye las horas reales declaradas por ítem
    (truncado a 270 caracteres).
  - El consumo de cada ítem usa el mismo `motivoConsumo`; solo se exige si algún
    ítem con piezas requiere consumo.
- `sesiones-servicio.ts`: añade `actorId?: string` y usa `p_actor_id: actorId ?? operadorId`.
  El operador no cambia de comportamiento; el admin cierra como supervisor.

### 3. Servidor: permitir declarar/limpiar la hora real de una pausa pendiente

Migración nueva `supabase/migrations/20261201120000_cierre_lote_hora_real_por_item.sql`:

- `registrar_hora_fin_sesion`: aceptar
  `estado_sesion = 'activa'` **o**
  `(estado_sesion = 'pausada' AND pendiente_actualizacion_avance)`.
  Sin cambio de firma.
- `limpiar_hora_fin_sesion`: misma condición. Es necesario porque el Server
  Action limpia la hora declarada si el cierre falla; si no, la pausa quedaría
  con una hora huérfana.
- Backfill idempotente de datos históricos:
  ```sql
  UPDATE public.corridas c
  SET estado = 'PAUSADA'
  WHERE c.estado = 'EN_PROCESO'
    AND EXISTS (SELECT 1 FROM public.sesiones_trabajo s
                WHERE s.corrida_id = c.id AND s.estado_sesion = 'pausada'
                  AND s.pendiente_actualizacion_avance)
    AND NOT EXISTS (SELECT 1 FROM public.sesiones_trabajo s
                    WHERE s.corrida_id = c.id AND s.estado_sesion = 'activa');
  ```
- No se toca `cerrar_sesion_lote`: sigue leyendo `fecha_fin_declarada` y
  validando minutos contra el neto real.
- Pruebas de seguridad de la relajación (obligatorias, no solo felices):
  - pausa **manual** (`pendiente = false`) sigue rechazada en `registrar_hora_fin_sesion`;
  - sesión `finalizada` sigue rechazada;
  - operador distinto al dueño sigue rechazado;
  - hora futura sigue rechazada también en la ruta pausada;
  - `limpiar_hora_fin_sesion` sobre pausada+pendiente deja
    `fecha_fin_declarada = NULL` sin tocar `estado_sesion`;
  - `p_actor_id` del cierre supervisor es el admin (prueba unitaria del servicio).
- Backfill: pgTAP de idempotencia, de que **no** toca corridas con sesión activa y
  de que `corridas` con la misma sesión pendiente quedan en `PAUSADA`. Antes de
  aplicarlo en remoto se revisa el impacto en `produccion` y `programacion`
  (RPC `iniciar_sesion` acepta `PLANIFICADA/PAUSADA`, no `EN_PROCESO`).

## Archivos previstos

| Archivo | Cambio |
| --- | --- |
| `src/modulos/produccion/utilidades/columna-lote.ts` | pendiente en `columnaAdminLote` |
| `src/modulos/produccion/componentes/kanban-produccion.tsx` | pasar pendiente y ocultar orden con lote pendiente |
| `src/modulos/produccion/componentes/dialogo-detalle-lote.tsx` | contador solo si la sesión está activa |
| `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx` | motivo único, hora real por ítem, modo supervisor |
| `src/modulos/produccion/componentes/operacion-produccion.tsx` | monta el cierre y habilita cerrar al admin |
| `src/modulos/produccion/acciones/cerrar-sesion-supervisor.ts` | hora real + ítems + limpieza |
| `src/modulos/produccion/validaciones/produccion.ts` | `horaFin` e `itemsIntegrados` en el esquema supervisor |
| `src/modulos/produccion/servicios/sesiones-servicio.ts` | `actorId` opcional para el actor admin |
| `supabase/migrations/20261201120000_cierre_lote_hora_real_por_item.sql` | 2 RPC + backfill |
| `supabase/tests/lote_pausado_jornada_cierre.test.sql` | hora real en pausa pendiente |
| `supabase/tests/c20_hora_fin_y_avance_pausa.test.sql` | sigue rechazando pausa manual; acepta pendiente |
| `tests/unitarias/columna-lote.test.ts` | columna admin con pendiente |
| `tests/unitarias/kanban-produccion-lotes-ui.test.ts` | solo lote en Pausada, sin orden duplicada |
| `tests/unitarias/dialogo-detalle-lote-ui.test.ts` | sin cronómetro en pausa |
| `tests/unitarias/dialogo-cierre-lote.test.ts` | hora real por ítem, prellenado acotado, motivo único y modo supervisor |
| `tests/unitarias/cerrar-sesion-supervisor.test.ts` | hora real, ítems y `actorId` admin en el cierre |
| `tests/unitarias/sesiones-servicio.test.ts` | `p_actor_id` del admin vs. operador |
| `tests/e2e/lotes-ciclo-completo.spec.ts` | captura horas reales en vez de «Repartir» |
| `errores.md` | caso 34 |
| `docs/CUELLOS-DE-BOTELLA.md` | §106: estado histórico de corrida y hora declarada en pausa |

## Criterios de aceptación

1. Con `LAS09` (o cualquier lote pendiente), el tablero admin muestra **una sola
   tarjeta**: el lote en «Pausada». No hay lote en «En proceso» ni orden
   duplicada en «Pausada». Si la columna «Pausada» está desmarcada, no queda una
   orden huérfana ni una tarjeta de menos.
2. El detalle del lote pendiente muestra «Pausada por jornada · corte HH:MM»; no
   muestra un cronómetro avanzando. Un lote con sesión activa sigue mostrando el
   contador.
3. El cierre del lote muestra **un solo** campo «Motivo del consumo» y el mismo
   texto queda en el consumo de todos los ítems que lo requieren.
4. El cierre no muestra «Repartir el tiempo» ni «Minutos de esta sesión»; cada
   ítem pide su «Hora real de fin», prellenada y editable.
5. Los minutos de cada ítem se derivan de las horas reales; la suma no excede
   `floor(neto*60)` del último fin y el último fin fija `fecha_fin_declarada`.
6. En un lote pausado, el cierre con `OLVIDE_CERRAR` guarda la hora real, recalcula
   las horas del día y no duplica el conteo de la sesión.
7. El flujo del ítem normal y el cierre de lote sin pausa siguen funcionando.
8. Un administrador (`rol === 'admin'` y `gestionar_produccion`) cierra el lote
   pendiente desde la tarjeta del tablero; el cierre registra hora real e ítems y
   la auditoría queda a nombre del administrador (`p_actor_id`), con el operador
   dueño de la sesión. Un `gerente` con el permiso pero sin rol admin no ve la
   acción, igual que hoy en `cerrar-sesion-supervisor.ts`.
9. Un administrador sin `gestionar_produccion` no ve la acción de cierre y la RPC
   la rechaza si se intenta igual.
10. El prellenado **nunca** propone una hora futura ni posterior al corte de
    jornada; si el estimado se pasa, se ancla al techo. Declarar un fin anterior
    al corte exige confirmación explícita.
11. Un lote de un solo ítem no ofrece «Cerrar lote pausado» (no es lote) y el
    esquema supervisor lo rechaza con mensaje claro.

## Verificación proporcional (T3)

- `pnpm typecheck` y ESLint de los archivos tocados.
- Unitarias focales de UI/utilidad, servicio y action + `pnpm test` completo.
- Casos nuevos obligatorios:
  - prellenado con estimados > tiempo transcurrido (no futuro);
  - prellenado con `limiteHoras = 0` (fallback al neto real);
  - lote con `minutos_setup > 0` (primer tramo);
  - tramos que cruzan 12:00–13:00 y neto 0;
  - fin anterior al corte con confirmación;
  - columna «Pausada» apagada (sin orden huérfana);
  - admin vs. gerente vs. sin permiso;
  - `p_actor_id` del cierre supervisor.
- pgTAP focal y luego la suite pgTAP sobre base limpia, con las regresiones de
  seguridad de §3 y el backfill idempotente.
- Integración y E2E focal del ciclo de lote; CI de 8 capas en verde.
- Escaneo de mojibake en `git diff --name-only`.
- Migración y backfill aplicados solo en local con fixtures sintéticos; el dato
  real `LAS09` se verifica tras autorización del PO para el remoto.

## Riesgos y mitigaciones

- **Dos transacciones para la hora declarada.** `registrar_hora_fin_sesion`
  escribe antes de `cerrar_sesion_lote`. Si el cierre falla, el action limpia la
  hora; por eso `limpiar_hora_fin_sesion` también acepta la pausa pendiente. Se
  registra una sola vez (en el servicio), nunca en el action y en el servicio a
  la vez.
- **Relajación de estado en funciones `SECURITY DEFINER`.** Abrir `pausada +
  pendiente` es una decisión de autorización. Se cubre con casos negativos
  (pausa manual, finalizada, otro operador, hora futura) y se mantiene
  `REVOKE ALL`/`GRANT EXECUTE` solo a `service_role`.
- **Redondeo de minutos por tramo.** `Math.floor` por tramo y comparación contra
  `max(floor(neto*60), 1)`. La suma de tramos puede quedar 1–2 minutos por debajo
  del neto total al cruzar la comida; es aceptable porque el servidor es la
  autoridad y rechaza el exceso.
- **Primer tramo y setup.** El tiempo de setup se atribuye al primer ítem porque
  `cerrar_sesion_lote` no lo resta del neto. No infla la suma; se prueba con
  `minutos_setup > 0`.
- **Horas fuera de orden.** Se ordenan por instante; si dos ítems comparten hora
  o un tramo da 0, se rechaza con mensaje claro en vez de mandar minutos
  inválidos.
- **Ocultar la orden con lote pendiente.** Se oculta solo en «Pausada» y solo si
  el lote está visible; una orden con otro proceso activo conserva su tarjeta.
- **Cierre administrativo.** El admin cierra en nombre del operador dueño de la
  sesión. La UI y el action exigen `rol admin` + `gestionar_produccion`; la RPC
  valida el permiso. La auditoría registra al admin como `p_actor_id` y al
  operador como dueño.
- **Prellenado acumulado.** Se acota a `min(ahora - 2 min, corte)`; si no hay
  estimados, se reparte el neto real. El operador siempre puede corregir y el
  servidor rechaza minutos que no cuadren.
- **Pausa manual duplicada (límite conocido).** La corrección de duplicados
  cubre la pausa por jornada. Una pausa manual (`pendiente = false`) mantiene el
  lote y la orden en «Pausada»; se documenta como deuda y no se mezcla en este
  corte.
- **Dato histórico.** El backfill solo toca corridas `EN_PROCESO` sin sesión
  activa y con una pausa pendiente; es idempotente. Se verifica con fixtures
  locales; el dato remoto se valida después de aplicar, con autorización.
- **Permisos de RLS/visibilidad tras el backfill.** `iniciar_sesion` acepta
  `PLANIFICADA/PAUSADA`, no `EN_PROCESO`; pasar una corrida histórica a
  `PAUSADA` la deja en un estado operable y coherente con la sesión pausada.

## Decisiones confirmadas por el PO (2026-12-01)

1. **Alcance admin:** el administrador **también cierra** el lote pausado por
   jornada desde el tablero. La tarjeta abre el detalle y desde ahí el formulario
   de cierre en modo supervisor.
2. **Ocultar la orden:** se oculta la tarjeta de la orden cuando su lote está
   pendiente y visible en «Pausada»; solo queda el lote en esa columna.
3. **Horas por ítem:** se **prellenan** con inicio de la sesión + estimado
   acumulado; el operador corrige la hora real.
4. **Alcance de la pausa:** sigue siendo **solo por jornada de 8 h**. El estimado
   del proceso solo dispara la solicitud de hora real al cerrar, como en el ítem
   normal.

## Fuera de alcance

- No se cambia el barrido de pausa por jornada ya fusionado.
- No se cambia el flujo de autorización de horas extra.
- No se toca el tablero del operador (`espacio-operador`) ni
  `columnaOperadorLote`; el operador solo comparte el formulario
  `DialogoCierreLote`, que cambia para ambos modos.
- No se modifica la firma de `cerrar_sesion_lote` ni los tipos generados.
- No se agrega una pausa automática por estimado del proceso.

## Estado de ejecución (2026-12-01)

Implementado en la rama `fix/lote-pausado-admin-hora-real`:

- Migración `supabase/migrations/20261201120000_cierre_lote_hora_real_por_item.sql`:
  `registrar_hora_fin_sesion` y `limpiar_hora_fin_sesion` aceptan
  `pausada + pendiente_actualizacion_avance` del mismo operador; backfill
  idempotente de `corridas.estado`. Aplicada solo en local.
- `columnaAdminLote(estado, pendiente)` y tablero admin: una sola tarjeta del
  lote en «Pausada», estado efectivo «Lote pausado», sin cronómetro en el detalle
  y sin tarjeta duplicada de la orden.
- Admin cierra el lote pausado: prop `puedeCerrarPendiente` (admin +
  `gestionar_produccion`), `DialogoCierreLote` en modo supervisor, action con
  `p_actor_id = usuario.id`.
- Formulario de cierre: motivo único de consumo, hora real de término por ítem
  prellenada y acotada, minutos derivados del neto acumulado, motivo
  `OLVIDE_CERRAR`/`OTRO` y doble confirmación de fin anterior al corte.

Verificación ejecutada:

| Gate | Resultado |
| --- | --- |
| `npx tsc --noEmit` | limpio |
| ESLint focal (9 archivos fuente + 2 pruebas) | limpio |
| `npx vitest run tests/unitarias` | 397 archivos / 3315 pruebas en verde |
| pgTAP focal nuevo y regresiones (C20, lote pausado, cierre por ítem, C31 A11) | en verde; nuevo `cierre_lote_hora_real_por_item.test.sql` con 14 aserciones |
| Integración `produccion-sesiones` y `b4-corridas-integradas` | en verde |
| E2E `lotes-ciclo-completo` | actualizado al formulario de hora real |
| Escaneo de mojibake en el diff | solo las menciones didácticas de CUELLOS §1 |

Cierre remoto (2026-12-01, autorizado por el PO):

- PR #388 fusionado en `main` como `27f105a` con el CI de 8 capas en verde.
- Migración `20261201120000` aplicada en remoto con `supabase db query --linked
  --file` dentro de una transacción y registrada en
  `supabase_migrations.schema_migrations`. Huellas `md5(prosrc)` idénticas a
  local (`registrar_hora_fin_sesion` = `d7061fce…`,
  `limpiar_hora_fin_sesion` = `aade9f57…`); ACL solo `postgres` y
  `service_role`.
- Backfill: `LAS09` pasó de `EN_PROCESO` a `PAUSADA`; quedan 0 corridas por
  corregir.
- Despliegue Cloudflare desde `27f105a`: versión `a95e415c-5985-4818-8e84-c2817c318368`,
  `BUILD_ID` remoto `lbdCMiSK7TjPOL_mxo52R` (idéntico al build local) y
  `/iniciar-sesion` responde 200.
