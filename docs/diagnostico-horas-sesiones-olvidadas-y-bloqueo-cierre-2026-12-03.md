# Diagnóstico: horas infladas por sesiones olvidadas y bloqueo del cierre

**Fecha:** 2026-12-03 · **Ámbito:** Producción (piso, láser) · **Tipo:** diagnóstico y resolución
**Rama:** `fix/cierre-hora-servidor-2026-12-03` (desde `origin/main` `277e1ba2`).
**Estado:** el diagnóstico se escribió en solo lectura; la corrección se aplicó después
(ver §1.1 y §10). El código, la migración y la corrección de OP-001251 ya están
verificados en el remoto.

Este documento consolida dos investigaciones para retomarlas en la próxima sesión:

1. Por qué OP-001251 (láser, miércoles 2-dic) quedó con **8.06 h** y qué falta para que la regla «si el operador declara 2 h, solo cuentan 2 h» se cumpla en todos los casos.
2. Por qué el operador **no puede cerrar** la sesión de `Lote LAS16 · O-1226_02 · corso` con el error «La hora real debe estar entre el inicio de la sesión y ahora» (`detalle-proceso-operador.tsx`).

---

## 1. Resumen ejecutivo

- **Las 8.06 h de OP-001251 no salieron de una declaración de 2 h.** El cierre usó un fin declarado a las **16:00:00** sobre un inicio de **06:56:07**: 9.06 h brutas − 1 h de comida = **8.06 h netas**. El origen histórico fue el prellenado del cierre con el reloj/corte, ya corregido en `314f2fde` (está en `origin/main`).
- **La regla de horas declaradas sí existe en las rutas de captura**, pero **la carga de equipos no lee `horas_netas`: recalcula por intervalo** (`privado.horas_sesion_en_fecha`). Por eso una corrección que baje las horas sin mover `fecha_fin` no se refleja en la matriz. Ese es el hueco estructural que queda.
- **El bloqueo de O-1226_02 es del cliente, no del servidor.** El formulario de cierre compara la hora tecleada contra `ahoraAviso`, un `Date` que se captura **una sola vez al abrir la ficha** y nunca se actualiza. Si la ficha se abrió antes de las 13:29 (lo más probable: se abrió para **iniciar** la sesión a las 11:53), cualquier hora real posterior se rechaza como futura. El servidor habría aceptado el cierre.
- **No hay ningún otro bloqueo de datos** para esa sesión: está `activa`, sin `fecha_fin_declarada`, con 0 h previas del día y dentro del estimado en horas netas.
- **El área del láser del miércoles** muestra 8.06 h reales; lunes 4.46 h y martes 7.04 h son trabajo real legítimo (incluye una sesión nocturna partida por medianoche), no horas infladas. «Limpiar el miércoles» significa corregir OP-001251, y para eso hace falta la duración real declarada.

### 1.1 Resolución aplicada

| Punto | Qué se hizo |
| --- | --- |
| Reloj congelado de la ficha | `ahoraAviso` se refresca cada 30 s y la hora se vuelve a leer con `new Date()` en el clic. |
| Cierre sin teclear hora | Si el operador no toca el campo, la ficha envía `usarHoraServidor` y PostgreSQL sella `now()`. Nuevo botón **Usar ahora** como respaldo. |
| Bloqueo del cierre de lote | El diálogo lee el reloj en el clic y reparte los fines por ítem; agrega **Usar ahora**. |
| Opción E (mover `fecha_fin`) | `corregir_horas_sesion_administrativa` mueve `fecha_fin`, recalcula brutas/netas y `tiempo_real_minutos`, y audita en `logs`. Un trigger impide bajar `horas_netas` de una sesión finalizada sin mover el fin. |
| OP-001251 | Corregida a **2.00 h** (fin `2026-12-02 16:56:07.630066+00`); la partida queda en **150 min**; la carga del 2-dic del láser pasa de 8.06 h a **2.00 h**. |

Migración: `supabase/migrations/20261204130000_hora_servidor_cierre_y_correccion_horas.sql`
(aplicada en remoto y registrada en `supabase_migrations.schema_migrations`).

---

## 2. Caso OP-001251 · LASER-01 · miércoles 2026-12-02

### 2.1 Evidencia en remoto

| Dato | Valor |
| --- | --- |
| Sesión | `90968d24-f09d-47e3-835b-2d276ef3e109` |
| Orden | OP-001251 |
| Partida | IT02 · Placa base PB-14 (`b2aeda66-…`) |
| Recurso | LASER-01 · LASER FIBRA |
| Operador | SERVI |
| Inicio | 2026-12-02 **06:56:07.630066** |
| Fin (`fecha_fin`) | 2026-12-02 **16:00:00** |
| Fin declarado (`fecha_fin_declarada`) | 2026-12-02 **16:00:00** |
| Horas brutas | 9.06 |
| Horas netas | **8.06** |
| Piezas | 80 |
| Motivo de exceso | `OTRO` |
| Detalle | `OLVIDÉ CERRAR SESIÓN` |
| Pausa automática | 2026-12-02 16:00:15 (verificación previa) |
| Cierre registrado | 2026-12-02 16:02:03 |
| Log de cierre | `{"horasNetas":8.06,"piezasProducidas":80}` |
| `tiempo_real_minutos` de la partida | **513.60 min (8.56 h)** |
| Estimado de la operación CORTE LASER | **0.25 h** |

