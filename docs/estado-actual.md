# Estado actual

**Corte:** 2026-12-02 · C8.7 «un lote, una tarjeta» (base `main` = `fdc62411`).

## Resumen

ORCA MFG ERP v2 está **en producción** para CC Manufacturing Group. Cubre el ciclo completo de manufactura: captura comercial (RFQ, pipeline y propuestas), órdenes de producción, planeación y capacidad, piso de taller, entregas, cobranza, tesorería, compras, gastos, facturación, dashboard por rol, configuración maestra y comentarios/notificaciones.

El código y las migraciones viven en este repositorio. El agente con control fusiona los PR con **todas** las capas de CI/CD de GitHub y los gates locales en verde, aplica las migraciones en Supabase remoto con el método documentado y despliega en Cloudflare Workers; el PO puede ejecutar cualquiera de esos pasos. Detalle en `docs/CUELLOS-DE-BOTELLA.md` §5.

## Módulos operativos

| Módulo | Rutas principales | Estado |
| --- | --- | --- |
| Autenticación y permisos | `/iniciar-sesion`, `/operador` | Operativo |
| Pipeline, RFQ y propuestas | `/pipeline`, `/rfq`, `/propuestas` | Operativo |
| Clientes | `/clientes` | Operativo |
| Inventario y compras | `/inventario`, `/compras` | Operativo |
| Órdenes de producción | `/ordenes`, `/ordenes/[id]` | Operativo |
| Planeación y capacidad | `/planeacion` | Operativo |
| Producción y piso | `/produccion`, `/produccion-piso`, `/produccion-piso/hoja/[ordenId]` | Operativo |
| Entregas | `/entregas`, `/entregas/[id]` | Operativo |
| Cobranza y tesorería | `/cobranza`, `/cobros`, `/tesoreria` | Operativo |
| Compras, gastos y egresos | `/compras`, `/gastos`, `/egresos` | Operativo |
| Facturación | `/facturacion` | Operativo (sin timbrado CFDI) |
| Dashboard por rol | `/dashboard`, `/tablero` (redirección) | Operativo |
| Configuración maestra | `/configuracion` | Operativo |
| Cierre administrativo | `/cierre-administrativo` | Operativo |
| Documentación en producto | `/[lang]/docs/...` | Operativo |

## Últimos cambios relevantes

