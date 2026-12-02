# Plan: mostrar el cierre administrativo pendiente en la cola de Órdenes (2026-12-01)

**Nivel: T2** — una consulta (proyección operativa) y UI en varios archivos, sin reglas de
negocio, permisos ni datos financieros nuevos.

## Observación del PO

En la vista administrativa de **Órdenes** no se distingue qué órdenes están pendientes de
**cierre administrativo**. El estado solo aparece al abrir la ficha (`Cierre administrativo
pendiente` junto al badge). Ejemplo real: `O-1126_20` se ve como **Cerrada** en la tabla y su
ficha confirma que falta el cierre administrativo. Solo se pide el ajuste visual.

## Causa

- C19 (`supabase/migrations/20261116130000_c19_cierre_por_entrega.sql`): la entrega total deja
  `estado_sii = 'CERRADA'` y el cierre administrativo (`cerrada_admin_en`) pendiente hasta
  registrar costo y margen. Es el único camino que produce ese par (verificado en la
  migración); `cerrar_orden_administrativa` escribe ambos campos a la vez.
- `ficha-orden.tsx:110` calcula `cierreAdminPendiente = estado === 'CERRADA' &&
  cerradaAdminEn === null` porque `ficha-orden-servicio.ts:86` sí selecciona `cerrada_admin_en`.
- La cola usa `COLUMNAS_ORDEN_OPERATIVA` (`tipos/ordenes.ts:167`), que **no** incluye
  `cerrada_admin_en`, y `OrdenTabla` no tiene el dato. Por eso la tabla no puede pintarlo.

## Cambio

1. `src/modulos/ordenes/tipos/ordenes.ts`
   - `COLUMNAS_ORDEN_OPERATIVA` incluye `cerrada_admin_en`.
   - `FilaOrdenOperativa` lo declara.
   - `OrdenOperativa` lo expone como `cerradaAdminEn?: string | null` **opcional**: así `Orden`
     sigue siendo asignable a `OrdenOperativa` y no se tocan los fixtures de la entidad
     completa. `filaAOrdenOperativa` siempre lo llena.
   - `filaAOrdenOperativa` lo mapea.
2. `src/modulos/ordenes/utilidades/cierre-administrativo.ts` (nuevo): helper
   `cierreAdministrativoPendiente({ estadoSii, cerradaAdminEn })` con la regla C19 en un solo
   lugar; lo usan la ficha y la cola.
3. `src/app/(privado)/ordenes/page.tsx`: pasa `cerradaAdminEn: orden.cerradaAdminEn ?? null`.
4. `src/modulos/ordenes/componentes/tabla-ordenes.tsx`: campo `cerradaAdminEn` **requerido** en
   `OrdenTabla` (la página siempre lo entrega) y pastilla ámbar «Cierre administrativo
   pendiente» bajo el badge, en una fila `flex-wrap` con `data-testid`
   `cierre-admin-pendiente-<folio>`; el texto se envuelve en móvil sin estirar la fila con una
   tercera línea rígida.
5. `src/modulos/ordenes/componentes/ficha-orden.tsx`: usa el helper (mismo comportamiento).
6. `src/modulos/ordenes/tipos/resumen-orden.ts` + `servicios/resumen-orden-servicio.ts` +
   `componentes/modal-resumen-orden.tsx`: el resumen que se abre desde la fila también muestra
   la pastilla; sin esto la misma fila contradecía su propio resumen («Cerrada» sin aviso).
7. Pruebas: nueva `tests/unitarias/tabla-ordenes-cierre-admin.test.ts` (helper y pastilla
   visible/ausente), `cerradaAdminEn: null` en los cinco fixtures de `OrdenTabla`, y aserción
   E2E en `tests/e2e/ordenes-estados-sii.spec.ts`: tras la entrega total la cola muestra la
   pastilla (`porTestIdVisible`, CUELLOS §96) y, después del cierre administrativo, ya no está.
8. Documentación: `content/docs/ordenes.mdx` (qué significa la pastilla) y `errores.md` #39.

## Exclusiones

- No se agrega un filtro nuevo por cierre pendiente (el PO pidió solo el ajuste visual).
- No cambia la RPC `cerrar_orden_administrativa` ni la regla de C19.
- No se toca el panel de Cierre administrativo ni los permisos: la pastilla es informativa y se
  muestra con `orden_vista`, igual que en la ficha (`cerrada_admin_en` ya está en el GRANT por
  columna).
- La comparativa no pinta estado y el tablero de Producción oculta las entregadas: no hay
  contradicción que corregir allí.

## Verificación

- `pnpm exec tsc --noEmit`, `pnpm lint` y escaneo de mojibake.
- Unitarias focales (`tabla-ordenes-*`, `ordenes-confidencialidad-c4-3`, `ficha-orden*`,
  `resumen-ordenes`, `comparativa-ordenes`, `control-piso-hoja-trabajo`) y luego la suite
  completa que fija el plan de CI.
- E2E del módulo (`ordenes-estados-sii.spec.ts`) en el PR; el clasificador asigna nivel
  «módulo ordenes» (unitarias cambiadas, integración completa, 9 specs E2E).

## Riesgos

- La columna extra viaja también en las consultas de Producción que comparten
  `COLUMNAS_ORDEN_OPERATIVA`: un `timestamptz` por fila, sin impacto medible.
- Órdenes históricas con `estado_sii = 'CERRADA'` y `cerrada_admin_en` nulo mostrarán la
  pastilla. Es correcto (el cierre sigue pendiente), pero conviene confirmarlo con el PO si
  aparecen muchas.

## Auditoría adversarial (1 ciclo)

Hallazgos aplicados: intersección que rompía la asignabilidad de `Orden` (se vuelve opcional);
`OrdenTabla` requerido obliga a actualizar cinco fixtures (listados); la aserción E2E debe usar
`porTestIdVisible` y solo cabe tras la entrega (`:354`) y tras el cierre (`:407`), con
precondición en BD; el resumen modal debía incluir la pastilla o quedar excluido con motivo.
Corregida también la numeración: `errores.md` de `origin/main` termina en #38, no en #31.