La aritmética es exacta: de 06:56:07 a 16:00:00 hay 9.06 h brutas; al descontar la comida de 12:00–13:00 quedan 8.06 h netas.

La partida suma 8.56 h reales: 8.06 h del láser + 0.50 h de la Dobladora CNC 135 T (22:18:29–22:48:29, misma partida).

### 2.2 De dónde salió el fin de las 16:00

No hay una declaración de 2 h en el registro. El fin de las 16:00:00 coincide con el corte de la pausa automática y con el prellenado que usaba el cierre de lote antes de `314f2fde`:

- El cierre de lote prellenaba la hora real con el **reloj/corte**, no con el estimado.
- El operador aceptó el prellenado (o el formulario lo envió así), y el cierre midió el intervalo completo.
- `314f2fde` («el cierre se guía por el tiempo estimado») cambió el prellenado a `min(estimado, transcurrido)` y está incluido en `origin/main`.

Comprobación de la regla, en solo lectura:

| Escenario | `privado.horas_sesion_en_fecha(…)` |
| --- | --- |
| Fin actual 16:00:00 | **8.06** |
| Fin `inicio + 2 h` (08:56:07) | **2.00** |

Es decir: si se hubiera declarado 2 h, la carga habría sido 2.00. El sistema no sumó horas después de una declaración de 2 h; **nunca hubo tal declaración** en esta sesión.

### 2.3 Qué implica el estimado de 0.25 h

Con el trigger actual (`privado.validar_cierre_estimado_sesion`), esta sesión habría necesitado:

- hora real declarada (8.06 > 0.25 + 1),
- motivo de exceso,
- **aprobación de supervisor** (8.06 > 2 × 0.25 = 0.50).

La sesión se cerró el 2-dic, antes de que existiera ese trigger. Cualquier corrección histórica debe decidir si pasa por el flujo de autorización o se documenta como corrección administrativa.

---

## 3. La regla «si declara N horas, solo cuentan N horas»

### 3.1 Dónde ya se cumple

| Ruta | Comportamiento |
| --- | --- |
| `cerrar_sesion_trabajo_operador` | Usa `coalesce(fecha_fin_declarada, now())` y calcula las horas con ese fin. |
| `actualizar_avance_sesion_pausada` | Fija `fecha_fin = fecha_inicio + horas declaradas` (más comida) y `horas_netas = horas declaradas`. |
| Costo de la partida | `privado.recalcular_tiempo_real_partida` suma `horas_netas` de las sesiones no inválidas. |
| Jornada del día | `privado.horas_netas_operador_dia` suma `horas_netas` de sesiones `pausada`/`finalizada`. |
| Pausa automática | `pausar_sesiones_jornada_excedida` corta exactamente al agotar la jornada; desde `20261204091000` una sesión de tiempo extra también se topa a una jornada completa. |

### 3.2 Umbrales del cierre por estimado

En `privado.validar_cierre_estimado_sesion` (migración `20261204090000`):

- Si el tiempo neto **no supera estimado + 1 h**, no pide nada.
- Si lo supera, exige hora real declarada y motivo (`OLVIDE_CERRAR` u `OTRO` con detalle).
- Si supera **2 × el estimado**, exige aprobación de supervisor (`autorizaciones_hora_extra` con `tipo='EXCESO_ESTIMADO'`).
- Cerrar una pausa sin producir queda exenta porque no agrega tiempo.

### 3.3 Huecos reales detectados

1. **La carga no usa `horas_netas`.**  
   `public.obtener_carga_capacidad_diaria` calcula las horas reales con `privado.horas_sesion_en_fecha(fecha_inicio, fecha_fin, fecha)`, que **recorta el intervalo y vuelve a calcular**. No lee `horas_netas` y **no excluye `sesion_invalida`**.  
   Consecuencia: una corrección que baje `horas_netas` pero deje `fecha_fin` intacto seguirá mostrando las horas viejas en la matriz. Hoy pasa con el cierre administrativo que **descarta** el tiempo (`cerrar_pausa_huerfana_administrativa`, `conservar_tiempo = false`): deja `horas_netas = 0` pero no mueve `fecha_fin`.
2. **`cerrar_pausa_sin_producir` conserva el corte de la pausa por diseño.**  
   Si el operador olvidó cerrar y elige «cerrar sin producir» en lugar de «actualizar avance», se quedan las horas del corte, no las reales. Para reducir hay que usar «Actualizar avance».
