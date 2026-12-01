# Plan — El lote cerrado sigue en «Pausada» y se repite en «Lista» (2026-12-01)

Nivel: **T3** — cambia la derivación de estado de `public.corridas` dentro de una
RPC `SECURITY DEFINER` del motor de sesiones, agrega un helper privado, un
backfill de datos y una prueba pgTAP. No toca RLS, dinero ni permisos; se trata
como T3 porque el estado de la corrida gobierna el tablero de piso y el cierre de
lotes ya estabilizado.

## Encargo del PO (normalizado)

Después de cerrar la sesión del lote `LAS09` con «Actualizar avance y finalizar»,
el lote sigue apareciendo en la columna **Pausada** del tablero del operador y,
además, sus ítems aparecen en **Lista** con la etiqueta de lote activo. Se pide
verificar y corregir con el mismo ciclo de desarrollo.

## Diagnóstico (datos reales, 2026-12-01)

- Sesión `24b01dec-de91-481f-b104-07e3beee41df`: `finalizada`, sin pendiente,
  `fecha_fin` = corte 11:26Z. Cierre a las 19:46Z.
- Corrida `LAS09` (`6a1912bd-4831-4f65-8818-063a19b66c7e`): sigue `PAUSADA`,
  sin ninguna sesión `activa`/`pausada`.
- Sus dos ítems ya cubrieron la meta de **su** operación: 200/200 y 150/150.
  `privado.partida_produccion_completa` devuelve `false` para ambos porque cada
  partida tiene una **segunda meta** (siguiente proceso) sin producir.
- `cerrar_sesion_trabajo_operador` decide la corrida con
  `NOT EXISTS (corrida_items WHERE NOT partida_produccion_completa(partida_id))`
  (`supabase/migrations/20261121030000_crit2_reclamo_por_operacion.sql:873-893`).
  Un lote cubre **una sola operación** por partida; si la partida tiene procesos
  posteriores, la corrida nunca llega a `COMPLETADA` y queda en `PAUSADA`.
- `pausar_sesiones_jornada_excedida` la dejó `PAUSADA`
  (`supabase/migrations/20261201090000_lote_pausado_jornada_cierre.sql:148-162`).
- El tablero solo oculta lotes `COMPLETADA`/`CANCELADA`
  (`src/modulos/produccion/servicios/lotes-tablero-servicio.ts:17` y `:80`) y
  `columnaOperadorLote` mapea `PAUSADA → 'pausada'`
  (`src/modulos/produccion/utilidades/columna-lote.ts:31-43`).
- Los ítems en **Lista** muestran la insignia «En lote LAS09» porque el estado de
  la corrida sigue activo (`src/modulos/produccion/componentes/tarjeta-orden-operador.tsx:228-239`);
  con `COMPLETADA` la insignia pasa a «Trabajado en lote LAS09».

## Decisión

El cierre de una sesión **finalizada** marca la corrida como `COMPLETADA` cuando:

1. no quedan sesiones `activa` ni `pausada` en la corrida, y
2. cada ítem del lote cubrió la meta que corresponde al proceso de la corrida
   (`privado.meta_proceso_corrida_b4`), aunque la partida tenga procesos
   posteriores.

Si falta una meta, se conserva el comportamiento actual (`PAUSADA`/`EN_PROCESO`).
Una **pausa** (`p_estado_destino = 'pausada'`) nunca marca la corrida como
completada, aunque la operación ya esté cubierta: el lote sigue pendiente de
avance.

Una corrida de un solo ítem no es un lote: mantiene el criterio histórico de
`privado.partida_produccion_completa`. Una partida sin metas (legacy) también lo
mantiene.

Se repara el dato existente con un backfill acotado a corridas `EN_PROCESO` o
`PAUSADA`, con al menos una sesión `finalizada` (cierre real), sin sesiones
`activa`/`pausada` y con la operación del lote completa.

## Tareas

