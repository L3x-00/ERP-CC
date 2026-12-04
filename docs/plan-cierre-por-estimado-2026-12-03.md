# Plan: cierre de sesión guiado por el estimado — 2026-12-03

## 0. Encargo y decisiones cerradas

El objetivo es que una sesión olvidada no infle las horas del día y que el
operador pueda cerrar en segundos cuando el reloj ya no representa el trabajo
real. El inicio de la sesión es un dato del taller: **no se edita**. Lo que se
corrige es la hora real de conclusión.

Decisiones que este plan adopta:

1. Se muestran siempre el **inicio** (hora del taller) y el **estimado**.
2. El campo de **hora real de conclusión** se oculta si no hace falta y aparece
   cuando el tiempo transcurrido supera el estimado en **más de 1 h**.
3. El inicio no es editable; el campo de conclusión se puede abrir también a
   voluntad con **Corregir hora real**.
4. La regla se valida en el **servidor** en todas las rutas que finalizan una
   sesión; la interfaz solo la anticipa.
5. Si el tiempo declarado supera **2 × el estimado**, se exige aprobación de
   supervisor.
6. Primero se corrige la duración de la sesión; después, si el día sigue
   superando 8 h, se justifican las horas extra con el flujo C15/C12 existente.

No se implementa nada en esta rama. La implementación va en una rama nueva
creada desde `main`, con una sola tanda y CI/CD completo en verde.

## 1. Diagnóstico (solo lectura)

- El diálogo individual ya existe (`detalle-proceso-operador.tsx:960-1016`),
  pero usa **reloj de pared** y un umbral de **estimado + 10 min**
  (`requireMotivoDemora`, línea 970). Además, el campo de hora real está
  **siempre visible** en el formulario de cierre (línea 2347), no solo cuando
  hace falta.
- El cierre de lote usa **minutos netos** y el mismo umbral de **+10 min**
  (`dialogo-cierre-lote.tsx:432-433`). Su prellenado
  (`horasFinIniciales`, líneas 117-157) reparte **todo el tiempo hasta el
  corte** cuando la sesión está pendiente por jornada
  (`pausada || estimadoMs === 0`, línea 140).
- La pausa automática C15 corta a las 8 h. Al cerrar el lote, ese corte se
  toma como fin y se reparte entre ítems cuyo estimado es de minutos. Eso
  produjo las **8.06 h** de OP-001251: no fue falta de diálogo, fue el
  prellenado del lote.
- El servidor solo valida la **jornada del día** (8 h) y las autorizaciones
  C15/C12. No valida el **estimado de la operación** ni exige una hora real
  cuando la sesión se olvidó. Cualquier ruta que no pase por el diálogo puede
  cerrar con `now()` y cargar tiempo de más.
- `privado.calcular_horas_sesion_trabajo` descuenta solo la comida 12:00-13:00;
  las pausas son filas de sesión separadas. Por eso la medida correcta es el
  **tiempo neto**, no el reloj de pared.

## 2. Regla única

### 2.1 Definiciones

| Concepto | Definición |
| --- | --- |
| Inicio | `sesiones_trabajo.fecha_inicio`. Solo lectura. Se muestra con `etiquetaFechaHoraNegocio` (America/Tijuana). |
| Estimado individual | `programacion_areas.horas_estimadas` de la programación de la sesión, con la misma precedencia de `estimarHorasProceso`: si es nulo/0, `tiempo_estimado_minutos / metas` con piso de 0.25 h. |
| Estimado de lote | Suma de los estimados de los ítems, la misma fórmula que `lote.limiteHoras` (sin `es_continuacion`). |
| Transcurrido | Horas netas entre el inicio y `coalesce(fecha_fin_declarada, now())`, calculadas con `privado.calcular_horas_sesion_trabajo` (descuenta comida). |
| Umbral de campo | `transcurrido > estimado + 1 h` (estricto). |
| Umbral de aprobación | `transcurrido declarado > 2 × estimado` (estricto). |
| Sin estimado | Si el estimado es 0 o no se puede resolver, la regla del estimado no aplica; se muestra «Sin estimado» y sigue vigente la regla del día (8 h). |

### 2.2 Tabla de decisión