3. **El cierre de lote guarda minutos por ítem, pero la sesión se mide por la última hora de fin declarada.**  
   Los minutos por ítem no alimentan por sí solos `horas_netas` ni la carga; si el operador acepta el prellenado sin corregirlo, no hay una declaración explícita en ningún lado.
4. **Lo ya cerrado no se revalida.**  
   El trigger solo actúa en la transición a `finalizada`. Una sesión histórica como OP-001251 no se corrige sola; los datos remotos siguen en 8.06.

### 3.4 Prueba concreta del cálculo por intervalo (martes 1-dic)

La matriz del LASER-01 muestra para el martes **7.04 h reales**, pero la suma de `horas_netas` de las sesiones iniciadas ese día es **3.61 h**. La diferencia es la **cola de una sesión nocturna** que empezó el lunes 30 a las 20:12 y terminó el martes a las 03:26:

| Sesión | Inicio | Fin | `horas_netas` | Parte lunes | Parte martes |
| --- | --- | --- | --- | --- | --- |
| `24b01dec-…` | 30-nov 20:12 | 01-dic 03:26 | 7.23 | 3.79 | 3.43 |
| `1258017b-…` | 01-dic 16:54 | 01-dic 17:29 | 0.58 | 0 | 0.58 |
| `fb9620ca-…` | 01-dic 17:30 | 01-dic 18:01 | 0.52 | 0 | 0.52 |
| `61a913cf-…` | 01-dic 18:01 | 01-dic 20:32 | 2.51 | 0 | 2.51 |

El reparto por día es correcto por diseño (una sesión que cruza medianoche no debe inflar un solo día). **Pero deja claro que bajar `horas_netas` sin mover `fecha_fin` no cambia la matriz.**

---

## 4. Estado del área del láser (semana del 30-nov al 5-dic)

`public.obtener_carga_capacidad_diaria` para `LASER-01` (recurso `b5f1c7a3-…`):

| Día | Horas reales | Composición | ¿Horas infladas? |
| --- | --- | --- | --- |
| Lun 30-nov | **4.46 / 8** | 0.15 + 0.34 + 0.18 + 3.79 (primera parte de la sesión nocturna) | No |
| Mar 01-dic | **7.04 / 8** | 3.43 (cola de la sesión nocturna) + 0.58 + 0.52 + 2.51 | No |
| Mié 02-dic | **8.06 / 8** | OP-001251: una sola sesión de 06:56 a 16:00 | **Sí, es la que se debe corregir** |
| Jue 03-dic | 0.84 / 8 (en curso) | Sesión activa de O-1226_02 (11:53 → ahora) | Aún no se cierra |

Conclusiones:

- **No hay que borrar ni “limpiar” el lunes ni el martes**: son horas reales, solo que repartidas por día.
- **El miércoles sí requiere corrección**: OP-001251 debe reflejar las horas realmente trabajadas.
- `recurso_liberado` de OP-001251 está en `false`, pero eso solo aplica a pausas (para liberar la máquina); una sesión `finalizada` no bloquea el recurso. No es la vía para “limpiar”.
- La corrección correcta **mueve `fecha_fin`** (a `inicio + horas reales`, con el ajuste de comida) y recalcula `horas_brutas`, `horas_netas` y `tiempo_real_minutos`, dejando rastro de auditoría. Cambiar solo `horas_netas` no cambia la matriz.

### 4.1 Escenarios para el miércoles (pendiente de decisión)

| Duración real declarada | Fin propuesto | Brutas | Netas | Efecto en la matriz | Requisito del trigger actual |
| --- | --- | --- | --- | --- | --- |
| 2 h | 08:56:07 | 2.00 | 2.00 | 2.00 / 8 | > 2 × 0.25 → aprobación de supervisor |
| 0 h (no se trabajó) | — | — | 0 | 0 / 8 solo si se mueve `fecha_fin` o se excluye `sesion_invalida` | corrección administrativa |
| Otra | inicio + N | N | N − comida | N / 8 | según umbral |

**Falta el dato real.** Es la primera pregunta abierta de este documento.

---

## 5. Bloqueo de cierre: `Lote LAS16 · O-1226_02 · corso`

### 5.1 Datos de la sesión (remoto, 2026-12-03 13:43 Tijuana)

| Dato | Valor |
| --- | --- |
| Sesión | `1ef5d44f-bb55-43e7-8675-61c10489ba90` |
| Orden | O-1226_02 (`591ef1e8-…`) |
| Lote/corrida | LAS16 (`6b39098d-…`), estado `EN_PROCESO`, 2 ítems |
| Partida | IT01 (`24813ab8-…`) |
| Proceso | CORTE LASER |
| Recurso | LASER-01 · LASER FIBRA |
| Inicio | 2026-12-03 **11:53:17.001175** |
| Estimado | **1.63 h** (netas) |
| Estado | `activa` |
| `fecha_fin_declarada` | `null` |
| `horas_netas` guardadas | 0.00 (se calculan al cerrar) |
| Horas previas del operador ese día | **0** |
| Transcurrido bruto al consultar | 1.84 h |
| Transcurrido **neto** (comida 12–13 descontada) | **0.84 h** |
| Contador visible del operador | `01:41:57 / 1.63 h` (bruto) |

