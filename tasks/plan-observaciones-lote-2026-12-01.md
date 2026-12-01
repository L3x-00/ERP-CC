# Plan — Observaciones del cierre de lote (2026-12-01)

Nivel: **T2** — cambio localizado de UI + validación de una hora en varios
componentes, sin esquema, RLS, permisos, auth ni dinero.

## Encargo del PO

1. En el modal de detalle de un lote **en proceso**, no mostrar el banner de
   «equipo ocupado». Ese aviso solo tiene sentido antes de iniciar una corrida;
   en un lote ya en marcha la máquina está ocupada por el propio lote y el
   banner confunde. El aviso debe seguir apareciendo en las fichas de **otras**
   órdenes que compiten por la misma máquina (comportamiento actual correcto).
2. La «Hora real de fin (opcional)» del cierre de lote es confusa y bloquea:
   al capturar la hora del dispositivo (que puede no ser la del taller) el
   servidor la rechaza como adelantada y el operador no sabe qué hora sí vale.

## Exclusiones

- No se toca la RPC `validar_ocupacion_inicio_operacion` ni
  `cerrar_sesion_lote`.
- No se toca el aviso de ocupación de la ficha individual
  (`detalle-proceso-operador`), que es el que el PO considera correcto.
- No se cambia el cálculo de horas del servidor.

## Causa localizada

### Observación 1

- `espacio-operador.tsx:200-217` consulta `ocupacionLote` para **cualquier**
  lote, incluido uno en proceso, recorriendo las operaciones iniciales de sus
  propios ítems.
- El flujo está duplicado: `pagina-mi-panel-operador.tsx:214-239` (ruta
  `/operador/mi-panel`) tiene su propia copia de la consulta y su propio
  `<DialogoDetalleLote>` en `:885-903`.
- `dialogo-detalle-lote.tsx:330-347` pinta el banner sin mirar el estado del
  lote. En un lote en proceso reemplaza al botón «Iniciar corrida» (que de
  todos modos no aplica) y deja ruido.

### Observación 2

- `dialogo-cierre-lote.tsx:80,99` inicia `horaFin` vacío y lo limpia al abrir.
- `dialogo-cierre-lote.tsx:278-285` envía la hora capturada siempre que no esté
  vacía, sin comprobación previa.
- `dialogo-cierre-lote.tsx:541-551` muestra un `type="time"` con la etiqueta
  «Hora real de fin (opcional)» y sin indicar que la hora se interpreta en
  America/Tijuana.
- El servicio convierte la hora como hora mural de Tijuana
  (`src/modulos/produccion/servicios/calculo-tiempos-servicio.ts:110-126`) y la
  RPC rechaza si supera `now() + 2 min`
  (`supabase/migrations/20261117000000_c20_hora_fin_real_y_avance_pausa.sql:448-450`).
  Si el dispositivo del operador está en otra zona (o adelantado), su hora cae
  en el futuro del taller y no hay forma de saber cuál sí es válida.
- El cierre individual ya resuelve esto: valida con `horaFinEsFutura` antes de
  llamar al servidor (`detalle-proceso-operador.tsx:1033-1056`). El cierre de
  lote no replicó ese patrón.
- Además, si el operador declara una hora de fin **anterior**, los minutos que
  reparte se calculan con «ahora» (`:106-108`), no con la hora declarada, así
  que la suma puede exceder la sesión y el servidor devuelve
  `minutos_exceden_sesion`
  (`supabase/migrations/20261130120000_cierre_lote_por_item.sql:525-528`).

## Hallazgos del ciclo adversarial (reconciliados)

1. **Superficie duplicada** (`pagina-mi-panel-operador.tsx`): se corrige en
   ambos componentes, no solo en `espacio-operador.tsx`.
2. **Deshabilitar la consulta no borra el dato cacheado**: por eso el prop se
   filtra por estado además de `enabled`, y el diálogo repite el gate.
3. **Precargar la hora y enviarla «solo si se editó»** es peor que dejarla
   vacía: el caso real es «terminé antes y cierro tarde», y el prellenado
   silencioso haría que no se enviara la hora. Se deja **vacía** con ayuda
   explícita («déjala vacía si terminaste ahora») y se valida lo capturado.