| Situación | Campo hora real | Motivo | Aprobación de supervisor |
| --- | --- | --- | --- |
| Transcurrido ≤ estimado + 1 h | Oculto; el enlace de corrección aparece desde la mitad del estimado | No | No |
| Transcurrido > estimado + 1 h y sin fin declarado | Visible y obligatorio | — | — |
| Fin declarado ≤ estimado + 1 h y editado antes del cierre | Visible | Se registra automáticamente `OLVIDE_CERRAR` con la hora | No |
| Fin declarado > estimado + 1 h y ≤ 2 × estimado | Visible | Obligatorio (`OTRO` con detalle) | No |
| Fin declarado > 2 × estimado | Visible | Obligatorio | Sí, salvo cierre directo de un supervisor autorizado |

Esta tabla aplica al cierre individual. En el cierre de lote el campo es siempre
visible y el reparto es automático (ver §4).

La aprobación se mide sobre el **tiempo declarado**, no sobre el reloj. Si el
operador olvidó cerrar 8 h pero declara que terminó a la hora estimada, no
necesita supervisor: solo se corrige la hora. Si declara que realmente trabajó
más del doble de lo estimado, ahí sí hay excepción que autorizar.

### 2.3 Ejemplos

- Estimado 0.25 h, sesión abierta 3 h, el operador declara fin a los 20 min:
  campo visible, sin motivo y sin aprobación; se registran 0.33 h.
- Estimado 0.25 h, declara fin a los 2 h: campo visible, motivo obligatorio;
  2 h no superan 0.5 h (2×), así que no hay supervisor.
- Estimado 0.25 h, declara fin a las 8 h: motivo y aprobación de supervisor.
- Lote estimado 0.75 h, pausado por jornada a las 8 h: el campo se prellena con
  el corte y reparte esas 8 h entre los ítems, con motivo y aprobación porque
  supera el doble del estimado. Si el trabajo terminó antes, el operador corrige
  la hora real y el reparto se ajusta sin pedir aprobación.

## 3. Cierre individual

Archivo principal: `src/modulos/produccion/componentes/detalle-proceso-operador.tsx`.

1. **Resumen siempre visible** al abrir el cierre: `Inicio 07:00 · Estimado
   0.25 h · Transcurrido 3.2 h`. Se calcula con el mismo reloj y la misma
   función que el servidor (`calcularHorasSesion`), no con
   `horasTranscurridasSesion` de reloj de pared. El inicio se muestra, nunca se
   edita.
2. **Campo condicional**. Se elimina el campo siempre visible y el modal
   duplicado `dialogo-motivo-demora`; en su lugar va un bloque inline
   `Cierre fuera de estimado`:
   - Si `transcurrido > estimado + 1 h`: se muestra el campo `Hora real de
     conclusión (hora del taller)`, prellenado con `inicio + estimado`
     (truncado al minuto). La ayuda muestra la línea de tiempo
     `Inicio 07:00 → Estimado 07:15 → Ahora 10:20`.
   - Si no se supera el umbral: el campo queda oculto. Debajo del resumen se
     muestra solo el mensaje de cierre normal («El cierre usará la hora actual
     del taller»). El enlace de texto **«¿Olvidaste cerrar antes? Corregir
     hora»** aparece únicamente cuando el tiempo transcurrido alcanza al menos
     la mitad del estimado; al pulsarlo se abre el campo con la hora actual del
     taller.
3. **Motivo**. Si la hora declarada deja un tiempo neto mayor que
   `estimado + 1 h`, se muestra el motivo (`OLVIDE_CERRAR` u `OTRO` con
   detalle) y es obligatorio. Si la hora declarada corrige el tiempo dentro del
   umbral, se envía automáticamente `motivoExceso='OLVIDE_CERRAR'` y
   `detalleExceso='Hora real corregida: HH:mm'` solo si el operador **editó**
   la hora y esta quedó estrictamente antes del cierre. Abrir el campo y
   dejarlo en la hora actual registra un cierre normal, sin etiqueta de olvido.
4. **Aprobación**. Si la hora declarada supera `2 × estimado`, el bloque
   muestra el aviso y el botón que corresponda:
   - Operador: **Solicitar aprobación**. La acción crea una solicitud
     `SOLICITADA` y el cierre queda bloqueado hasta que un supervisor la
     apruebe.
   - Supervisor/Admin: **Aprobar y cerrar**. La acción registra la aprobación
     `VIGENTE` y reintenta el cierre en la misma operación.
5. **Envío**. Si el campo está oculto o el operador no editó la hora, no se
   envía `horaFin` y el servidor usa `now()`. Si la editó se envía la hora
   resuelta. El payload conserva `motivoExceso`/`detalleExceso` y el consumo
   actuales.