1. **Migración** `supabase/migrations/20261201190000_lote_completo_por_operacion.sql`
   - `privado.corrida_proceso_completo(uuid)`: recorre `corrida_items`, resuelve
     la meta del proceso con `privado.meta_proceso_corrida_b4` y exige
     `sum(avance) >= meta_piezas`. `SECURITY DEFINER`, `STABLE`,
     `search_path = ''`. Sin metas → `partida_produccion_completa`; un solo ítem
     → `partida_produccion_completa`; meta ambigua/ausente que no corresponde →
     `false` sin propagar la excepción.
   - Recrear `public.cerrar_sesion_trabajo_operador` con el cuerpo vigente
     (`pg_get_functiondef` local) y solo el cambio del bloque de estado de
     corrida (finalizada + sin sesiones abiertas + helper). Sin cambios de
     firma, ACL ni comportamiento restante.
   - Backfill de corridas detenidas con cierre real y operación completa.
   - `REVOKE ALL` del helper a `PUBLIC, anon, authenticated, service_role`.
2. **Prueba pgTAP** `supabase/tests/lote_completo_por_operacion.test.sql`
   - Lote de 2 ítems × 2 metas: cierre con la operación completa ⇒ corrida
     `COMPLETADA` y partida **no** completa. Parcial ⇒ `PAUSADA`.
   - Pausa con la operación cubierta ⇒ corrida no `COMPLETADA`.
   - Partidas legacy sin metas, corrida de un solo ítem y meta ambigua que no
     aborta el cierre.
   - Backfill real (mismo `UPDATE`) y ACL del helper.
3. **Prueba unitaria** focal de tablero: `columnaOperadorLote('COMPLETADA')`
   devuelve `null` (ya cubierto; se revisa que siga) y el lote `COMPLETADA` no
   se lista en ninguna columna.
4. **Documentación**: `errores.md` (caso nuevo) y `docs/CUELLOS-DE-BOTELLA.md`
   (cuello nuevo) en el mismo PR.
5. **Prueba C29**: anclar la jornada de `cierre_lote_justificacion_pausa` a un día
   completo anterior; con `now() - 9 h` el descuento de comida dependía de la
   hora en que corriera la prueba y fallaba entre 12:00 y 13:00 de Tijuana.

## Criterios de aceptación

- Tras cerrar el último ítem de un lote cuya operación está cubierta, la tarjeta
  del lote desaparece de «Pausada» y sus ítems muestran «Trabajado en lote».
- Un lote con piezas pendientes sigue en «Pausada».
- Un lote pausado con avance pendiente sigue en «Actualizar avance».
- No cambia el cierre de sesiones sueltas ni el de la última operación.
- `tsc`, lint focal, unitarias, pgTAP focal y E2E focal en verde.

## Verificación

- `docker cp` + `psql` de la migración y `supabase/tests/…` en local.
- `pnpm exec tsc --noEmit`, ESLint focal, unitarias focales y completas.
- E2E `tests/e2e/lotes-ciclo-completo.spec.ts` con Supabase local.
- Migración remota con `supabase db query --linked --file` y registro en
  `supabase_migrations.schema_migrations`; comparar `md5(prosrc)` y ACL.
- Escaneo de mojibake sobre `git diff --name-only`.

## Riesgos

- El helper nuevo consulta avances por meta; usa el mismo criterio que el cierre
  de lote, sin tocar `partida_produccion_completa` (que sigue gobernando la
  orden).
- El backfill solo actúa sobre corridas sin sesiones abiertas y con la operación
  completa; cualquier duda deja el estado intacto.
- Otras tarjetas siguen mostrando horas en la zona del navegador (deuda previa,
  fuera de este corte).

## Resolución de la auditoría adversarial

Auditoría independiente (solo lectura) sobre el plan y el código vigente. Se
atendió lo siguiente antes de implementar:

| Hallazgo | Resolución |
| --- | --- |
| B1. El backfill podía cerrar un lote pausado a propósito | Se exige al menos una sesión `finalizada` y **ninguna** `activa`/`pausada`. Una pausa deja la sesión `pausada`, así que el predicado no la toca; una pausa seguida de cierre real sí es un cierre y debe completar |
| B2. Partida legacy sin metas devolvería `false` | El helper delega en `privado.partida_produccion_completa` cuando el ítem no tiene metas. Probado con un lote de 2 ítems sin metas |
| B3. Un `RAISE` de `meta_proceso_corrida_b4` abortaría el cierre | Se capturan solo `22023`, `23514` y `P0002` alrededor de la resolución de la meta y se devuelve `false`. No se usa `WHEN OTHERS`. Probado con una meta ambigua en otro ítem: el cierre sigue y la corrida no se completa |
| B4. La meta resuelta podría ser la operación equivocada | Se usa el mismo resolvedor que `cerrar_sesion_lote` y `registrar_avance_corrida_b4`, no un criterio nuevo. Una partida de una sola meta sigue la misma ruta legacy que ya usan esas RPC |
| B5. `cerrar_pausa_sin_producir` deja el mismo estado | Fuera de este corte: esa RPC no produce piezas y devuelve la operación al pool, así que el lote debe seguir pendiente. Se registra como límite conocido, no se parchea a ciegas |
| B6. Se alteraba el cierre de corridas de un solo ítem | El helper usa `partida_produccion_completa` cuando la corrida tiene un solo ítem. Probado |
| A1. Conservar el guard de `CANCELADA` | El `UPDATE` a `COMPLETADA` se limita a `PLANIFICADA`, `EN_PROCESO`, `PAUSADA` |
| A2. Propiedades del helper | `SECURITY DEFINER`, `STABLE`, `search_path = ''`, owner `postgres`; ACL revocada a todos los roles |
| A3. Otro operador pausado en la corrida | El guard exige que no queden sesiones `activa`/`pausada`; el lote permanece `PAUSADA` hasta ese cierre |
| A4. Guard anti-duplicados de lotes | La RPC de creación ya rechaza re-programar una meta cubierta por cantidad (`corrida_cantidad_invalida`), así que la misma operación no puede entrar en un segundo lote. No se amplía el guard por partida porque la siguiente operación sí debe poder lotearse |
| A5. `completar_corrida` sobre una corrida ya `COMPLETADA` | La acción administrativa solo se ofrece para corridas activas y la RPC rechaza `COMPLETADA`; no se cambia en este corte |
| A6. Pruebas insuficientes | El pgTAP nuevo cubre la ruta real (`cerrar_sesion_lote`), el cierre directo, pausa, legacy, un ítem, meta ambigua, el mismo `UPDATE` del backfill y ACL |
| A7. Avance administrativo suma toda la meta | Es el mismo criterio de `partida_produccion_completa` y de la creación de lotes; se declara explícitamente |
| A8. Copiar 450 líneas | El cuerpo se generó desde `pg_get_functiondef` del entorno local y se verificó que prefijo y sufijo son idénticos al original: el único cambio es el bloque de estado de la corrida |
| T1. Cambio semántico de `COMPLETADA` | Decisión de producto de este corte: `COMPLETADA` sigue sacando el lote del tablero y la insignia del ítem pasa a «Trabajado en lote». Los consumidores activos (`completar_corrida`, `iniciar_corrida`, tablero) se revisaron |
| T2. El lote completado ya no se puede abrir desde el tablero | La vía es la insignia del ítem en «Lista», que ahora dice «Trabajado en lote». Cambiar la UX de completados no se pidió |
| T3. Reclamos activos | Deuda previa fuera de este corte |
| R1. Cita incorrecta del filtro del tablero | Corregida en el diagnóstico |
| R2. «Estancadas» sin predicado | El predicado quedó explícito en la migración y en la prueba |
| R3. `columnaOperadorLote('COMPLETADA')` | Se conserva como guardia de regresión de la unitaria existente |

