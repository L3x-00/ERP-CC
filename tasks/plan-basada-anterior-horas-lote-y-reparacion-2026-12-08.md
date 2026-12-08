# Plan 2026-12-08 — Copia "basada en anterior", horas estimadas del lote y reparación O-1226_06

## Encargo

Atender las observaciones del cliente sobre el flujo de una orden nueva "basada en"
una orden cerrada (puntos 1–3), la sección de pausa del operador (punto 4), el
cálculo de horas estimadas del lote (punto 5) y el cierre de sesión con fecha y
motivo (punto 6). Incluye reparar la orden O-1226_06 / corrida LAS21, que se
cerró con 0.24 h cuando la sesión llevaba cerca de 5 h abierta.

## Alcance

- Puntos 1–3: investigación y explicación del flujo actual, sin cambios de código.
- Punto 4: implementado (sección de pausa desplegable).
- Punto 5: análisis y propuesta; bloqueado hasta que el PO defina la fuente de horas.
- Punto 6: implementado (fin real y motivo solo cuando se excede el estimado).
- Reparación: planificada; requiere autorización por ser datos de producción.

## Exclusiones

- No se copian precios, importes ni cuentas por cobrar en la copia de orden.
- No se toca la lógica comercial de propuestas ni la facturación.
- No se reescribe historial de sesiones ajenas a O-1226_06.

## Puntos 1–3 — Cómo funciona hoy "Nueva basada en esta"

### Recorrido completo

1. En la ficha de una orden con `estado_sii` `PRODUCCION_COMPLETADA` o `CERRADA`
   (y que no sea histórica) aparece el botón **Nueva basada en esta**
   (`ficha-orden.tsx`, testid `ficha-crear-basada-en-anterior`). Exige permiso
   `aprobar_ordenes`.
2. El diálogo solo pide **fecha de compromiso** (por defecto hoy, se envía a las
   18:00 UTC). El texto avisa que no copia precios ni CxC.
3. La acción `crearOrdenBasadaEnAnteriorAccion` llama a la RPC
   `public.crear_orden_basada_en_anterior(orden_origen, actor, fecha)`.
4. La RPC copia de cada partida de origen: `codigo_pieza`, `codigo_item`,
   `descripcion`, `cantidad_solicitada`, `unidad_medida`, `material_id`,
   `catalogo_material_id`, `propuesta_item_id`, `tiempo_estimado_minutos`,
   `maquina_asignada`, `area_trabajo_codigo`, `procesos`, `es_externo` y
   `proveedor_externo`. Después llama a `crear_orden_produccion` con
   `cotizacion_id = NULL`.
5. `crear_orden_produccion` crea la orden con folio `OP-######`, `estado =
   'borrador'` y `estado_sii = 'CONFIRMADA'` (valor por defecto), e inserta las
   partidas. No crea `programacion_areas`.
6. La RPC guarda `orden_origen_id` y `fecha_compromiso_comercial`, y la pantalla
   redirige a la ficha de la orden nueva.

### Qué hereda y qué no (evidencia: OP-001252, creada 2026-12-08 07:02 UTC)

Hereda: cliente, prioridad, fecha de compromiso, las partidas con su
especificación técnica (material, cantidad, área, procesos, minutos estimados) y
el vínculo `orden_origen_id` con O-1226_05 (`completada` / `CERRADA`).

No hereda:

| Dato | Estado en OP-001252 | Consecuencia |
| --- | --- | --- |
| `folio_sii` | `NULL` | La copia no tiene folio SII; no se comporta como continuación comercial. |
| `propuesta_id` / `propuesta_revision_id` | `NULL` | Se pierde el linaje con la propuesta aceptada. |
| `snapshot_json` | `{}` | Sin ruteo por operación (equipo, grupo, horas por paso), sin archivos congelados ni totales. |
| `archivos` | 0 | Los planos de la orden origen no se ven en la copia. |
| `material_cliente_item` | No aplica (sin revisión) | Una pieza con material del cliente se trata como material propio y el cierre exige consumo valorizado. |
| `programacion_areas` | 0 | Planeación arma el ruteo desde cero, sin equipos ni horas sugeridas. |
| Precios, importes, CxC | No se copian (por diseño) | La copia no sirve para facturar ni entregar con importes. |

La copia sí aparece en Planeación porque `estado_sii = 'CONFIRMADA'`, pero llega
incompleta: sin ruteo, sin archivos y sin reconocer material del cliente.

### Propuesta de flujo completo (para decidir)

- **A. Repetición técnica (recomendada):** extender la RPC para copiar también
  `propuesta_revision_id`, `propuesta_id` y un `snapshot_json` reconstruido desde
  la orden origen (ítems con su `ruteo`, archivos congelados por id, sin precios),
  además de `orden_origen_id`. Con eso Planeación recibe equipos y horas por
  operación, el material del cliente se reconoce y los planos se ven. Los precios
  siguen fuera y la UI lo dice.
- **B. Repetición comercial:** generar una propuesta/revisión nueva con precios
  actualizados. Es otro flujo (comercial), no una copia de producción.
- **C. Dejarlo como está:** renombrar el botón y bloquearlo cuando el origen no
  tenga snapshot, para no prometer una copia que no llega completa.