4. **Turno nocturno**: componer la hora con la fecha de inicio rechaza la
   madrugada. La utilidad prueba el día de inicio y el siguiente.
5. **Tope de minutos**: el servidor descuenta la comida; el cliente ahora usa
   `calcularHorasSesion` para el mismo tope (con la gracia de 1 minuto cuando
   la sesión aún no llega al minuto, igual que `greatest(netas*60,1)`).
6. **El E2E espera «Indica los minutos de IT01»** al confirmar sin minutos: la
   validación de hora solo corre con valor y no se antepone al bucle de ítems.
7. **`type="time"` controlado**: no se precarga por `setState`, así que no
   aplica la regla de escribir prellenados con ref; el campo nace vacío.

## Cambios

### 1. Banner de ocupación solo para lotes planificados

- `espacio-operador.tsx` y `pagina-mi-panel-operador.tsx`: la consulta
  `ocupacionLote` solo se habilita cuando el lote está `PLANIFICADA`; el prop
  `mensajeEquipoOcupado` se pasa únicamente en ese estado.
- `dialogo-detalle-lote.tsx`: el banner solo se renderiza si
  `lote.estado === 'PLANIFICADA'` (defensa en profundidad).

### 2. Hora real de fin del cierre de lote

- Nueva utilidad `resolverHoraFinSesion(hora, fechaInicioSesion, ahora)` en
  `utilidades/horas-extra.ts`: prueba el día de inicio y el siguiente, exige
  que el instante caiga entre el inicio y `ahora + 2 min`, y devuelve el valor
  `AAAA-MM-DDTHH:mm` y su instante.
- `dialogo-cierre-lote.tsx`:
  - Envía `horaFin` solo si hay valor y `resolverHoraFinSesion` lo acepta; si
    no, muestra un aviso con el inicio de la sesión y la hora actual del taller
    y no llama al servidor.
  - `minutosSesion` se calcula con `calcularHorasSesion` (sin comida) hasta la
    hora declarada o hasta ahora.
  - Ayuda del campo: vacío = terminó ahora; se interpreta en hora del taller
    (Tijuana).
  - `data-testid="hora-fin-cierre-lote"`.

## Criterios de aceptación

- Abrir el detalle de un lote `EN_PROCESO` o `PAUSADA` no muestra
  `equipo-ocupado-lote`, aunque haya una sesión activa en la máquina, en
  `/operador` y en `/operador/mi-panel`.
- Abrir el detalle de un lote `PLANIFICADA` con la máquina ocupada sigue
  mostrando el banner y ocultando «Iniciar corrida».
- El cierre de lote sin tocar la hora no envía `horaFin` y usa la hora del
  servidor.
- Si el operador escribe una hora adelantada respecto al taller, el cierre no
  llama al servidor y muestra un mensaje con la hora actual del taller.
- Si el operador declara una hora válida anterior, `horaFin` viaja con la fecha
  correcta (incluida la madrugada del turno nocturno) y el tope de minutos se
  calcula hasta esa hora.
- Los ítems y el resto del formulario no cambian; el E2E que espera «Indica los
  minutos de IT01» sigue igual.

## Verificación

- Unitarias focales: `dialogo-detalle-lote-ui.test.ts`,
  `dialogo-cierre-lote.test.ts`, `a20-hora-fin-avance.test.ts`.
- `pnpm typecheck`, lint de los archivos tocados y escaneo de mojibake.
- Suite de unitarias completa (396 archivos, 3297 pruebas).
- E2E focal del ciclo de lote: no cambia el flujo que el spec cubre (no pulsa
  «Repartir el tiempo» ni captura hora); se apoya en las unitarias de UI.

## Riesgos

- La hora del taller en el aviso se deriva del reloj del dispositivo convertido
  a `America/Tijuana`; si el reloj del equipo está mal configurado (no solo en
  otra zona), el aviso hereda ese sesgo. El servidor sigue siendo la autoridad.
- El canal `fecha_fin_declarada` → `cerrar_sesion_lote` no es atómico (dos
  transacciones). Es deuda preexistente; este cambio no la empeora.
