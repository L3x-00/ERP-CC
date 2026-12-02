# Plan C8.7 — Un lote, una tarjeta: operador y Producción

**Nivel: T2 — Medio.** Solo presentación y una función pura de filtrado. Sin
esquema, RLS, permisos, RPC, dinero ni migración. La regla de lotes de 2+ ítems
no se modifica: se representa mejor un lote que ya existe.

- **Rama:** `fix/c8-7-lote-en-proceso-2026-12-02`, desde `290d1e3f` (`origin/main`).
- **Datos reales que originan la tanda:** `OP-001251` («alex prueba»), lote
  `LAS14` (`EN_PROCESO`, 180 piezas, IT01 100 + IT02 80), una sola sesión activa
  `90968d24…`. La duplicación es de presentación, no de datos.
- **Decisiones del PO (2026-12-02):**
  - **1a:** la tarjeta de la orden dice `En proceso por lotes · LAS14 · 2 ítems`
    y muestra el cronómetro.
  - **B:** en «En proceso» del tablero administrativo queda **una tarjeta por
    orden**; la tarjeta suelta del lote sale de esa columna y su ficha de solo
    lectura se integra en «Orden en piso».

## Comportamiento actual (causa)

| Superficie | Archivo:línea | Qué pasa |
|---|---|---|
| Kanban del operador | `vista-kanban-operador.tsx:127-136` | Pinta el lote con `GrupoLotesOrden`; `TarjetaLote` no tiene cronómetro. |
| Mi panel (página) | `pagina-mi-panel-operador.tsx:735-757` y `:760-806` | «Lotes activos» pinta el lote y «Mis procesos» vuelve a pintar el proceso representante del lote. |
| Kanban de Producción | `kanban-produccion.tsx:201-209` y `:210-325` | Pinta el lote y además la orden. La orden cae en «En proceso» porque `obtenerEstadoKanbanProduccion` ve una sesión activa (`tablero-produccion-servicio.ts:129`). |
| «Orden en piso» | `operacion-produccion.tsx:437-562` | El panel lateral solo recibe la orden; la ficha del lote vive en un `DialogoDetalleLote` aparte (`:375-386`). |
| Chip de tiempo | `contador-sesion-vivo.tsx:32-89` | Ya existe y se usa en tarjetas de proceso, pero no en `TarjetaLote`. |

## Reconciliación adversarial (2026-12-02)

La auditoría de contexto fresco encontró 12 puntos. Se aceptan y corrigen:

1. **Testids duplicados al pintar N fichas.** `DetalleLoteFicha` recibe
   `sufijoTestId` (por defecto `''`). El diálogo no lo pasa y conserva sus
   testids (`item-lote-<partida>`, `tiempo-acumulado-lote`, `contador-sesion-lote`,
   `estado-pausa-lote`). El panel pasa `-<loteId>` para que cada ficha sea única.
2. **El bloque de ítems tiene un botón.** `DetalleLoteFicha` acepta
   `onAbrirItem` opcional. El diálogo lo pasa (conserva «Ver ficha del ítem»);
   el panel no, y la ficha queda de solo lectura.
3. **Contadores del kanban.** Se calculan las columnas pintadas una sola vez:
   badge = tarjetas realmente pintadas; encabezado = suma de columnas activas.
4. **`datos.lotes` depende de los filtros del tablero.** Se documenta como
   límite aceptado: el panel solo puede mostrar lotes que el tablero cargó. El
   caso real (orden en bandeja/en proceso/pausada) sí los carga; una orden en
   «Lista» ya no tiene lote activo. No se agrega una consulta nueva.
5. **Una orden puede tener N lotes.** La tarjeta de la orden pinta **una línea
   por lote** en `en_proceso`; con un lote el texto es exactamente el de la
   decisión 1a.
6. **La pausa por jornada manda sobre el estado de la sesión.** El chip solo se
   muestra si el lote se lee «En proceso» (`estadoMostrado === 'EN_PROCESO'`) y
   la sesión es activa sin `pendienteActualizacionAvance`.
7. **El cronómetro debe desaparecer en pausa por jornada.** Se conserva la
   ausencia de `contador-sesion-lote` y la presencia de `estado-pausa-lote`.
8. **`compacta` no es exclusivo de Producción.** El chip se muestra igual en las
   tres superficies, con su límite; no se oculta por `compacta`.
9. **`loteId` no implica que el lote sea del operador.** El filtro de «Mis
   procesos» exige además que el operador lo haya reclamado o tenga sesiones en
   él. Un proceso solo disponible no se oculta.
10. **La firma del filtro.** Se agrega `operadorId` para no convertir el filtro
    en un segundo criterio implícito.
11. **Bandeja conserva su tarjeta de lote.** «Un lote, una tarjeta» aplica a
    «En proceso»; bandeja y pausada mantienen el paquete aprobado.
12. **`limiteHoras ?? 0`.** Se usa `?? null`; el contador ya trata ambos igual.

## Cambios

### 1. Chip en la tarjeta del lote (operador y Mi panel)

- **Archivo:** `src/modulos/produccion/componentes/tarjeta-lote.tsx`.
- Reutilizar `ContadorSesionVivo` (no crear otro motor).
- Mostrarlo solo cuando `estadoMostrado === 'EN_PROCESO'`, la sesión sea
  `activa` y no haya `pendienteActualizacionAvance`.