6. **Errores**. Se agregan `hora_fin_requerida`,
   `motivo_exceso_requerido` y `aprobacion_supervisor_requerida` a
   `mensajeErrorSesion` y a `mensajes-error-produccion.ts`, con el campo y la
   acción siguiente. El diálogo de error existente sigue siendo el fallback.

## 4. Cierre de lote

Archivo principal: `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx`.

1. **Resumen siempre visible** en la cabecera: inicio, estimado total
   (`lote.limiteHoras`), transcurrido neto y, si aplica, el corte de jornada.
2. **Un solo campo, siempre visible**, `Hora real de fin del lote`:
   - Se prellena con la hora actual si el lote sigue dentro del estimado; con
     `inicio + estimado` si ya se superó; y con el corte si la jornada pausó el
     lote automáticamente.
   - No hay horas por ítem ni botones de «Usar ahora», «Corregir hora real» o
     «Ajustar hora por ítem». Si la sesión se olvidó, el operador solo corrige
     esa hora.
3. **Reparto automático**. Los minutos netos entre el inicio y la hora real de
   fin se reparten entre todos los ítems:
   - Peso principal: `horasEstimadas`.
   - Si falta el estimado de algún ítem: piezas pendientes.
   - Si tampoco hay piezas: partes iguales.
   - Redondeo por mayor residuo, con al menos un minuto por ítem y suma exacta
     al tiempo de la sesión. El operador ve el tiempo asignado en solo lectura.
4. **Motivo**. El panel de motivo se exige si el fin declarado deja un
   tiempo mayor que `estimado + 1 h`, o si en una pausa por jornada el lote
   siguió después del corte. Si el operador corrige antes del corte, se muestra
   la nota «Se registrará el tiempo real declarado» y no se pide motivo.
5. **Aprobación**. Si el fin declarado supera `2 × estimado`, aplica el mismo
   flujo que el cierre individual. El lote usa la acción del operador o del
   supervisor según `modo`; el payload `itemsIntegrados` no cambia.
6. **Servidor**. `minutos_exceden_sesion` sigue validando que la suma de
   minutos no supere la sesión hasta el fin declarado. El trigger de la §5
   valida el estimado, el motivo y la aprobación.

## 5. Validación en servidor

### 5.1 Un solo guardián

Se agrega un trigger `BEFORE UPDATE` en `public.sesiones_trabajo`:

- Función `privado.validar_cierre_estimado_sesion()` con
  `SECURITY DEFINER` y `search_path=''`.
- Se dispara cuando `NEW.estado_sesion = 'finalizada'` y
  `OLD.estado_sesion IS DISTINCT FROM 'finalizada'`.
- Calcula el estimado y el tiempo neto con las mismas fórmulas de la §2.
- Exenciones:
  - `NEW.sesion_invalida = true` (sesiones invalidadas por una corrección).
  - `OLD.estado_sesion = 'pausada'` y `NEW.fecha_fin` sin cambio: es el cierre
    de una pausa sin producir, que no agrega tiempo nuevo.
  - `OLD.pendiente_actualizacion_avance = true`: la corrección de avance
    declara el fin con las horas capturadas; se toma `NEW.fecha_fin` como hora
    declarada.
- Reglas:
  1. Si el estimado es 0, no aplica.
  2. Si `horas_netas > estimado + 1` y no hay hora declarada, lanza
     `hora_fin_requerida`.
  3. Si `horas_netas > estimado + 1` y no hay `motivo_exceso`, lanza
     `motivo_exceso_requerido`.
  4. Si `horas_netas > 2 × estimado` y no existe una autorización
     `VIGENTE` de tipo `EXCESO_ESTIMADO` para esa sesión con
     `horas_autorizadas >= horas_netas`, lanza
     `aprobacion_supervisor_requerida`.

El trigger es la autoridad final. Las acciones y la interfaz solo anticipan el
error para dar mejor experiencia; ninguna ruta puede saltárselo.

### 5.2 Rutas cubiertas

Todas las transiciones a `finalizada`:

- `cerrar_sesion_trabajo_operador` (operador y supervisor; con y sin consumo).
- `cerrar_sesion_lote` (cierre de lote completo).
- `actualizar_avance_sesion_pausada` (corrección C20 de una pausa por jornada).
- `cerrar_pausa_sin_producir` (exenta por no agregar tiempo; el trigger la
  deja pasar si no cambia el fin).

No se toca la pausa automática C15: sigue cortando a la jornada. Lo que cambia
es que el cierre posterior ya no asume que el lote trabajó hasta ese corte.

### 5.3 Códigos nuevos