Sin decisión del PO no se toca código de 1–3.

## Punto 4 — Pausa del operador (implementado)

En `dialogo-detalle-lote.tsx`, motivo, piezas y notas + botón **Pausar sesión**
quedan dentro de `SeccionDesplegable` (cerrada por defecto, testids
`abrir-pausa-lote` / `pausa-lote`). **Finalizar** y **Reanudar** siguen visibles.
Solo cambia la presentación; el envío es el mismo.

## Punto 5 — Horas estimadas del lote (bloqueado)

Hoy `lotes-tablero-servicio.ts` calcula `horasEstimadas` por ítem sumando
`programacion_areas.horas_estimadas` (sin continuaciones) y `limiteHoras` es la
suma de los ítems. Para LAS21 (O-1226_06):

| Fuente | IT01 | IT02 | Total |
| --- | --- | --- | --- |
| `programacion_areas` (hoy) | 0.25 h | sin AR | **0.25 h** |
| Ruteo completo del snapshot | 0.20 h (0.15 LASER + 0.05 DOB) | 0.17 h (0.13 + 0.04) | **0.37 h** |
| Solo el proceso del lote (LASER) | 0.15 h | 0.13 h | **0.28 h** |
| `tiempo_estimado_minutos` de partida | 12.0 min | 10.2 min | **0.37 h** |
| Expectativa del PO | — | — | **0.50 h** |

Ninguna regla produce 0.50 h; 0.50 = 2 × 0.25 h (la AR de IT01 repetida en ambos
ítems). Hay que definir la fuente antes de codificar. La opción natural para el
cliente es ruteo por ítem con respaldo a `tiempo_estimado_minutos` (funciona
también en copias, que no tienen snapshot), pero da 0.37 h, no 0.50 h.

## Punto 6 — Fin real y motivo en el cierre (implementado)

- El fin se precarga con el reloj actual (o el corte de jornada si está pausada);
  nunca con el fin estimado.
- El panel de motivo se abre en cuanto `transcurrido > estimado` (antes solo con
  estimado + 1 h).
- La fecha solo se muestra cuando el fin sugerido cae en otro día que hoy.
- Los valores se congelan al abrir el panel y el lote no cierra sin motivo y fin
  real.
- El aviso de aprobación se conserva; el servidor mantiene su piso
  (`horas > 2 * estimado` y `estimado >= 1` o `horas > estimado + 1`).

## Reparación de O-1226_06 / LAS21 (requiere autorización)

Firma del error (verificada en remoto):

- Sesión `70e13da0-2646-4141-a489-cdaf6d641ca5`: `finalizada`, inicio
  15:08:50 UTC, fin declarado 15:23:00 UTC, 0.24 h, 60 pz.
- Corrida `7e459dd1-7ece-4479-ae13-2ce831194581` (`LAS21`): `COMPLETADA`.
- AR `41c3ef91-83d3-4e56-9230-16f08e27b81d` (IT01 LASER 0.25 h): `completada`.
- Avance del cierre (20:06:41 UTC): IT01 60 pz con sesión, IT02 50 pz sin sesión.
- Tiempos declarados: 8 min (IT01) y 6 min (IT02).
- Consumo: 1 m² por ítem (valorizado, sin movimiento de inventario).
- La orden sigue `en_proceso` / `EN_PRODUCCION`.

Plan propuesto (una transacción con guardas por folio, sesión y firma):

1. Borrar los 2 avances y los 2 tiempos declarados creados por el cierre errado.
2. Dejar la sesión en `activa`: `fecha_fin`, `fecha_fin_declarada`, `horas_*`,
   `piezas_producidas` y motivos a `NULL`; conservar `fecha_inicio`.
3. Regresar la corrida a `EN_PROCESO` y la AR a `en_proceso`.
4. Conservar el consumo de material (1 m² por ítem): el material sí se usó y así
   el cierre no lo vuelve a pedir.
5. Registrar `orden_eventos_cambio` con tipo `reparacion_reapertura_lote`, actor
   y detalle del antes/después.
6. No tocar otras órdenes ni datos de otros operadores.

Después de la reparación el operador cierra con el modal nuevo: fin real ~20:06
UTC y motivo de olvido, quedando ~5 h reales. La sesión reabierta sigue sumando
tiempo hasta ese cierre.

Riesgo: la reparación borra avance y tiempos del cierre errado; el consumo se
conserva. Es irreversible, por eso requiere autorización explícita.

## Verificación

- `tsc --noEmit`, ESLint de los archivos tocados y escaneo de mojibake.
- Vitest completo (410 archivos) y pruebas enfocadas de cierre, pausa y horas.
- E2E de lote actualizado; se valida en CI (no corre local en el worktree).
- Tras la reparación: consultas de control de sesión, corrida, AR, avances y
  consumo; cierre de prueba con el modal nuevo.

## Decisiones pendientes del PO

1. Fuente de las horas estimadas del lote (ruteo 0.37 h / solo proceso 0.28 h /
   AR actual 0.25 h / otra regla que dé 0.50 h).
2. Autorización de la reparación de O-1226_06 y si se implementa como migración
   con guardas o como SQL puntual revisado.