- **La sesión se identifica con el JWT verificado en el Worker (2026-12-02, A2):** `obtenerUsuarioServidor` llamaba a `auth.getUser()` en cada petición, una de las dos llamadas fijas a Auth que midió la auditoría del 2026-11-30. Ahora valida la firma ES256 con `getClaims()` y el JWKS memorizado, y cae a `getUser()` si no puede verificarla (stack local HS256, clave rotada o Auth con error). `usuarios.activo` y el rol se siguen leyendo de la base en cada petición, así que desactivar o cambiar el rol es inmediato; borrar la cuenta en Auth elimina el perfil en cascada. Riesgo aceptado por el PO: un token ya emitido que se revoca antes de vencer (cierre de sesión, cambio de contraseña o bloqueo en Auth) puede seguir pasando hasta su vencimiento (≤ 1 h). Sin migración.
- **La pausa de jornada ya no se ejecuta en el render del servidor (2026-12-02, tanda E):** `tablero-produccion` y `espacio-operador` llamaban a `pausar_sesiones_jornada_excedida` en cada lectura (P0 por frecuencia: 7 004 llamadas y 10,5 ms de media en la auditoría del 2026-11-28). El barrido programado queda en el Worker `erp-cron-pausa-jornada` cada 5 min, con `CRON_SECRET` presente en ambos Workers; el panel del operador conserva su vigilante, que consulta al montar y cada 60 s. Límite aceptado: en las vistas de administrador/supervisor una sesión vencida puede verse «en proceso» hasta el siguiente tick (≤ 5 min), y si se cierra dentro de esa ventana los minutos residuales cuentan como exceso y piden justificación. Sin migración.
- **Un lote, una tarjeta en «En proceso» (2026-12-02, C8.7):** el tablero de Producción y el panel del operador pintaban a la vez la tarjeta del lote y la de la orden/proceso representante, aunque en datos había una sola sesión. Ahora «En proceso» muestra **una tarjeta por orden** con la línea `En proceso por lotes · <código> · <n> ítems` y el cronómetro de la sesión; la tarjeta del lote se conserva en Bandeja y Pausada. La ficha del lote se reutiliza en solo lectura dentro de «Orden en piso» y «Mis procesos» oculta el proceso representante solo si el operador reclamó el lote o tiene sesiones en él. Sin migración; PR #398.
- **El lote cerrado ya no queda en «Pausada» (2026-12-01):** al cerrar la sesión de un lote, la corrida se marca `COMPLETADA` cuando cada ítem cubrió la meta de la operación que el lote trabaja, aunque la partida tenga procesos posteriores. Antes se evaluaba la partida completa, así que un lote de una sola operación nunca completaba y quedaba `PAUSADA` para siempre, con sus ítems repetidos como «En lote» en «Lista». Una partida sin metas y una corrida de un solo ítem conservan el criterio histórico; una pausa nunca completa; una meta ambigua no aborta el cierre. Un backfill acotado repara las corridas detenidas con cierre real. Migración `20261201190000`; pgTAP `lote_completo_por_operacion.test.sql`.
- **Lote pausado por jornada (2026-12-01):** cuando el barrido de jornada alcanza la sesión de un lote, la corrida pasa a `PAUSADA` y su tarjeta se mueve de «Pausada» a «Actualizar avance» (la tarjeta del lote sustituye a la de sus ítems). Abrirla lleva directo al formulario de cierre del lote; al finalizar se pide el motivo de las horas excedidas (`OLVIDE_CERRAR` u `OTRO` con detalle) y el cierre usa el corte de la jornada como hora de fin, sin pedir hora real. La sesión se reactiva dentro de la misma transacción de `cerrar_sesion_lote` y luego se cierra, para no contar dos veces las horas del día. El barrido respeta una `fecha_fin_declarada` ya capturada. Migración `20261201090000`; pgTAP `lote_pausado_jornada_cierre.test.sql`.
- **Aviso de ocupación y hora real de fin en el cierre de lote (2026-12-01):** el banner de «equipo ocupado» solo aparece en lotes `PLANIFICADA` (antes de iniciar); en un lote en proceso o pausado la máquina es del propio lote o queda libre, y el aviso estorbaba en el modal de detalle. Se corrige en `/operador` y en `/operador/mi-panel`. La «Hora real de fin (opcional)» del cierre de lote ya no bloquea con un «está adelantada» opaco: el campo nace vacío («déjala vacía si terminaste ahora»), se valida contra el inicio de la sesión y la tolerancia de 2 min en hora del taller, admite la madrugada del turno nocturno y el aviso muestra la hora actual de Tijuana. El tope de «Repartir el tiempo» descuenta la comida igual que el servidor. Sin migración.
- **Cierre de lote en un solo formulario (2026-11-30):** los lotes de dos o más ítems que comparten equipo, material, fecha y turno se cierran en una sola pantalla con trazabilidad por ítem: piezas de la sesión activa, minutos (reparto asistido), primera pieza y consumo. Las pausas son del lote y se muestran como historial; la ficha del ítem ya no permite el cierre individual y enlaza a la ficha del lote. RPC nueva `cerrar_sesion_lote`; `cerrar_sesion_integrada` queda como camino legacy. La creación valida `lote_recursos_distintos` y el cierre `item_en_otro_recurso`; el consumo solo se exige a los ítems que declaran piezas. Migración `20261130120000`.
- **C29 — Reanudar solo con piezas disponibles (2026-11-19):** un proceso posterior (p. ej. Doblado) ya no puede arrancar ni reanudarse mientras el proceso anterior no le haya liberado piezas nuevas. La validación de disponibilidad se aplica también al reanudar una pausa (antes se omitía en `iniciar_sesion_trabajo_operador` cuando existía una sesión pausada). La ficha y el panel de piso ocultan «Continuar sesión pausada» y explican que hay que esperar al proceso anterior; «Cerrar pausa sin producir» sigue disponible para no dejar la operación atrapada. Requiere migración `20261119160000_c29_reanudar_sin_piezas.sql`.
- **C28 — Pausa completa sin reanudar (2026-11-19):** cuando una pausa queda con la operación ya completa pero pendiente el consumo de material (Opción 2), la ficha deja de ofrecer «Continuar sesión pausada» y «Cerrar pausa sin producir». `puedeReanudar` exige que la operación no esté completa; el aviso explica que solo falta asentar el consumo y conserva el formulario de avance, que mantiene las piezas y horas ya declaradas para no restar producción. El panel de piso aplica la misma regla.
- **C27 — Pausa automática por jornada acumulada del día (2026-11-19):** el barrido deja de medir solo la sesión en curso y usa la jornada acumulada del día (8 h netas, comida descontada): descuenta lo ya cerrado y corta la sesión activa cuando el total del día alcanza la jornada. Si el día ya estaba agotado, el trabajo es tiempo extra y lo gobierna la autorización del cierre, no la pausa al iniciar. El cliente ya no compara reloj bruto contra 8 h: consulta al servidor cada 60 s y muestra el error si la consulta falla. Planeación también disparaba el barrido; desde 2026-12-02 el barrido programado vive en el Worker de cron (ver `CUELLOS` §102). El cierre exige la hora real de conclusión prellenada con el reloj del taller y el panel de horas extra explica el cálculo y ofrece corregir la hora real, justificar o pedir aprobación. Migración `20261119150000`. PR #217.
- **Capacidad visible en días cerrados (2026-11-19):** las horas reales que la RPC conserva en un día sin jornada ya se ven en la matriz semanal de Planeación y en la vista «Carga» del operador: la columna del domingo aparece cuando solo tiene tiempo real registrado y la celda dice «N h reales» en lugar de un `0/0`. En Propuestas, un grupo cuyas únicas filas del horizonte sean de día cerrado con horas reales vuelve a declararse «sin capacidad configurada» en vez de «con capacidad 0». El diagnóstico de reprogramación mantiene el aviso correcto de «sin capacidad» para ese día, y las acciones de la tarjeta del operador recuperan el ancho completo.
- **Fix capacidad en día sin jornada (2026-11-19):** `obtener_carga_capacidad_diaria` conserva las horas reales de un recurso liberado aunque la fecha no tenga jornada (domingo o día cerrado); antes la fila desaparecía al quedar capacidad 0 y saldo ocupado 0, como si el trabajo real se hubiera borrado. Migración `20261119130000`.
- **C18 - Horario laboral (2026-11-16, jornada ajustada por C24):** lunes a viernes 8 h, sábado 4 h, domingo cerrado; matutino y vespertino son etiquetas. La misma regla se aplica en capacidad, planeación, producción y en la jornada del operador.
- **C19 — Cierre por entrega (2026-11-16):** la orden pasa a `CERRADA` al entregar el 100 %, se reabre al anular la nota y el cierre administrativo completa costo y margen.
- **PR #192 — Correcciones QA (2026-11-15):** fechas del negocio en Tijuana, permisos de calidad del operador, cierre excepcional del supervisor, adjuntos, estados, avisos de React y ajustes de accesibilidad.
- **PR #193 — Cobertura y jornada (2026-11-16):** E2E de anulación de nota parcial y liberación de máquina tras pausa; unitarias de fechas sin hora y mensajes de corrida; jornada del operador derivada de `horasJornadaDia`.
- **C20 (2026-11-17):** hora real de finalización en el cierre, pausa automática con bandera «Actualizar avance», corrección de piezas/hora real y control de jornada acumulada por día. PR #195.
- **C24 — Turnos visuales y jornada continua (2026-11-18):** la jornada es continua de 8 h de lunes a viernes, 4 h el sábado y domingo cerrado; matutino y vespertino son solo etiquetas visuales y ya no reparten la capacidad. La capacidad es `equipos × jornada` e ignora `capacidades_recurso_turno`, que queda como legado. Los errores de arranque siempre traen causa exacta (`jornada_cerrada`, `recurso_sin_capacidad`, `recurso_capacidad_excedida`, `recurso_ocupado`) y la app muestra el detalle. PR #203, migración `20261118150000`.
- **C25 — Disponibilidad y ocupación con causa exacta (2026-11-19):** la ocupación de un equipo es física e independiente de la fecha (un solo `en_preparacion`/`en_proceso` por recurso); la fecha solo reparte la capacidad diaria. Al arrancar, el error distingue `jornada_cerrada`, `recurso_sin_equipos`, `recurso_sin_capacidad`, `recurso_ocupado` y `recurso_capacidad_excedida`, y cuando el equipo está ocupado nombra la orden, la operación y el operador. El arranque nunca cancela ni mueve el trabajo de otro operador. Migración `20261119120000`.
- **C21 (2026-11-17):** jornada corrida de 8 h con comida descontada; declaración del tiempo real de cada bloque pausado; corrección cronológica desde el historial; pausas sobrantes marcadas como inválidas; tope de 3 pausas sin avance; dos opciones para el consumo de material y errores en modal con salidas accionables. PR #196.
- **PR #201 — Horas por operación en Planeación (2026-11-18):** la bolsa y el formulario programan cada operación con las horas de su ruteo (`propuesta_item_ruteo.total_horas`); el total de la partida solo se usa cuando hay una única operación. Producción quedó normalizada: O-1126_09 reprogramada y cinco filas históricas corregidas con evento de auditoría.
- **C23 — Producción sin callejones sin salida (2026-11-18):** las horas reales de la partida se derivan de las sesiones (`tiempo_real_minutos` = suma de horas netas no inválidas) en todos los caminos; la corrección de avance aplica delta y topa contra meta y disponible; se puede cerrar o pausar una sesión aunque otra haya completado la operación; el trigger B2 permite descartar sesiones vacías; las pausas huérfanas de órdenes terminadas se cierran con una RPC administrativa auditada; y el administrador ve un diagnóstico de consistencia con aviso de entrega pendiente. Asignación de horas de una operación `en_proceso` ya cubierta por la C24. Migraciones `20261118160000/160100`.
- **Panel del operador — carga de equipos (2026-11-19):** la terminal de piso (`/produccion-piso`) añade la vista «Carga» con la misma tabla Equipo × día de Planeación (`ResumenCargaSemanal`), con conmutador Día/Semana. El operador ve las horas pendientes/capacidad y las libres de cada equipo de la semana en curso sin salir de su panel; el domingo cerrado se explica en lugar de mostrar una tabla vacía. Sin migraciones.
- **Auditoría C25 + Carga (2026-11-19):** «hoy» del espacio del operador usa la fecha de negocio (`America/Tijuana`), así la semana de Carga ya no cambia a las 17:00; un fallo al leer capacidad muestra un aviso local en la pestaña «Carga» sin tumbar la terminal; la barra de pestañas es 2×2 táctil en móvil; `obtener_carga_capacidad_diaria` agrega las sesiones solo de las programaciones del rango con `LEFT JOIN LATERAL` (misma salida y contrato, migración `20261119140000`); el E2E de piso deja de depender del día real (domingo cerrado / lunes abierto) y los scripts de CI pierden el shebang para cargar en Vitest sobre Windows.