Agregar al union `CodigoErrorProduccion` y a `CODIGOS` en
`sesiones-servicio.ts`, y a `mensajes-error-produccion.ts`:

- `hora_fin_requerida`: «El tiempo de la sesión supera el estimado en más de
  1 h. Indica la hora real de conclusión.»
- `motivo_exceso_requerido`: «El tiempo declarado supera el estimado. Indica
  el motivo de la demora.»
- `aprobacion_supervisor_requerida`: «Este cierre supera el doble del
  estimado. Se requiere aprobación de supervisor.»

## 6. Aprobación de supervisor

### 6.1 Registro

Se reutiliza `public.autorizaciones_hora_extra`, que ya tiene solicitud,
aprobación, rechazo, auditoría y pantalla:

- Nueva columna `tipo text NOT NULL DEFAULT 'JORNADA'` con check
  `tipo IN ('JORNADA','EXCESO_ESTIMADO')`.
- Nueva columna `horas_estimadas numeric(8,2)` para dejar el estimado vigente
  al momento de la solicitud (trazabilidad; el trigger usa el estimado actual).
- Índice único parcial para no duplicar solicitudes activas:
  `(sesion_id, tipo) WHERE estado IN ('SOLICITADA','VIGENTE')`.
- Las autorizaciones existentes quedan como `JORNADA`; los checks de jornada
  del cierre se filtran por `tipo='JORNADA'` para que una aprobación de
  estimado no autorice horas extra del día.

### 6.2 Flujo del operador

1. Intenta cerrar con su hora real.
2. El servidor responde `aprobacion_supervisor_requerida`.
3. La acción crea (o reutiliza) una solicitud `SOLICITADA` con
   `tipo='EXCESO_ESTIMADO'`, `horas_autorizadas` = tiempo declarado y motivo
   «Cierre superior al doble del estimado: X h declaradas vs Y h estimadas».
4. La interfaz muestra: «Solicitud enviada. Un supervisor debe aprobarla; la
   sesión sigue abierta. Vuelve a cerrar con la misma hora cuando esté
   aprobada.»
5. Al reintentar, el trigger encuentra la autorización `VIGENTE` y permite el
   cierre. Si el tiempo declarado creció, la autorización debe cubrirlo; si no,
   se pide una nueva.

La acción no confía en las horas que manda el navegador: la RPC de solicitud
lee la sesión y calcula el tiempo declarado con la hora propuesta.

### 6.3 Flujo del supervisor

- La pantalla **Horas extra** de la orden ya lista las solicitudes y permite
  aprobar/rechazar. Se agrega la etiqueta **Exceso de estimado** y el texto
  «El operador ya puede cerrar su sesión con la hora declarada».
- El cierre administrativo directo (`cerrarSesionSupervisorAccion`) intenta
  cerrar; si recibe `aprobacion_supervisor_requerida`, registra una
  autorización `VIGENTE` con `autorizado_por = usuario.id` y reintenta. Así el
  supervisor no queda bloqueado por su propia regla y queda registrado quién
  autorizó.
- Permiso: `aprobar_ordenes` para aprobar; `gestionar_produccion` para el
  cierre administrativo directo, como hoy.

### 6.4 Consulta y auditoría

- La solicitud y la aprobación se ven en la pantalla de horas extra de la
  orden (tipo, horas, estimado, estado, quién aprobó y cuándo).
- El detalle de la sesión conserva `motivo_exceso` y
  `motivo_exceso_detalle` como hoy.
- `registrarLog`: `solicitar_aprobacion_exceso_estimado`,
  `aprobar_exceso_estimado` y el cierre con `aprobacionId`.
- No se crea una tabla nueva ni una pantalla nueva.

## 7. Cambios por archivo