El servidor **no tiene ningún impedimento** para cerrar: la sesión está activa, no hay fin declarado, no hay horas previas y el tiempo declarado estaría dentro del umbral (incluso 1.63 h netas no piden motivo ni aprobación, porque 1.63 ≤ 1.63 + 1).

### 5.2 Causa raíz: el reloj del formulario se congela al abrir la ficha

En `src/modulos/produccion/componentes/detalle-proceso-operador.tsx`:

```ts
// línea 442
const [ahoraAviso] = useState(() => new Date());   // se captura una sola vez, nunca se actualiza
```

Todo el cierre usa ese instante congelado:

- `horasTranscurridasSesion(..., ahoraAviso)` (línea 561) y `horasNetasEntre(..., ahoraAviso)` (566) para decidir si el campo es obligatorio.
- `horaFinSugeridaTexto` (572): `inicio + estimado`, formateado en hora del taller.
- `resolverHoraFinSesion(horaFinEfectiva, inicio, ahoraAviso)` (579).
- `horaActualTaller()` (1005-1007): devuelve **la hora del montaje**, no la hora actual.
- `corregirHoraReal()` (1010-1015): prellena el campo con esa hora del montaje.

Y el error se lanza en `ejecutarCierre` (1038-1055) cuando `horaFinResuelta` es `null`:

> «La hora real debe estar entre el inicio de la sesión y ahora.»

`resolverHoraFinSesion` (`src/modulos/produccion/utilidades/horas-extra.ts`, 85-104) acepta un instante solo si:

```
inicio_sesion <= instante <= ahora + 2 minutos
```

El `ahora` que recibe es el congelado. Por eso la ventana válida es la de los **dos minutos siguientes al montaje de la ficha**, no la de ahora.

### 5.3 Reproducción determinista con los datos reales

Se replicaron las funciones del cliente (`ahoraHoraInputNegocio`, `fechaLocalNegocio`, `fechaHoraLocalTallerIso`, `resolverHoraFinSesion`) con el inicio real `2026-12-03T11:53:17-08:00` y distintos momentos de montaje de la ficha:

| Montaje de la ficha | Ventana válida | `13:31` (estimado) | `13:40` (hora real) | Prellenado de «Corregir» |
| --- | --- | --- | --- | --- |
| 11:53:10 | 11:53:17 – 11:55:10 | `null` | `null` | `11:53` → `null` |
| 11:55 | 11:53:17 – 11:57 | `null` | `null` | `11:55` → válido (≈0.03 h) |
| 12:30 | 11:53:17 – 12:32 | `null` | `null` | `12:30` → válido |
| 13:40 | 11:53:17 – 13:42 | válido | válido | `13:40` → válido |

Solo funciona una ficha **recién abierta**. Con la ficha abierta desde antes de las 13:29, cualquier hora real se rechaza. Y si se abrió **antes de las 11:53:17** (lo normal: la ficha tiene el botón «Iniciar proceso», línea 3385), el propio prellenado `11:53` cae antes del inicio (`11:53:00 < 11:53:17`) y también se rechaza.

Esto explica el síntoma exacto: la ficha se abrió para iniciar la sesión, se dejó abierta mientras se trabajaba y, al intentar cerrar, la guía muestra «Ahora 11:53» y todo lo que el operador teclea (13:31, 13:40, …) es «futuro» para el formulario.

### 5.4 Por qué el mensaje es un callejón sin salida

- El campo solo aparece si el tiempo neto supera **estimado + 1 h** o si el operador pulsa **«Corregir hora real»**. Con 0.84 h netas, lo segundo es lo que ocurre.
- «Corregir hora real» abre el campo con la hora del montaje, no con la actual.
- El error ofrece «Corregir hora», que solo vuelve a enfocar el mismo campo (1046-1053). El operador no puede encontrar un valor que pase.
- Si la ficha sigue abierta, a las **~15:31** el tiempo neto superará 2.63 h y el campo aparecerá **obligatorio** aunque el operador no lo toque. A partir de ahí el cierre queda bloqueado sin salida hasta cerrar y reabrir la ficha.

### 5.5 El servidor no es el que bloquea

`public.registrar_hora_fin_sesion` (migración `20261201120000`) solo rechaza:

- `p_fecha_fin > now() + 2 minutes` (`fecha_fin_futura`),
- `p_fecha_fin < fecha_inicio` (`fecha_fin_anterior_inicio`),
- sesión que no esté activa (o pausa pendiente de avance).

