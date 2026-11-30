# Plan: error de jornada accionable para el operador — 2026-11-30

## 0. Evidencia (solo lectura, remoto)

- Orden `O-1126_19` (`2f352db9-5c91-4e9a-ab3e-83ba01eb7a35`), partida IT01 (`9f9939af-…`), meta CORTE LASER (`c9c849a6-…`).
- `privado.horas_estimadas_proceso(...)` = **0.25 h**.
- `privado.jornada_laboral_dia((now() AT TIME ZONE 'America/Tijuana')::date)` = **0 h** (domingo en Tijuana).
- No hay reclamo ni programación para esa partida; `reclamos_activos_hoy` = 0. Por tanto el rechazo no es por acumulación ni por exceso real de 8 h: es **día cerrado**.
- `iniciarProcesoDirectoAccion` (`espacio-operador.ts:277-284`) llama a `reclamarProcesoOperadorServicio`, que recibe el `check_violation` `proceso_excede_jornada`.
- `mensajeErrorSesion` (`sesiones-servicio.ts:944-945`) lo convierte en «El proceso requiere más de 8 h y no cabe en una jornada», engañoso y sin salida.

## 1. CLAIM

«El operador recibirá la causa exacta (día cerrado / sábado corto / operación >8 h / jornada ya ocupada) y una acción concreta, sin códigos técnicos, y el mensaje seguirá siendo honesto cuando la causa sea otra.»

## 2. Cambio propuesto (una tanda)

- Helper puro `mensajeJornadaInvalida(codigo, fecha)` en `src/modulos/produccion/utilidades/mensajes-error-produccion.ts`:
Orden de decisión (evita diagnósticos falsos):

1. `horasJornadaDia(fecha) === 0` → día cerrado, cualquiera sea el código.
2. `capacidad_diaria_insuficiente` con jornada > 0 → texto **neutro**, porque el mismo código se lanza tanto por horas ya reservadas como por una reserva cuya propia duración excede la jornada (no distinguible solo con `codigo` y `fecha`): «No hay capacidad suficiente ese día para esta reserva. Elige otra fecha o pide a Planeación dividir la operación.»
3. `proceso_excede_jornada` con jornada 4 → «El sábado hay solo 4 h de jornada y esta operación no cabe. Elige un día laboral o pide a Planeación dividirla.»
4. `proceso_excede_jornada` con jornada 8 → «Esta operación necesita más de 8 h y no cabe en un día. Pide a Planeación repartirla en varios días.»
5. `jornada_cerrada` → mismo texto de día cerrado.
- **`mensajeErrorSesion(error, contexto?: { fecha?: string })`** resuelve estos códigos **antes** del `switch`, con la fecha del contexto; el texto viejo del `switch` desaparece para esos códigos. `describirErrorProduccion(codigo, fecha?)` hace lo mismo para las rutas que lo llaman directo (`detalle-proceso-operador.tsx:1316` pasa su `fecha`). Si no hay fecha, el fallback es un texto honesto y sin códigos: «Ese día no tiene jornada suficiente para esta operación. Revisa la fecha o pide a Planeación que la reprograme.» Nunca se usa `fraseDesdeCodigo` para estos códigos. No se añaden entradas estáticas date-blind al mapa.
- Las tres rutas que ya tienen la fecha la pasan: `iniciarProcesoDirectoAccion`, `reclamarProcesoAccion` (`:83`) y `moverReclamoAccion` (`:120`). El helper se aplica **solo** a códigos de jornada; `recurso_ocupado` y demás conservan su mensaje.
- Los mensajes son autodescriptivos e incluyen la acción, así que no dependen de que la UI consuma `codigo`.
- Tests unitarios del helper y del mapeo en la acción.

## 3. Riesgos

- `horasJornadaDia` es la misma regla que usa la BD (lunes–viernes 8, sábado 4, domingo 0). Si el servidor usara otra fecha (por ejemplo al reclamo con `p_fecha` distinta), el mensaje se calcula con la fecha enviada por el cliente, que es la que el RPC valida.
- No se modifica ninguna regla de negocio ni SQL: solo se explica mejor el rechazo.
- Reglas intocables CRIT-2/P6/P7/P10 y lotes de 2+: sin cambios.

## 4. Verificación

- tsc, ESLint acotado, Vitest focal y completa; CI en 8 capas; despliegue en Cloudflare tras el merge (skill `cerrar-tanda` actualizada).

## 5. Auditoría adversarial

Ciclo 1: 1 BLOCKER (rutas no cubiertas y mapa estático muerto), 3 HIGH (capacidad en domingo, texto date-blind, fallback del catch) y 3 MEDIUM. Todos reconciliados en §2 antes de escribir código: la fecha viaja en el contexto del error y se decide por jornada real, no por un mapa fijo.

Ciclo 3 alcanzó el límite de la skill con un HIGH: `capacidad_diaria_insuficiente` es ambiguo entre horas ajenas y duración propia. No es una decisión de producto: se resuelve con redacción neutra y veraz para ambos casos. Se implementa con esa salvedad documentada.