| Archivo | Cambio |
| --- | --- |
| `src/modulos/produccion/utilidades/cierre-estimado.ts` | Nuevo: constantes 1 h y 2×, `excedeEstimadoSesion`, `requiereAprobacionSupervisor`, `horaFinSugerida`, cálculo neto seguro. |
| `src/modulos/produccion/componentes/resumen-cierre-estimado.tsx` | Nuevo: inicio, estimado, transcurrido y estado, compartido por ficha y lote. |
| `detalle-proceso-operador.tsx` | Resumen, campo condicional, motivo, aprobación; retiro del modal duplicado y del campo siempre visible. |
| `dialogo-cierre-lote.tsx` | Resumen, campo único de fin, reparto automático por estimado/piezas, motivo y aprobación. |
| `acciones/cerrar-sesion-operador.ts` | Manejo de los códigos nuevos, solicitud de aprobación y limpieza de hora declarada solo cuando corresponda. |
| `acciones/cerrar-sesion-supervisor.ts` | Aprobación implícita y reintento; permiso `aprobar_ordenes`. |
| `acciones/solicitar-aprobacion-exceso-estimado.ts` | Nueva acción para la solicitud del operador. |
| `servicios/sesiones-servicio.ts` | Códigos, mensajes y llamada a la RPC de solicitud. |
| `servicios/corridas-servicio.ts` | RPCs de solicitud/autorización de exceso de estimado. |
| `servicios/consultas-b6-servicio.ts` | Leer `tipo` y `horas_estimadas` en la lista de horas extra. |
| `componentes/panel-horas-extra-produccion.tsx` | Etiqueta y copy para `EXCESO_ESTIMADO`. |
| `validaciones/produccion.ts` / `validaciones/corridas.ts` | Esquema de la solicitud (sesión, hora propuesta, motivo). |
| `utilidades/mensajes-error-produccion.ts` | Los tres códigos nuevos. |
| `supabase/migrations/20261204090000_cierre_por_estimado.sql` | Nuevo: columnas, índice, helper, trigger y RPCs. |
| `supabase/tests/cierre_por_estimado.test.sql` | Nuevo: pgTAP de todas las rutas. |
| `tests/unitarias/cierre-estimado.test.ts` | Nuevo: umbrales y sugerencia de hora. |
| `tests/unitarias/detalle-proceso-operador.test.ts` | Campo oculto/visible, prellenado, motivo y aprobación. |
| `tests/unitarias/dialogo-cierre-lote.test.ts` | Pausa por jornada con corte, campo único, reparto proporcional y respaldo por piezas. |
| `content/docs/produccion.mdx` | Campo único del lote, reparto automático y resumen de inicio/estimado. |
| `docs/CUELLOS-DE-BOTELLA.md` | Sección nueva con el diagnóstico y la regla. |
| `docs/estado-actual.md` | Resumen del cambio. |

## 8. Migración

Archivo `supabase/migrations/20261204090000_cierre_por_estimado.sql`:

1. `ALTER TABLE autorizaciones_hora_extra` para `tipo` y `horas_estimadas`;
   check, comentarios e índice único parcial.
2. `privado.horas_estimadas_sesion(uuid)`: estimado individual con la misma
   precedencia de `estimarHorasProceso`.
3. `privado.horas_estimadas_lote(uuid)`: suma de estimados de los ítems de la
   corrida, sin `es_continuacion`.
4. `privado.validar_cierre_estimado_sesion()` y el trigger.
5. `public.solicitar_aprobacion_exceso_estimado(...)` y
   `public.autorizar_exceso_estimado(...)`, `SECURITY DEFINER`,
   `search_path=''`, solo `service_role`.
6. Ajuste de los checks existentes de jornada para filtrar
   `tipo='JORNADA'`.
7. Grants y comentarios.

Aplicación remota: una sentencia por llamada con
`npx supabase db query --linked --workdir "D:\ERP-CC" -f <archivo>`, registrar
en `supabase_migrations.schema_migrations` y verificar el trigger y las RPCs.
`supabase db push` sigue prohibido.

## 9. Pruebas

### Unitarias

- `excedeEstimadoSesion` y `requiereAprobacionSupervisor`: límites exactos
  (igual al umbral no dispara; un minuto más sí).
- `horaFinSugerida`: inicio + estimado en America/Tijuana, truncado.
- `calcularHorasSesion`: comida 12-13 descontada; sesión que cruza medianoche.
- Ficha: inicio y estimado siempre visibles; campo oculto bajo el umbral y
  enlace de corrección solo desde la mitad del estimado; visible y prellenado
  sobre el umbral; sin `horaFin` cuando está oculto o no se editó; motivo solo
  si el fin declarado sigue sobre el umbral o si la hora editada quedó antes
  del cierre; aviso de aprobación sobre 2×.
- Lote: `pendienteActualizacionAvance` prellena el corte; el campo único
  reparte los ítems por estimado o piezas; sin horas ni botones por ítem;
  motivo solo cuando corresponde.

### pgTAP

- Cierre individual con 2 h de retraso y sin hora declarada →
  `hora_fin_requerida`.
- Cierre con hora declarada dentro de estimado + 1 h → pasa.
- Cierre con hora declarada sobre estimado + 1 h y sin motivo →
  `motivo_exceso_requerido`.