- `fechaInicio={lote.sesion.fechaInicio}`, `limiteHoras={lote.limiteHoras ?? null}`,
  `testId={`contador-sesion-lote-${lote.id}`}`.

### 2. Una tarjeta por orden en «En proceso» (Producción)

- **Archivo:** `src/modulos/produccion/componentes/kanban-produccion.tsx`.
- Precalcular columnas pintadas:
  - `en_proceso`: se omiten los lotes cuyo `ordenId` ya tiene tarjeta de orden
    en esa columna.
  - `bandeja` y `pausada`: se conserva la tarjeta del lote.
  - Lote sin orden correspondiente: se sigue pintando (red de seguridad).
- La tarjeta de la orden gana una línea por lote en `en_proceso`:
  `En proceso por lotes · <código> · <n> ítems` (`data-testid="lotes-orden-<ordenId>"`)
  y, si hay sesión activa, `ContadorSesionVivo`
  (`data-testid="contador-lote-orden-<loteId>"`).
- Badge de columna y encabezado cuentan solo las tarjetas pintadas.

### 3. Ficha de solo lectura del lote en «Orden en piso»

- **Archivo nuevo:** `src/modulos/produccion/componentes/detalle-lote-ficha.tsx`.
  - Extrae el cuerpo informativo de `DialogoDetalleLote`: estado, proceso,
    cantidad, ítems, material, primera pieza, sesión, tiempo acumulado,
    cronómetro/pausa, avance y aviso de primera pieza.
  - `onAbrirItem` opcional; sin él no hay botones.
  - `sufijoTestId` opcional para no duplicar testids.
- **Archivo:** `src/modulos/produccion/componentes/dialogo-detalle-lote.tsx`.
  - Usa `DetalleLoteFicha` y conserva fecha/turno, acciones y footer.
  - Mantiene sus testids actuales (sin sufijo).
- **Archivo:** `src/modulos/produccion/componentes/operacion-produccion.tsx`.
  - `lotesDeOrden = datos.lotes.filter(lote => lote.ordenId === ordenSeleccionada.id)`.
  - Después de `ResumenAdministrativoOrden`, sección plegable `Trabajo por lotes`
    (`data-testid="trabajo-por-lotes-orden"`) con una ficha por lote, solo si hay.

### 4. Mi panel: no repetir el proceso que ya está en un lote

- **Archivo:** `src/modulos/produccion/utilidades/mi-panel-operador.ts`.
  - `filtrarProcesosCubiertosPorLote(misProcesos, lotes, operadorId)`.
  - Excluye del render solo si el lote está visible **y** el operador lo reclamó
    o tiene sesiones en el proceso.
- **Archivo:** `src/modulos/produccion/componentes/pagina-mi-panel-operador.tsx`.
  - Aplicar el filtro antes del filtro de estado de la lista «Mis procesos».
  - `procesoSeleccionado` sigue buscando en `misProcesos`.

## Criterios de aceptación

1. En el kanban del operador, un lote activo muestra el cronómetro.
2. En «Lotes activos» de Mi panel, el lote muestra el cronómetro.
3. En «Mis procesos», el proceso representante de un lote propio no se repite;
   un proceso solo disponible sí permanece.
4. En «En proceso» de Producción hay una sola tarjeta por orden; dice
   `En proceso por lotes · <código> · <n> ítems` y muestra el cronómetro.
5. Al abrir «Orden en piso» de una orden con lote aparece `Trabajo por lotes`
   con la ficha completa en solo lectura.
6. Sin lote, las cuatro superficies se comportan como antes.
7. Sin migración ni cambio de datos.

## Pruebas

- `tests/unitarias/kanban-produccion-lotes-ui.test.ts`: orden + lote activo en
  «En proceso» → una tarjeta, texto y chip; badge = 1; lote sin orden se
  conserva como respaldo.
- `tests/unitarias/vista-kanban-operador-ui.test.ts`: lote activo → chip en
  `TarjetaLote`; lote pausado por jornada → sin chip.
- `tests/unitarias/mi-panel-operador.test.ts`: el filtro excluye el lote propio y
  conserva el proceso solo disponible.
- `tests/unitarias/detalle-lote-ficha.test.ts` (nuevo): muestra ítems, material,
  tiempo y chip; sin `onAbrirItem` no hay botones; el sufijo evita duplicados.
- `tests/e2e/lotes-ciclo-completo.spec.ts`: se mantiene el contrato del diálogo
  (`item-lote-*`, `tiempo-acumulado-lote`, `contador-sesion-lote`).
- Gates: `tsc --noEmit`, lint del diff, unitarias focales y completas
  (`--testTimeout=30000`), escaneo de mojibake.

## Riesgos y decisiones documentadas

- **Riesgo:** ocultar la tarjeta del lote en «En proceso» podría dejar sin
  representación un lote cuya orden no venga en el tablero. Mitigación: la red
  de seguridad pinta el lote si no hay tarjeta de orden en esa columna.
- **Trade-off:** el indicador «En proceso» de Mi panel sigue contando el proceso
  del lote; solo la lista visible queda deduplicada. Las horas se cuentan una vez.
- **Límite aceptado:** `Trabajo por lotes` usa `datos.lotes`, que respeta el
  filtro de estados/área del tablero. No se agrega una consulta nueva.
- **Fuera de alcance:** cambiar «Ver avance por proceso» (decisión 1a: se
  conserva); dividir un lote en varias tarjetas; tocar la regla de 2+ ítems;
  migraciones.