Con `now()` real, una hora entre 11:53:17 y la actual pasa sin problema. El trigger de estimado tampoco se activa con 0.63–1.63 h netas. **El único bloqueo es la comparación contra `ahoraAviso`.**

### 5.6 El mismo patrón en el cierre de lote

`src/modulos/produccion/componentes/dialogo-cierre-lote.tsx` también congela el reloj al montar:

```ts
const [ahora, setAhora] = useState(() => Date.now());  // línea 197
```

y valida con `resolverHoraFinSesion(..., new Date(ahora))` (líneas 280, 310, 365, 483). La diferencia es que ese diálogo se monta al abrirlo, así que su ventana de 2 minutos empieza más cerca del cierre; si el operador lo deja abierto o tarda en capturar, reaparece el mismo bloqueo. Los textos de error son:

- «La hora real del lote debe estar entre el inicio de la sesión y la hora actual del taller.» (406-407)
- «La hora real de {ítem} debe estar entre el inicio de la sesión (…) y la hora actual del taller.» (486-487)

### 5.7 Punto a verificar: cierre individual de un ítem de lote

En la ficha, un ítem con `proceso.loteId` debería mostrar el aviso **«Este ítem se cierra junto con su lote»** y no el formulario individual (líneas 2274-2296). El error reportado pertenece al formulario individual, así que en la vista que usó el operador `loteId` no se resolvió (el mapeo es por `partida_id` + nombre exacto del proceso: `claveLotePartida`). Vale la pena confirmarlo en la ficha real antes de corregir: si `loteId` es `null` para un ítem de LAS16, el operador queda en la ruta equivocada (cierre individual de una sesión compartida) además del reloj congelado.

### 5.8 Inconsistencia adicional: el contador mide bruto, el estimado es neto

El contador del encabezado (`ContadorSesionVivo`) muestra `(ahora − inicio)` **bruto**, sin descontar la comida, y lo compara contra `horasEstimadas` (que el trigger mide **netas**). En esta sesión:

- a las 13:31 el contador muestra 1.63 h y se pone rojo,
- pero el tiempo neto es solo **0.63 h** (la comida de 12:00–13:00 no se cuenta),
- el estimado neto de 1.63 h se alcanza hasta las **14:31**.

No es el bloqueo, pero explica por qué el operador ve «01:41:57 / 1.63 h» y cree que ya excedió el estimado. El cierre sí usa horas netas (`horasNetasEntre`), así que la ficha y el contador discrepan.

---

## 6. Opciones de corrección (sin implementar todavía)

### 6.1 Bloqueo del cierre (prioridad alta)

**A. Reloj vivo en el formulario (mínimo y suficiente para desbloquear).**

- Sustituir `ahoraAviso` por un reloj que avance (hook de 30–60 s) o, más simple, usar `new Date()` dentro de `corregirHoraReal`, `resolverHoraFinSesion` y `ejecutarCierre`, dejando `ahoraAviso` solo para textos.
- Hacer lo mismo en `dialogo-cierre-lote` (misma clase de bug).
- El prellenado de «Corregir hora real» debe ser la hora **actual**, no la del montaje.

**B. Nunca dejar al operador en un callejón sin salida (regla crítica).**

- Si la hora no resuelve, el mensaje debe decir la ventana válida y ofrecer acciones reales: **«Usar ahora»** (reloj vivo) y, si aplica, **«Usar el fin del estimado»** cuando ese instante ya pasó.
- No basta con enfocar el campo: el operador necesita un valor que el servidor vaya a aceptar.
- Si el reloj del equipo está adelantado/atrasado, el servidor ya tolera 2 min; la UI debe reflejar esa misma tolerancia y no inventar una ventana distinta.

**C. Autoridad del servidor (robustez).**

- Considerar incluir el `now()` del servidor en el payload del proceso y validar contra él (con la tolerancia de 2 min), para que un reloj de PC desajustado no bloquee ni infle horas. La RPC ya es la autoridad final; la UI solo debe anticipar su respuesta.

**D. Flujo de lote.**

- Confirmar que un ítem de lote nunca llegue al cierre individual: si `loteId` no resuelve, corregir el mapeo o redirigir siempre a la ficha del lote.
- El cierre de lote debe usar el mismo reloj vivo y la misma salida accionable.

### 6.2 Horas declaradas y carga (prioridad media, decisión de producto)

**E. Correcciones que bajen horas deben mover `fecha_fin`.**

- Si se conserva el cálculo por intervalo (necesario para sesiones que cruzan medianoche), toda corrección debe escribir también `fecha_fin` (o marcar `sesion_invalida` y hacer que la RPC la excluya).
- Añadir una verificación/trigger que impida dejar `horas_netas` incoherentes con el intervalo, o centralizar la corrección en una RPC administrativa auditada.

**F. Que la carga lea `horas_netas` (cambio estructural).**