- Cierre sobre 2× sin autorización → `aprobacion_supervisor_requerida`.
- Autorización `VIGENTE` de `EXCESO_ESTIMADO` que cubre las horas → pasa.
- Autorización de `JORNADA` no autoriza el exceso de estimado.
- Lote pausado por jornada con fin declarado al estimado → horas del estimado,
  no del corte.
- `cerrar_pausa_sin_producir` sigue funcionando.
- `actualizar_avance_sesion_pausada` aplica la regla y la exención.
- Sesión invalidada no se bloquea.
- Todas las rutas de la §5.2 quedan cubiertas por al menos una prueba.

### Integración y concurrencia

- Acción del operador: solicitud creada una sola vez; reintento tras aprobación.
- Acción del supervisor: autoriza y cierra en una sola llamada; sin permiso no
  autoriza.
- Dos cierres simultáneos: el trigger y el lock de la sesión evitan doble
  consumo de la autorización.
- El panel de horas extra muestra el tipo y el estado.

### E2E

- Sesión de 8 h olvidada con estimado de 15 min: el campo aparece, se corrige
  y el cierre registra el tiempo real.
- Lote pausado por jornada: el fin sugerido es el estimado; no se cargan 8 h.
- Caso >2×: solicitud, aprobación y cierre.

## 10. Despliegue y documentación

1. Rama nueva `fix/cierre-por-estimado` desde `main`; incluir este plan en el
   primer commit.
2. Implementar en el orden de la §12.
3. `npx tsc --noEmit`, ESLint acotado, Vitest focal y completo, pgTAP,
   integración, concurrencia y E2E.
4. PR con CI completo en verde; fusionar solo con todas las capas verdes.
5. Aplicar la migración remota y verificar el trigger/RPCs.
6. Desplegar; comprobar con una sesión de prueba que el inicio no se edita, que
   el campo aparece sobre +1 h y que el lote pausado no carga el corte.
7. Actualizar `docs/CUELLOS-DE-BOTELLA.md`, `docs/estado-actual.md` y el manual.

## 11. Riesgos y mitigaciones

- **Trigger demasiado amplio**: se limita a la transición a `finalizada`, con
  las exenciones de pausa sin producir y sesiones invalidadas; pgTAP recorre
  todas las rutas.
- **Diferencia entre estimado de UI y servidor**: el helper SQL replica la
  precedencia de `estimarHorasProceso` y la suma del lote; una prueba compara
  el valor del servidor con `lote.limiteHoras`.
- **Hora declarada huérfana**: se limpia al fallar; la solicitud de aprobación
  guarda las horas declaradas, no depende de `fecha_fin_declarada`.
- **Aprobación obsoleta**: el trigger exige que la autorización cubra el tiempo
  final; si el operador declara más, se pide otra.
- **Confusión con horas extra del día**: los checks de jornada se filtran por
  `tipo='JORNADA'`; el exceso de estimado es un permiso distinto.
- **Sesiones históricas**: el trigger no revalida lo ya cerrado. OP-001251 ya
  se corrigió; si aparece otra sesión histórica inflada, se corrige por el
  flujo administrativo, no con un backfill masivo.
- **Tablet sin reloj del taller**: todas las horas se interpretan y muestran
  en America/Tijuana, como el resto del cierre.

## 12. Orden de implementación

1. Utilidad pura `cierre-estimado` + pruebas.
2. Migración: columnas, helpers, trigger y RPCs + pgTAP.
3. Códigos y mensajes de error.
4. Acciones/servicios: solicitud, autorización y reintento del supervisor.
5. UI individual.
6. UI de lote.
7. Panel de horas extra y documentación.
8. Pruebas de integración/E2E y verificación completa.

## 13. Pendientes de confirmación antes de codificar

1. **Medida**: usar horas netas (sin comida) en la interfaz, igual que el
   servidor, en lugar del reloj de pared actual. Es la opción propuesta.
2. **Motivo**: pedirlo solo cuando el tiempo declarado sigue sobre
   `estimado + 1 h`; si la hora corregida queda dentro, registrar
   `OLVIDE_CERRAR` automáticamente.
3. **Aprobación**: reutilizar `autorizaciones_hora_extra` con
   `tipo='EXCESO_ESTIMADO'` en lugar de crear una tabla nueva. Si el PO prefiere
   una pantalla separada, se ajusta antes de la migración.
4. **Umbral exacto**: `>` estricto en ambos límites (más de 1 h y más de 2×).