## Calidad

- **Unitarias e integración:** Vitest. Último corte completo local (2026-12-01): 396 archivos y 3303 pruebas unitarias en verde; 318 de integración en verde.
- **Base de datos:** 135 archivos pgTAP (2823 pruebas) en verde sobre base limpia tras `supabase db reset` (2026-12-01). La base local acumula residuos E2E: los pgTAP tocados se corren focales antes de cerrar.
- **E2E:** Playwright, 73 escenarios en verde con Supabase local. CI ejecuta `e2e-local` sobre un build de producción.
- **Base de datos:** pgTAP para RPCs, RLS, folios y máquinas de estado.
- **Gates por cambio:** `tsc --noEmit`, ESLint, pruebas proporcionales y E2E de los flujos tocados.

## Entornos

- **Local:** Next.js + Supabase local (Postgres, Auth, Storage, Realtime) con Docker. Los E2E usan loopback y datos temporales aislados.
- **CI:** GitHub Actions con los jobs `cambios`, `verificacion` y `e2e-local`; el PR debe quedar con todas las capas en verde antes de fusionar (el agente con control o el PO).
- **Producción:** Supabase remoto + despliegue en Cloudflare Workers. El agente con control aplica las migraciones remotas y despliega al cerrar la tanda; el PO puede hacerlo cuando prefiera.

## Pendientes y límites conocidos

- **CFDI/PAC:** el ERP no timbra facturas; falta definir proveedor y alcance fiscal.
- **Portal de cliente:** módulo preparado en el dominio, sin flujo de producción habilitado.
- **Ajuste manual del costo real (F10):** parcial por decisión del PO.
- **Migraciones recientes:** C18/C19/C20/C21 están en `main` y ya fueron aplicadas en remoto; no reaplicarlas ni usar `db push` sin reconciliar el ledger.
- **Análisis de UI:** `analisis-ui-configuracion.md` recoge observaciones del PO pendientes de priorizar.

## Documentos relacionados

- [Arquitectura](arquitectura.md) · [Tecnologías](tecnologias.md) · [APIs](apis.md)
- [Contexto](contexto.md) · [Alcance](alcance.md) · [Cuellos de botella](CUELLOS-DE-BOTELLA.md)