- Garantiza que «solo cuenten las horas declaradas» en todos los casos, incluidos descartes y sesiones inválidas.
- Costo: rompe el reparto por día de sesiones que cruzan medianoche (el motivo de `20261121020000`). Si se elige, hay que definir a qué día se atribuye una sesión nocturna.

**Recomendación:** A + B ahora (desbloqueo y regla crítica), y E para la limpieza histórica; dejar F para una decisión explícita con el PO.

### 6.3 Criterios de aceptación

- Con la ficha abierta desde antes del inicio, el operador puede declarar cualquier hora entre el inicio y ahora (con la tolerancia del servidor) y cerrar.
- La guía «Ahora» muestra la hora actual del taller, no la del montaje.
- Ningún error de hora termina en un campo que no acepta ningún valor: siempre hay una acción que produce un valor válido.
- Cerrar dentro del estimado no pide motivo; por encima de estimado + 1 h pide hora y motivo; por encima de 2 × pide aprobación.
- El cierre de lote se comporta igual y no permite cerrar un ítem suelto de un lote por la ficha.

### 6.4 Pruebas a agregar cuando se implemente

- Unitarias de `resolverHoraFinSesion` con un `ahora` que avanza (montaje anterior al inicio, montaje intermedio, hora tecleada futura).
- Componente: ficha montada a las 11:53, reloj avanzado a 13:40, «Corregir hora real» + `13:40` cierra; el mensaje ya no aparece.
- Componente: el prellenado de «Corregir» usa la hora viva.
- Componente del lote: mismo escenario con `DialogoCierreLote`.
- pgTAP/e2e: el servidor acepta el fin declarado y calcula las horas netas; rechaza solo futuro > 2 min o anterior al inicio.

---

## 7. Preguntas abiertas (para la próxima sesión)

1. **¿Cuánto se trabajó realmente en OP-001251 el 2-dic?** ¿2 h, 0 h u otra cantidad? Sin ese dato no se puede corregir el miércoles. Si son 2 h, el trigger actual pediría aprobación porque supera 2 × 0.25 h.
2. **¿Qué significa exactamente «cuando supere por 2 horas el límite establecido»?** Puede ser:
   - una tolerancia de 2 h antes de la pausa automática (hoy no existe: la pausa es exacta a la jornada);
   - el umbral de **2 × el estimado** que pide aprobación (ya existe);
   - una sesión que rebasa la jornada por 2 h.
3. **¿Se cambia la carga para que use siempre `horas_netas`** (opción F) o se mantiene el cálculo por intervalo y se exige mover `fecha_fin` en toda corrección (opción E)?
4. **¿Por qué la ficha de un ítem de LAS16 mostró el cierre individual?** Confirmar si `proceso.loteId` llegó `null` y por qué (mapeo por nombre de proceso, estado del lote, vista usada).
5. **¿Quién autoriza la corrección histórica de OP-001251** y con qué rastro? (aprobar el exceso con el flujo de supervisor o documentarlo como corrección administrativa). **Resuelto:** RPC administrativa auditada con el administrador de Manufacturing Group (§10.3).

---

## 8. Próximos pasos propuestos

1. Decidir la duración real de OP-001251 y si se corrige por el flujo de aprobación o por una RPC administrativa auditada.
2. Implementar A + B en la ficha y en el diálogo de lote, con pruebas de reloj vivo y de no-bloqueo.
3. Verificar el `loteId` de los ítems de LAS16 y, si corresponde, cerrar el paso al cierre individual.
4. Evaluar E (mover `fecha_fin` en correcciones) y dejar F para decisión del PO.
5. Recién después, limpiar el miércoles del láser con la duración real y volver a medir la matriz.

---

## 9. Anexo: consultas y referencias usadas

Consultas de solo lectura contra el proyecto remoto `pwnecbcynnqnvfwmvrnn` con
`npx supabase db query --linked "<sql>"` (nunca `db push`). Las principales:

- Sesión OP-001251: `select … from sesiones_trabajo where id='90968d24-…'`.
- Carga del día: `select * from public.obtener_carga_capacidad_diaria('2026-11-30','2026-12-05') where recurso_id='b5f1c7a3-…'`.
- Reparto por día: `privado.horas_sesion_en_fecha(inicio, fin, fecha)`.
- Sesión bloqueada: `select … from sesiones_trabajo where id='1ef5d44f-…'` + `privado.horas_estimadas_sesion(...)` + `privado.horas_netas_operador_dia(...)`.
- Estimado y proceso: `programacion_areas` + `metas_proceso_partida` + `catalogo_procesos`.

Archivos clave:

- `src/modulos/produccion/componentes/detalle-proceso-operador.tsx` (442, 561-590, 1005-1015, 1038-1055, 2274-2296, 2388-2493).
- `src/modulos/produccion/utilidades/horas-extra.ts` (`resolverHoraFinSesion`, 85-104; `horaFinEsFutura`, 60-68).
- `src/modulos/produccion/utilidades/cierre-estimado.ts` (umbrales y `horaFinSugerida`).
- `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx` (197, 280, 310, 365, 483).
- `src/modulos/produccion/componentes/contador-sesion-vivo.tsx` y `utilidades/contador-sesion.ts` (bruto vs neto).
- `supabase/migrations/20261201120000_cierre_lote_hora_real_por_item.sql` (`registrar_hora_fin_sesion`).
- `supabase/migrations/20261204090000_cierre_por_estimado.sql` (trigger y umbrales).
- `supabase/migrations/20261121020000_carga_horas_reales_por_dia.sql` (`horas_sesion_en_fecha` y carga).
- `docs/plan-cierre-por-estimado-2026-12-03.md` (antecedente y causa histórica).
- `docs/estado-actual.md` (cambios recientes del cierre por estimado y de la solicitud de exceso).

**Recordatorio:** §2 a §8 son el diagnóstico original (solo lectura). La implementación
y la corrección de datos se describen en §1.1 y §10.

---

## 10. Cambios entregados

### 10.1 Aplicación

- `src/modulos/produccion/componentes/detalle-proceso-operador.tsx`: reloj vivo cada 30 s,
  `horaFinEfectiva` sobre la hora actual, relectura del reloj en el clic, `usarHoraAhora()`
  y botón `usar-hora-ahora`, payload con `usarHoraServidor`.
- `src/modulos/produccion/componentes/dialogo-cierre-lote.tsx`: reloj y validación en el
  clic, `usarHoraAhoraLote()` y botón `usar-hora-ahora-lote`.
- `src/modulos/produccion/acciones/cerrar-sesion-operador.ts` y
  `cerrar-sesion-supervisor.ts`: declaran la hora (servidor o explícita) antes de
  justificar; la hora sellada solo se limpia si el cierre falla por algo distinto de una
  aprobación pendiente.
- `src/modulos/produccion/servicios/sesiones-servicio.ts` y `servicios/indice.ts`:
  `declararHoraFinAhoraServicio` (RPC con `p_fecha_fin: null`) y prioridad de
  `usarHoraServidor` en `cerrarSesionTrabajoServicio`.
- `src/modulos/produccion/validaciones/produccion.ts`: `usarHoraServidor` en ambos esquemas.
- `src/compartido/tipos/supabase.ts`: `registrar_hora_fin_sesion` acepta `p_fecha_fin: null`.

### 10.2 Base de datos

- `registrar_hora_fin_sesion(NULL)` sella `now()`; si ya había una hora declarada, la
  reutiliza para que el reintento tras una aprobación no mueva las horas autorizadas.
- `privado.validar_correccion_horas_sesion` (trigger `BEFORE UPDATE`): una sesión
  `finalizada` que baja `horas_netas` debe mover `fecha_fin`. Se excluye `sesion_invalida`.
- `public.corregir_horas_sesion_administrativa(sesion, horas, actor, motivo, correlación)`:
  reconstruye el fin desde el inicio, compensa la comida, recalcula brutas/netas y
  `privado.recalcular_tiempo_real_partida`, y deja el registro en `logs`. Solo `service_role`.

### 10.3 Corrección de OP-001251

- RPC ejecutada con el administrador `d52c81bc-c5b3-4c0c-a0ae-3528059a87dd` y motivo
  «Correccion solicitada por el cliente… 2 h (OP-001251, láser, 2026-12-02)».
- Resultado: `horas_brutas = 2.00`, `horas_netas = 2.00`, `fecha_fin =
  2026-12-02 16:56:07.630066+00`, partida `b2aeda66-…` en **150.00 min**.
- Carga del 2-dic (`obtener_carga_capacidad_diaria`), recurso LASER-01: **2.00 h reales**
  (antes 8.06 h). La fila de `sheet_metal` al 0.75 h es otro recurso y no se tocó.
- Rastro: `logs.accion = 'corregir_horas_sesion_administrativa'` con las horas y fechas
  anteriores y nuevas.

### 10.4 Verificación

- `npx tsc --noEmit` limpio.
- `npx eslint` limpio sobre los archivos tocados.
- `npx vitest run tests/unitarias/detalle-proceso-operador.test.ts
  tests/unitarias/dialogo-cierre-lote.test.ts`: 76 pruebas en verde, incluidas las nuevas
  de «cierra con la hora del servidor sin tocar el campo» y «Usar ahora».
- Suite unitaria completa: 3407/3410 en verde; los 3 fallos son timeouts de
  `rfq-alta-modal`, `rfq-archivos-historial` y `tema-sin-next-themes` bajo carga paralela,
  y pasan en aislamiento (sin relación con este cambio).
- El trigger se probó en remoto con un `update` de horas sin mover `fecha_fin`: responde
  `correccion_horas_requiere_fecha_fin` (bloqueado, sin cambios).

## 11. Observaciones nuevas del 2026-12-03

### 11.1 Otros operadores veían «Pausar sesión» y «Finalizar lote» de un lote ajeno

- **Causa raíz:** `DialogoDetalleLote` recibía solo `puedeOperar` (que es `true` para
  cualquier operador con sesión de piso). La ficha del lote no comparaba el operador
  dueño de `sesion` con el operador que estaba mirando, así que ofrecía acciones que el
  servidor rechaza (`cerrar_sesion_trabajo_operador` exige
  `v_sesion.operador_id = p_operador_id`).
- **Corrección:** `SesionLote` ahora expone `operadorId` (ya venía en la consulta); la
  ficha muestra un badge «Sesión de <operador>» y un aviso amigable, y oculta pausar,
  reanudar y finalizar cuando la sesión es de otra persona. Los handlers de pausa y
  reanudación de `espacio-operador` y `mi-panel-operador` validan la propiedad antes de
  llamar a la acción. El administrador conserva el cierre de un lote pausado por jornada.
- `espacio-operador` solo dispara la pausa automática de jornada sobre sesiones propias.

### 11.2 Botones sin color y apilados en el modal «Finalizar lote»

- **Causa raíz:** «Usar ahora», «Corregir hora real» y «Ajustar hora por ítem» usaban la
  variante `contorno` (solo borde) y «Ajustar hora por ítem» vivía en su propio bloque,
  debajo del texto, por lo que se perdía a la vista y alargaba el modal.
- **Corrección:** las tres acciones quedaron en la misma fila, junto a su texto de ayuda.
  «Usar ahora» y «Corregir hora real» usan `secundario` (relleno) y «Ajustar hora por
  ítem» usa `primario`, de modo que se distinguen del fondo y no obligan a desplazarse.

### 11.3 Verificación

- `npx tsc --noEmit` limpio.
- `npx eslint` limpio sobre los archivos tocados.
- 57 pruebas de ficha/lote/kanban + 143 de espacio, panel y detalle del operador en verde,
  incluidas las nuevas de «oculta pausar y finalizar cuando la sesión la lleva otro
  operador». La prueba de color del cierre de lote se sustituyó en §12 al retirar
  esos botones.

## 12. Cierre de lote con una sola hora real y reparto automático

### 12.1 Causa raíz del bloqueo de LAS17

- El prellenado por ítem usaba solo `horasEstimadas` como peso. En LAS17, IT01
  tenía 3.4 h e IT02 no tenía estimado: IT02 recibía fracción cero y ambos
  quedaban con la misma hora de fin.
- La validación exigía horas estrictamente crecientes y rechazaba esa igualdad
  con «La hora real de IT02 debe ser posterior a la del ítem anterior».
- Los minutos se calculaban como diferencias acumuladas entre horas de fin, así
  que dos ítems con la misma hora dejaban al segundo con cero minutos. No bastaba
  con permitir la igualdad: había que cambiar el modelo de reparto.

### 12.2 Corrección

- `dialogo-cierre-lote.tsx` muestra un único campo `Hora real de fin del lote`,
  siempre visible. Se prellena con la hora actual dentro del estimado, con
  `inicio + estimado` si ya se superó, o con el corte de jornada si la sesión
  está pausada por jornada.
- Se eliminaron las horas por ítem y los botones «Usar ahora», «Corregir hora
  real», «Ajustar hora por ítem» y «Usar el corte de jornada».
- `repartirMinutosLote` reparte los minutos netos del lote:
  - por `horasEstimadas` cuando todos los ítems tienen estimado;
  - por piezas pendientes cuando falta algún estimado;
  - en partes iguales cuando tampoco hay piezas.
  Reserva un minuto por ítem y usa el método del mayor residuo para que la suma
  coincida exactamente con la sesión y nadie reciba cero.
- Cada ítem muestra su tiempo asignado en solo lectura (`cierre-tiempo-<código>`),
  sin campo editable.
- La validación de horas estrictamente crecientes desapareció. Solo se valida
  que la hora del lote esté entre el inicio y la hora actual del taller.
- El cierre individual (`detalle-proceso-operador.tsx`) no cambió.

### 12.3 Verificación

- `npx tsc --noEmit` limpio.
- `npx eslint` limpio sobre el diálogo de lote, su prueba unitaria y el E2E.
- Pruebas unitarias del diálogo: 17 en verde, incluida la del ejemplo 0.45 h +
  0.75 h con 2 h reales (45 y 75 minutos), el respaldo por piezas de LAS17 y
  el reparto igualitario sin estimado ni piezas.
- E2E actualizado: ya no busca «Ajustar hora por ítem»; exige el campo único y
  el tiempo asignado de solo lectura.
- Sin migración: `cerrar_sesion_lote` ya acepta minutos por ítem y valida que la
  suma no exceda la sesión.
