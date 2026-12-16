# Errores registrados — tablero de lotes y corridas

Lectura obligatoria antes de volver a tocar el Kanban del operador, el diálogo de lotes o la creación/agrupación de corridas. Cada entrada es un caso real encontrado al investigar el ajuste del 27 de noviembre de 2026. Formato: **síntoma → causa real → regla**.

## 1. El diálogo del lote parecía vacío cuando el lote ya estaba en proceso

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al abrir el lote LAS05 en «En proceso» solo se ve código, orden, proceso, cantidades, «Creado el…», «Día de la jornada», «Turno» y «Cerrar» | `dialogo-detalle-lote.tsx:33-129` tiene **una sola plantilla**: no hay rama por `lote.estado`. El botón «Iniciar corrida» solo se pinta si `PLANIFICADA` (`:111-120`), pero fecha y turno se pintan siempre (`:83-108`) | Un diálogo de lote debe tener dos modos explícitos: **planificado** (información + iniciar) y **en curso** (información + sesión + pausar/finalizar). Nunca dejar campos de inicio visibles sin acción útil |

## 2. El tablero de lotes no sabe nada de sesiones ni de descripciones

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El diálogo del lote no muestra descripción de ítem, hora de inicio ni tiempo acumulado, aunque la tarjeta del ítem sí los muestra | `LoteTablero` (`tipos/corridas.ts:66-80`) no tiene campos de sesión; `CorridaItem` (`:35-40`) trae solo `partidaId`, `codigoItem`, `cantidad`. `obtenerLotesTableroServicio` (`servicios/lotes-tablero-servicio.ts:36-130`) consulta corridas, ítems, procesos, clientes y partidas solo para `area_trabajo_codigo` (`:84-87`); nunca lee `sesiones_trabajo` | Toda pantalla que pretenda dar seguimiento a una corrida debe construir su proyección con descripción de partida y datos de `sesiones_trabajo` por `corrida_id`. Un resumen sin esos campos no sirve para seguimiento |

## 3. «Ver lote X e iniciar corrida» seguía apareciendo con el lote ya en marcha

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En la ficha del ítem 2 de la orden, con el lote LAS05 EN_PROCESO, el botón decía «Ver lote LAS05 e iniciar corrida» | `detalle-proceso-operador.tsx:3228-3237`: la condición es solo `proceso.loteId && onIniciarCorridaLote`. El callback se entrega en `espacio-operador.tsx:799-804` y `pagina-mi-panel-operador.tsx:640-645` siempre que exista `loteId`, sin consultar `lote.estado` | El enlace dice siempre **«Ver lote»**, en cualquier estado, y abre la ficha del lote; desde ahí se inicia solo si está PLANIFICADA. El PO revocó el criterio anterior de «Ver lote … e iniciar corrida» (PR #308). Nunca proponer «iniciar» en el texto del enlace ni en el modal de una corrida ya iniciada |

## 4. El mismo trabajo aparece dos veces: tarjeta de lote y tarjeta de ítem

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Con el lote LAS05 en «En proceso», la columna muestra la tarjeta del lote **y** la tarjeta de la orden con IT02; en Bandeja pasa igual con LAS04 e IT01 | `vista-kanban-operador.tsx:77-78` calcula `lotesDelEstado` con `columnaOperadorLote(lote.estado)` y `ordenesDelEstado` por `grupo.columna`, y pinta ambos en el mismo `<ul>` (`:115-140`). `derivarColumnaProceso` (`tipos/espacio-operador.ts:601-616`) **no recibe `loteId` ni el estado del lote** | En las columnas donde ya hay tarjeta de lote, los procesos incluidos en ese lote no deben pintarse también como tarjetas de orden. Ocultar solo esos procesos, no la orden completa: los procesos secundarios (p. ej. doblado) deben seguir visibles en «Aprobada» |

## 5. Una corrida tiene una sola sesión (dato de modelo, no suposición)

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Se esperaba un contador por ítem dentro del lote, pero solo el ítem representativo muestra tiempo | `iniciarProcesoDirectoAccion` (`acciones/espacio-operador.ts:231-261`) crea una sesión para la partida representante y pasa `corridaId`; la RPC (`20261123000000_operador_inicia_sin_liberacion.sql:280-283`) inserta **una** fila en `sesiones_trabajo` con `corrida_id` y `partida_id` | Antes de prometer «tiempo por ítem» en el modal del lote, confirmar el modelo de sesiones. Hoy el seguimiento del lote se hace sobre la sesión única de la corrida |

## 6. El cambio de estado en tiempo real ya tiene canal, pero no hay que duplicarlo

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al iniciar un lote, la tarjeta no cambiaba de columna hasta recargar en versiones anteriores | El piso usa `SincronizadorPisoRealtime` (`sincronizador-piso-realtime.tsx:27-37`): EventSource → `router.refresh()`. El relay (`app/api/produccion-piso/sincronizacion/route.ts:12-26`) ya escucha `corridas` y `sesiones_trabajo`. Producción usa `SincronizadorProduccionRealtime` → `invalidateQueries(['produccion'])` | El realtime solo **señala** refresco; nunca se usa el payload como dato de UI. Los campos nuevos del lote deben venir de la relectura al servidor (RLS + mappers), y el contador en vivo se calcula en el cliente con `ContadorSesionVivo` |

## 7. El inicio independiente parecía crear un lote (LAS06)

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al iniciar solo CORTE LASER de un ítem apareció «Lote LAS06, 100 piezas en 1 ítems» sin haber creado lote | La RPC `iniciar_sesion_trabajo_operador` (`20261123000000_operador_inicia_sin_liberacion.sql:202-269`) crea una corrida legacy de **un solo ítem** cuando `p_corrida_id` es NULL; es trazabilidad, no un lote. Lo nuevo fue que `obtenerLotesTableroServicio` proyectaba toda corrida activa y `mapaLotesPorOperacion` marcaba el proceso como «en lote», ocultando «Iniciar proceso» | Excluir de la proyección de lotes y del mapa las corridas con **menos de 2 ítems**. Las terminadas también se ocultan en la etiqueta (caso 11, reversión de esta decisión); la corrida sigue en BD. El consecutivo global (#325) solo cambió el número visible |

## 8. Los procesos secundarios se redujeron a «IT01 · DOB»

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En Bandeja, el doblado aparecía como una línea mínima sin cliente, ruta ni «Ver detalle» | PR #331 fijó «Aprobada» como columna principal siempre que existiera trabajo allí, de modo que Bandeja quedaba como réplica compacta (`tarjeta-orden-operador.tsx:312-354` muestra solo `grupo.items[0]`) | Conservar la columna principal original (`derivarColumnaOrden`). Solo si el lote ocultó esa columna se promueve la primera columna **visible** (con preferencia de Aprobada y orden del tablero), para que siempre exista una tarjeta completa |

## 9. El trabajo independiente se etiquetaba como «Trabajado en lote»

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| IT01 de O-1126_16 se operó de forma independiente (CORTE LASER y DOBLADO) y la tarjeta de «Lista» decía «Trabajado en lote LAS03» | `iniciar_sesion_trabajo_operador` crea una corrida de **un ítem** cuando no hay `corridaId`; al completarse entra por el filtro `COMPLETADA` de `obtenerReferenciasCorridaPorPartida`, cuyo guard de `<2 ítems` solo aplicaba a corridas activas | Se renombró «lote»→«corrida» para distinguirla, pero el **PO revirtió la decisión** en el caso 11: la etiqueta solo se muestra para lotes reales de 2+ ítems. No existe otro flag de origen: `corrida_origen_id` es NULL tanto en corridas legacy como en lotes directos |

## 10. Una operación concluida seguía ofreciendo «Iniciar proceso»

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En O-1126_15 IT01, CORTE LASER terminó (100/100 y badge «Proceso completado») pero el modal seguía mostrando «Iniciar proceso», abría el checklist y retrasaba el error del servidor; en Bandeja la ruta «1. CORTE LASER → 2. DOB» no marcaba cuál paso estaba vigente | `motivoNoInicia` solo consideraba `procesoCompleto` dentro de `pausado && procesoCompleto`; sin pausa, `puedeIniciar` quedaba en true. La ruta de la tarjeta pintaba todos los pasos como texto plano aunque `procesoRepresentativoItem` ya elegía el primer proceso con `columna !== 'lista'` | Una operación completa nunca se reinicia: `puedeIniciar = false`. El modal ofrece «Iniciar proceso de <siguiente>» (o avisa que fue la última) y el destino entra por el flujo existente de inicio → checklist → ocupación → confirmación. La ruta resalta **por ítem** el paso vigente, usando `metaProcesoId` y solo `secuencia` como respaldo si no hay meta, para no resaltar dos pasos. Esto no toca el flujo de lotes: el botón nuevo está gates por `!loteId` |

## 11. La corrida del trabajo independiente seguía etiquetando la tarjeta

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| O-1126_15 y O-1126_16 se trabajaron proceso por proceso, sin lotes, pero en «Lista» aparecía «Trabajado en corrida LAS01/LAS03» | `obtenerReferenciasCorridaPorPartida` incluía `COMPLETADA` y aplicaba el guard de `<2 ítems` solo a corridas activas; la corrida técnica creada por el inicio independiente se volvía a mapear al terminar. El renombrado del caso 9 solo cambió la palabra, no la presencia de la etiqueta | **Reversión explícita del PO:** solo las corridas con 2+ `corrida_items` etiquetan. El filtro `<2` aplica también a terminadas. La corrida, sus sesiones, consumos y logs siguen en BD y el panel admin las consulta sin filtro. No se tocan sugerencias de lote, estados ni `puedeIniciar` |

## 12. Planeación contaba filas de programación en vez de ítems

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En Planeación, O-1126_15 mostraba «6 ítems» y O-1126_16 «3 ítems», aunque cada orden tiene 2 ítems con 2 procesos | La badge usa `items.length` (`tarjeta-orden-planeacion.tsx:135`) e `items` son filas de `programacion_areas`, no partidas. O-1126_15 tiene 4 filas por operación y **2 filas heredadas** con `meta_proceso_id = NULL`, sin sesiones ni reclamos, creadas por el reclamo antiguo antes de C9.0; conviven porque los índices únicos son distintos para heredada y por operación. O-1126_16 sí tiene 4 filas correctas, pero IT01/CORTE LASER está fechada el 27/11 y el calendario filtra por día, por eso el 28 muestra 3 | El contador debe reflejar **partidas/ítems distintos**, nunca filas de programación; la fila heredada no debe pintarse cuando la misma partida ya tiene programación por operación **en esa fecha** (el filtro es por día, no global). Las 2 filas huérfanas de O-1126_15 se dieron de baja lógicas a `cancelada` con evidencia en `logs`, previa autorización del PO; son reversibles. No se toca el flujo de corridas ni el de operaciones por ítem. Origen: **PR #72 (C9.0)**, no las corridas posteriores |

## 13. Reasignar responsable no hacía aparecer la orden al operador

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En O-1126_17 se reasignó IT01 a alex, pero la orden no aparecía en su panel ni en Bandeja | La reasignación solo cambiaba `operador_asignado_id` y cerraba reclamos; no creaba reserva. El panel y el Kanban se alimentan de reclamos/programaciones, no del responsable. Además la RPC cerraba **todos** los reclamos activos de la partida, rompiendo CRIT-2 | La reasignación crea una reserva para el operador elegido en la primera operación pendiente, cerrando solo el reclamo del responsable anterior en esa operación (y el heredado sin meta). La reserva se vincula a la programación existente y lleva la correlación de la reasignación. Un historial de correlaciones hace idempotente cualquier replay, incluso tras A→B→C. Una orden en borrador con esa reserva pasa a Bandeja; sin ella conserva Aprobada. `reasignada_en` no se borra: es auditoría. Bitácora y evento se escriben en la misma transacción |

## 14. El modal de programación permitía saltarse el ruteo

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En O-1126_17 se podía elegir DOB antes de CORTE LASER, cambiar horas ya capturadas y volver a elegir la partida | El selector de operaciones listaba todas las metas sin filtrar por piezas previas; la regla de disponibilidad solo se aplicaba al guardar y fallaba abierta; el formulario conservaba campos libres del alta por partida anterior a C9.0 | El selector deshabilita operaciones posteriores sin piezas del previo, con el nombre real de la operación anterior; una operación pedida por el operador (C22) se respeta. La disponibilidad se consulta con `service_role` y se pasa al formulario; si falla, se bloquea. Horas son fijas cuando hay duración válida y solo se capturan si el ruteo no la tiene. El selector de partida aparece únicamente en el alta genérica sin preselección |

## 15. El alta libre de corridas permitía lotes inventados

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El panel de Producción ofrecía «Nueva corrida» con cualquier proceso del catálogo y cantidades editables, aunque la orden solo tuviera dos procesos capturados | Era un formulario administrativo genérico anterior a C9.0: tomaba procesos globales y calculaba pendientes del avance físico, sin usar las sugerencias de lote ni las metas | Se retira el alta libre; el historial de corridas se conserva. La creación de lotes vive en Planeación: el servidor detecta 2+ ítems con mismo material/calibre/proceso inicial, sin sesión, reclamo ni lote, con horas y recurso válidos. Una RPC con permiso de Planeación crea la corrida y programa cada ítem en la misma transacción; la idempotencia usa correlación. El flujo del operador y el trabajo independiente no cambian |

## 16. Asignada en Producción seguía mostrando «Programar» en Planeación

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| O-1126_17 ya tenía operador y reserva creados desde Producción, pero Planeación mostraba «Programar» y permitía elegir operador y día; el panel de Producción seguía diciendo «primero programe en Planeación» | La reasignación crea reclamo con fecha/turno/horas pero no `programacion_areas`, y Planeación decidía alta vs. reprogramación mirando solo esa tabla. Los reclamos no se pueden leer con el cliente RLS. El aviso de Producción solo miraba `preparaciones.length` | El clic en la tarjeta asignada prepara la programación reutilizando `preparar_reclamo_operador` con el reclamo de la reasignación, y abre el modal en reprogramación con la fila completa. La tarjeta dice «Asignada a X» antes de preparar y «Programada/En proceso» después. Producción muestra «Orden asignada al operador X» con pausa administrativa deshabilitada si no hay sesión; con sesión reutiliza el diálogo existente y fuerza `PAUSA_ADMIN`. CRIT-2 se desambigua por `(partida, meta, correlación)` |

## Regla de diseño acordada para este ajuste

- En **Aprobada** la orden sigue visible con sus ítems; el ítem agrupado muestra «En lote X» y un enlace **«Ver lote»** que abre el modal del lote.
- En **Bandeja** y **En proceso** solo se pinta la tarjeta del lote; la tarjeta es clickeable y abre un modal con el detalle completo.
- El modal del lote es análogo a la ficha de un ítem en curso: ítems agrupados con descripción/material/medidas/piezas, proceso, tiempos, orden y acciones según estado.
- El flujo detallado y su alcance están en `.ai-shared/coordination/FLUJO-LOTES-TABLERO-2026-11-27.md`.

## 17. Ocho FKs críticas sin índice en local y remoto

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Joins y cascadas de facturas, compras, pipeline, notas de entrega y retrabajos hacen Seq Scan; el cierre de una orden puede bloquearse contra el material | Las columnas FK no tenían índice líder en ningún entorno (142 FKs sin índice con metodología de índice no parcial); en `retrabajos_produccion` se indexaba la columna legacy `material_id` en vez de `catalogo_material_id`, que es la usada por costeo | DB-01 crea 8 índices concurrentes, uno por migración. Un `CREATE INDEX CONCURRENTLY` por archivo: con dos, el CLI de CI falla con SQLSTATE 25001 (run `46312541227`). Verificar `indisvalid=true`; si queda inválido, `DROP INDEX CONCURRENTLY` en archivo propio y, si se aplicó con `psql`, reparar el ledger |

## 18. Constraint NOT VALID sin validar tras comprobar 0 violaciones

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Restores o importaciones masivas pueden introducir inconsistencias sin detección; un reporte financiero confía en MXN con tipo de cambio 1 | Los constraints seguían NOT VALID aunque no había violaciones en local ni en remoto. El review adversarial detectó que una consulta «natural» no cubría horas_estimadas<=0, motivos vacíos/cortos ni URLs con espacio final | DB-02 valida los 13 con guarda DO previa y row_security=off. No hay rollback a NOT VALID en PG17: revertir exige DROP+ADD ... NOT VALID con ACCESS EXCLUSIVE. Re-validar tras Fase 2/3 |

## 19. Privilegios peligrosos heredados y ACLs divergentes

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| anon/authenticated podían TRUNCATE/REFERENCES/TRIGGER/MAINTAIN en 10 tablas y el remoto tenía además INSERT/UPDATE/DELETE y SELECT en 5 tablas más | Los grants por defecto de `postgres` y `supabase_admin` en `public` heredaban `Dxtm`/`arwdDxtm`; RLS no cubre TRUNCATE ni REFERENCES | DB-03 hace `REVOKE ALL` en 10 tablas y re-otorga SELECT solo a las 4 que lo necesitan; en `usuarios` re-otorga 8 columnas (nunca `pin_operador`). Revocar ALL de tabla elimina también privilegios por columna: verificar con `column_privileges`. Los defaults de `supabase_admin` requieren membership y se omiten si el rol no la tiene; queda registrado para el PO |

## 20. Ledger remoto desincronizado sin deriva de esquema

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| `supabase_migrations` remoto tenía 277 filas y local 283; las 6 últimas del 28/11 parecían pendientes | El PO había aplicado las migraciones por otro medio y el historial no se registró; objetos, funciones, índices y DML ya existían en remoto | No re-ejecutar migraciones: verificar huella y registrar con `migration repair --status applied` o INSERT controlado vía `db query --linked`. Nunca marcar como aplicadas las migraciones de PRs aún no desplegados |

## 21. Doble paso para iniciar un proceso desde Mi panel

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| «Iniciar proceso» abría la ficha «Gestionar proceso» y había que scrollear y pulsar de nuevo para llegar al checklist; el día de la jornada quedaba vacío aunque Planeación ya asignó fecha y operador | `onIniciar` solo abría el modal de detalle y el input inicializaba con `hoy`, ignorando la reserva/programación | El botón del panel prepara la jornada y abre el checklist directo; «Gestionar proceso» sigue abriendo la ficha. La fecha se elige del registro con `actualizadoEn` más reciente y nunca es pasada (el RPC sobrescribe la programación); el checklist muestra día/turno y no se cierra al fallar |

## 22. Error de jornada explicado como «más de 8 h»

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al iniciar O-1126_19 / IT01 (0.25 h) aparecía «El proceso requiere más de 8 h y no cabe en una jornada» | La fecha de negocio era domingo en Tijuana y `jornada_laboral_dia` devuelve 0 h; cualquier proceso dispara `proceso_excede_jornada`. El traductor era date-blind | `describirErrorJornada(codigo, fecha)` decide por jornada real: domingo cerrado, sábado 4 h, >8 h laborables, capacidad insuficiente (texto neutro porque el código es ambiguo). La fecha viaja en el contexto de `mensajeErrorSesion` en las tres acciones que la tienen |

## 23. Aviso de ocupación desactualizado en la ficha abierta

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El aviso de «máquina ocupada» tardaba en aparecer y, cuando el otro operador cerraba la sesión, seguía visible hasta recargar | El sincronizador del piso solo hacía `router.refresh()` y no invalidaba `ocupacionDetalle`; además `mensajeOcupadoLocal` se fijaba al cambiar fecha/turno y nunca se descartaba, ganando al dato fresco | Invalidar solo `['produccion','ocupacion-inicio']` con throttle de 350 ms y gracia revaluada al ejecutar; el aviso local se ignora si el prop del servidor cambió en el mismo contexto (hoy/matutino); error sin dato previo = «no se pudo comprobar», nunca «libre» |

## 24. La terminal pedía el PIN otra vez tras dejarla inactiva

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Tras dejar la tablet de piso sin usar un rato, la pantalla volvía al teclado del PIN aunque el operador seguía en su turno | El servidor ya no caducaba la sesión PIN por tiempo (C10), pero (a) la cookie se emitía sin `maxAge`/`expires`, así que era de sesión del navegador y se perdía al cerrar/despertar la tablet; (b) `obtenerContextoSesionOperadorActiva` convertía *cualquier* error de consulta en `null`, y las páginas/SSE lo interpretaban como sesión revocada; (c) la vista delegada de un administrador escribía la misma cookie con 15 min y la borraba al cerrar | La cookie PIN es persistente (400 días, tope de Chromium) y el servidor solo la revoca al rotar el PIN o desactivar la cuenta. Un error de consulta **no** es una sesión inválida: se propaga o se trata como transitorio, nunca como cierre. La vista delegada respalda la cookie PIN y la restaura al cerrar/vencer; «Salir» borra ambas. Cambiar de operador exige «Salir» |

## 25. `/planeacion` no cargaba en producción por exceso de subpeticiones

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En producción la pantalla de Planeación mostraba «This page couldn't load / A server error occurred» (ERROR con `digest`) mientras en local funcionaba; el log del servidor decía `No se pudieron cargar las sesiones de las operaciones`, luego `No se pudieron cargar los datos de elegibilidad de lotes` | La página lanzaba un RPC `obtener_piezas_disponibles_proceso` **por cada operación visible** (10 con los datos actuales) y en total el proxy contó 54 peticiones a Supabase en la misma invocación. El plan gratuito de Cloudflare Workers corta a **50 subpeticiones por invocación** y el error real de `fetch` era `Too many subrequests by single Worker invocation`, que Supabase devuelve como error genérico de la consulta que cae en el corte (por eso el mensaje culpaba a «sesiones» o «elegibilidad» según el orden). No era despliegue viejo, ni clave de servicio, ni datos | Las lecturas de una página RSC deben ser **de tamaño constante**, nunca una por fila: la disponibilidad del proceso previo se pide en lote con `obtener_piezas_disponibles_procesos(uuid[])` (una sola RPC, misma regla `privado.piezas_disponibles_proceso`, solo `service_role`). Medir el presupuesto antes de dar por buena una pantalla con un proxy local que cuente peticiones (ver `docs/CUELLOS-DE-BOTELLA.md` §92): tras el cambio el proxy contó 44 peticiones con 10 partidas. **Aplicar la migración antes de desplegar el Worker**: si la RPC no existe, la página carga pero marca todas las operaciones como «sin piezas del previo». Cualquier patrón nuevo «uno por elemento» la vuelve a romper |

## 26. Optimizar el middleware a ciegas: dos trampas y un bucle de login

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Se cambió el middleware para verificar el JWT en el Worker (`getClaims` + JWKS) esperando quitar un `GET /auth/v1/user` por petición, pero en local las cuentas del proxy no bajaban y no aparecía ningún error | El Supabase **local** firma con **HS256** (secreto compartido) y el **remoto** con **ES256** (clave asimétrica): `getClaims` solo verifica en local si el `alg` es asimétrico y hay `kid`, así que con HS256 cae a `getUser(token)` por diseño. La medición en local no puede demostrar el ahorro; hay que probar el camino asimétrico con un JWT firmado a mano contra el JWKS y verificar el comportamiento en la versión desplegada | Comprobar el `alg` real del access token antes de prometer un ahorro por verificación local y dejarlo escrito (CUELLOS §93). `getClaims` puede **lanzar** con un `alg` no soportado: va en `try/catch` y cae a `getUser()`. Un fallo del JWKS nunca debe expulsar al usuario |
| Al revisar el cambio se detectó que una cuenta con `usuarios.activo=false` (o sin fila) entraba en `ERR_TOO_MANY_REDIRECTS`: el login la mandaba a `/dashboard`, el layout no veía usuario y la devolvía al login | El middleware redirigía desde `/iniciar-sesion` con solo comprobar la sesión de Auth; la autorización (`usuarios.activo`) vive en el RSC, así que un JWT válido de una cuenta deshabilitada rebotaba en bucle | El paso `/iniciar-sesion` → `/dashboard` solo se hace si la cuenta está habilitada (`usuarios.activo`); si la comprobación falla se deja ver el formulario. Una sesión revocada en Auth sí se purga con `getUser()`, pero una cuenta desactivada no cambia el JWT |
| La deduplicación con `cache()` no reducía nada: la función recibía por defecto `crearClienteSupabaseAdmin()`, que devuelve un objeto nuevo en cada llamada | `cache()` de React memoriza por **identidad de argumentos**; un cliente nuevo como argumento (o como valor por defecto materializado) hace que cada llamada sea distinta. Además `cache()` no memoriza fuera de un render, así que una prueba unitaria normal no lo demuestra | La lectura compartida debe ser de **cero argumentos** y crear el cliente dentro; la variante con cliente inyectado queda sin caché (pruebas y lectura tras escritura). La deduplicación se verifica en la versión desplegada, no en unitarias |

## 27. El cierre de lote exigía minutos aunque el ítem no produjo piezas

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Un lote con un ítem en cero piezas no dejaba cerrar: `consumo_material_requerido` o `minutos_item_requeridos` | La primera versión de `cerrar_sesion_lote` exigía consumo con solo mirar `partida_requiere_consumo_material`, sin considerar que el ítem declaraba cero piezas; además la tabla `sesion_item_tiempos.minutos` es `NOT NULL` y el formulario enviaba minutos opcionales | El consumo solo se exige cuando el ítem declara `piezas > 0`; los minutos por ítem son obligatorios en un lote de 2+ ítems (D3) y el formulario debe pedirlos siempre. `privado.registrar_consumo_item_lote` recibe `p_piezas` para aplicar esa regla |

## 28. El encabezado pedía la configuración completa solo para leer el tipo de cambio

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El layout privado hacía un `select('*')` sobre `configuracion_sistema` en cada render para decidir si mostraba el recordatorio del TC diario: ≈1.5 KB y cinco JSONB validados para usar dos columnas | `obtenerEstadoTipoCambioDiario()` compartía `obtenerConfiguracionGeneral()`, cuyo contrato es la configuración entera | La lectura del encabezado proyecta solo `tipo_cambio_usd` y `tipo_cambio_actualizado_en`, se cachea por petición con una función de cero argumentos y normaliza con la misma función que la configuración completa (`tipoCambioDiarioDesdeFila`) para no divergir. Prueba: el cliente falso de `tests/unitarias/configuracion-tipo-cambio-cliente.test.ts` falla si se vuelve a pedir `*` (CUELLOS §95) |

## 29. La entrega total fallaba por «crédito sin días» y el cierre pedía datos de más

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al entregar todo en O-1226_03/O-1226_01 el servidor rechazaba con `cliente_credito_sin_dias`, pero el panel no avisaba nada; el cliente (CLI-0042) estaba como crédito sin días | `archivar_orden_al_entregar()` exige días válidos para activar la cuenta por cobrar al completar la orden. El panel leía al cliente por el embed de `ordenes_produccion`, y la RLS `clientes_seleccionar` lo oculta para `contador`, que sí puede generar entregas: los campos de crédito llegaban `null` y el aviso nunca se activaba | El aviso lee la ficha del cliente con el cliente administrativo acotado a `orden.cliente_id`, **después** del gate de permisos y solo con los campos de pago; la condición del trigger se replica en la UI y se bloquea únicamente la captura que completa la orden, no las parciales. Un embed bajo RLS no es una fuente fiable para decidir un bloqueo |
| El cierre normal pedía fecha real, motivo y aprobación aunque el operador cerrara a tiempo; una operación de 0.25 h pedía supervisor a los 31 min, y el motivo solo aparecía por encima de estimado + 1 h | La fecha de fin se capturaba aunque la hora ya resolvía el día; la aprobación aplicaba solo el doble del estimado; el motivo dependía del mismo margen de 1 h que controla el campo de hora, no de las horas declaradas | Se captura solo la hora: el día se infiere del inicio o del siguiente (fecha explícita solo si la sesión inició antes de ayer). El motivo se pide en cuanto el tiempo declarado supera el estimado, con modal aparte. La aprobación exige más del doble **y** más de una hora de exceso cuando el estimado es menor a 1 h; la regla vive en `privado.requiere_aprobacion_exceso_estimado` y en `requiereAprobacionExcesoEstimado`. Una solicitud vieja que ya no alcanza el piso se rechaza en lugar de aprobarse |
| En el E2E el modal de motivo se veía y se confirmaba, pero la sesión cerrada quedaba con `motivo_exceso = null` | `espacio-operador.tsx` reconstruía el payload del cierre con una lista blanca de campos y descartaba `usarHoraServidor`, `motivoExceso` y `detalleExceso`; el llamador y el servidor sí los manejaban | Un adaptador que envuelve una acción reenvía el payload completo (`datosCierreParaAccion`), no una lista de campos. Prueba: `tests/unitarias/datos-cierre-operador.test.ts` |

## 29. Proyectar columnas con `select('*')`: el ahorro se pierde si el mapper lee fuera de la proyección

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| DB-06 buscaba bajar el payload de las lecturas del tablero, pero `tsc` falló en cascada: primero en los mappers, luego en los tests y al final en un servicio que leía columnas que la proyección no traía | La fila se consume en dos niveles: el mapper `filaA*` y el servicio que la usa directamente (`es_externo`, `proveedor_externo`). Proyectar solo lo que lee el mapper deja columnas fuera y el error aparece en compilación, no en producción | Antes de recortar un `select('*')`, listar todos los accesos `fila.<columna>` del servicio. Declarar la proyección junto al mapper (`COLUMNAS_*`) y tipar la fila como `Pick<Tables<'tabla'>, ...>`; ajustar los fixtures de los tests de mappers a esa forma. Un test estático que prohíbe `.select('*')` en los servicios calientes evita la recaída (CUELLOS §99) |


## 30. El tema claro/oscuro nunca se aplicaba: `__name is not defined` en el HTML

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En producción el `<html>` no recibía `light` ni `dark`, el tema se quedaba en el valor del servidor y la elección no sobrevivía a una recarga. En consola: `ReferenceError: __name is not defined`. El resto de la página funcionaba | `next-themes` serializa su script de arranque con `Function.prototype.toString()` (campo `dangerouslySetInnerHTML`). El minificador de Turbopack usa `keepNames` e inyecta `__name(fn, "fn")` —un ayudante que existe en el bundle pero **no** dentro del string— y esa llamada quedaba **fuera** del `try`, matando el script antes de aplicar la clase | Un script inline que se construye por stringificación no puede depender de ayudantes del empaquetador. El script de tema se inyecta como **texto literal** (ES5, sin flechas ni `let/const`) desde `src/compartido/componentes/tema/tema.ts` y el proveedor de React solo sincroniza estado y `localStorage`. Prueba doble: unitaria que prohíbe `next-themes` en `src` y verificador de build que falla si cualquier HTML generado contiene `__name(` | |

## 31. Un lote no se puede repartir entre dos equipos

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El cierre fallaba con `item_en_otro_recurso` o la creación dejaba ítems del mismo lote en recursos distintos | `crear_lote_y_programar_planeacion` no validaba que todos los ítems compartieran recurso, fecha y turno, y el cierre comparaba cada programación contra el recurso de la sesión | Un lote de Planeación es un solo recurso, fecha y turno con el mismo material (D1). Validarlo al crear (`lote_recursos_distintos`) y al cerrar (`item_en_otro_recurso`); los lotes históricos multi-equipo conservan el cierre individual |

## 32. El detalle de un lote en proceso avisaba «equipo ocupado» y el cierre rechazaba la hora del operador

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al abrir el detalle de un lote en proceso aparecía «equipo ocupado por la orden …» aunque la máquina la ocupara el propio lote, y tapaba el pie del modal | Ni la consulta `ocupacionLote` ni el banner de `DialogoDetalleLote` miraban el estado del lote; el flujo está duplicado en `espacio-operador.tsx` y `pagina-mi-panel-operador.tsx` | El aviso de ocupación solo aplica **antes de iniciar**: la consulta se habilita y el prop se pasa únicamente con `lote.estado === 'PLANIFICADA'`, y el diálogo repite el gate. Un cambio de esta superficie se aplica en las dos copias |
| El cierre de lote decía «La hora de conclusión está adelantada» al capturar la hora del dispositivo, sin decir qué hora valía | El cierre de lote no replicó el patrón del cierre individual: enviaba siempre la hora capturada, la componía con la fecha de **inicio** y no validaba en cliente. Una hora de otra zona caía en el futuro del taller; y al cruzar medianoche la composición con la fecha de inicio era inválida | `resolverHoraFinSesion` compone la hora con el día de inicio y el siguiente, exige que caiga entre el inicio y `ahora + 2 min` y devuelve `null` si no aplica. El diálogo solo envía `horaFin` con valor válido y muestra la hora actual del taller. El campo nace vacío («déjala vacía si terminaste ahora») y el tope de minutos se calcula con `calcularHorasSesion` para descontar la comida como el servidor. CUELLOS §103 |

## 33. Un lote pausado por jornada se quedaba en «Pausada» y no se podía cerrar

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al cumplirse la jornada de un lote en proceso, la tarjeta seguía en la columna «Pausada» y no aparecía en «Actualizar avance»; el detalle del lote no ofrecía finalizarlo | `pausar_sesiones_jornada_excedida` marcaba la sesión y `pendiente_actualizacion_avance`, pero no cambiaba `corridas.estado`; la columna del operador se derivaba solo de la corrida | La pausa por jornada es del lote completo: si no queda otra sesión activa en la corrida, el barrido deja `corridas.estado = 'PAUSADA'`. `columnaOperadorLote` prioriza el pendiente y devuelve `actualizar_avance` (salvo corrida `COMPLETADA`/`CANCELADA`), y la tarjeta del lote sustituye a la de sus ítems en esa columna |
| El cierre con el formulario del lote fallaba con `sesion_no_activa` | `cerrar_sesion_lote` exigía `estado_sesion = 'activa'`, y la pausa automática deja la sesión `pausada` | El cierre acepta la sesión `pausada` con `pendiente_actualizacion_avance=true` y la reactiva **dentro de la misma transacción**: copia el corte a `fecha_fin_declarada`, pone `fecha_fin = NULL` (la constraint `sesiones_trabajo_estado_cierre_coherente` no permite fin en una sesión activa), limpia el pendiente y llama a `cerrar_sesion_trabajo_operador`. Si algo falla, revierte todo y la sesión sigue pausada |
| Riesgo de contar dos veces las horas del día al reactivar y volver a cerrar | `horas_netas_operador_dia` suma las sesiones `pausada`; una reactivación en dos RPC distintas dejaría una ventana con la sesión activa y el corte ya contado | La reactivación y el cierre ocurren en la misma transacción, antes de calcular las horas del día. No se separa en `reabrir` + `cerrar` |
| El cron podía re-pausar una sesión que el operador ya estaba cerrando con hora declarada | El barrido solo miraba `estado_sesion='activa'` y borraba `fecha_fin_declarada` al pausar | El barrido excluye `fecha_fin_declarada IS NOT NULL` y el `UPDATE` revalida esa condición con el lock tomado: una hora ya declarada es autoridad del cierre. El formulario pausado usa el corte de la jornada y pide el motivo C31 (`OLVIDE_CERRAR` u `OTRO` con detalle). CUELLOS §105 |

## 34. El lote pausado por jornada se duplicaba en «Pausada» y el admin no podía cerrarlo

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En el tablero del administrador el lote pausado por jornada seguía en «En proceso» y en «Pausada» aparecía la tarjeta de la orden, con el lote duplicado y un cronómetro vivo | `columnaAdminLote` solo miraba el estado de la corrida, y el tablero pintaba la tarjeta del lote y la de la orden por separado | La pausa por jornada es del lote en conjunto: con `pendiente_actualizacion_avance` el lote va a «Pausada» (salvo `COMPLETADA`/`CANCELADA`), la tarjeta muestra el estado efectivo «Lote pausado» y se oculta la tarjeta de la orden solo cuando su lote pendiente ya está visible en esa columna. La pausa **manual** conserva el comportamiento anterior |
| La tarjeta del lote pausado no ofrecía cierre al administrador y el detalle mostraba acciones de operación | El detalle solo recibía `puedeOperar`, que expone pausas y captura de piezas, y el action de supervisor no tenía formulario propio | Se separa `puedeCerrarPendiente`: el admin (`rol === 'admin'` **y** `gestionar_produccion`) ve «Cerrar lote pausado» sin operar la sesión, con el mismo formulario del operador en modo supervisor. El action exige el mismo criterio y audita con `p_actor_id` explícito, dejando al operador como dueño de la sesión |
| El cierre del lote obligaba a «Repartir el tiempo» y capturar «Minutos de esta sesión» por ítem | El formulario original repartía minutos relativos y no reflejaba el fin real de cada ítem | Se sustituye por la **hora real de término por ítem**, prellenada con el inicio más el estimado acumulado y acotada a `min(ahora-2min, corte)`. Los minutos se derivan por diferencia de minutos netos acumulados (descontando comida), con el motivo único de consumo del lote y el motivo `OLVIDE_CERRAR` cuando el neto supera el estimado o la jornada ya pausó la sesión. Declarar un fin anterior al corte ya no bloquea: se avisa en vivo y el cierre sigue. CUELLOS §106 |

## 35. El cierre del lote pausado por jornada dejaba al operador sin salida

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al declarar la hora real de fin, el cierre respondía `horas_extra_sin_autorizacion`; desde la pausa por jornada el operador no podía justificar ni solicitar horas extra y quedaba bloqueado | `justificar_horas_extra_operador` y `solicitar_horas_extra_operador` exigían `estado_sesion='activa'`, y `justificar` medía el exceso solo contra la sesión, no contra el día que evalúa el cierre | Nueva RPC `registrar_justificacion_cierre_sesion`: acepta `activa` o `pausada` con `pendiente_actualizacion_avance`, usa `coalesce(fecha_fin_declarada, now())` y suma el exceso del **día** (esta sesión + demás `pausada`/`finalizada`) como `cerrar_sesion_trabajo_operador`. Operador dueño deja `JUSTIFICADA`; administrador, `VIGENTE`. Sin exceso devuelve `NULL` |
| El prellenado proponía un fin posterior al corte y el formulario mostraba dos avisos iguales, o pedía un segundo «Finalizar» para declarar un fin anterior | `Math.round` sobre los minutos movía el fin hasta 30 s; el bloque ámbar repetía el badge de la cabecera y un fin anterior exigía confirmación | El prellenado trunca con `Math.floor`; la cabecera muestra inicio y corte en hora del taller (`hourCycle: 'h23'`); se elimina el bloque duplicado y el fin anterior se avisa con una nota no bloqueante. La pausa por jornada envía el motivo preseleccionado en el mismo clic, y un error del servidor ofrece «Usar el corte de jornada» sin deshabilitar el formulario |
| El motivo del exceso se perdía en silencio y «Motivo del consumo» estaba antes de los ítems | El action solo registraba el motivo si llegaban `motivoExceso` **y** `detalleExceso`, pero el esquema los hacía opcionales e independientes; el orden del formulario no seguía la captura | El esquema exige `detalleExceso` cuando hay `motivoExceso`; el detalle automático filtra horas vacías con `trim() !== ''` y el motivo de consumo se dibuja después de los ítems y antes de «Pausas del lote». Pruebas: `supabase/tests/cierre_lote_justificacion_pausa.test.sql`, `dialogo-cierre-lote.test.ts` y `cerrar-sesion-supervisor-accion.test.ts`. CUELLOS §107 |

## 36. El lote cerrado seguía en «Pausada» y sus ítems repetidos en «Lista»

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Tras cerrar la sesión del lote LAS09 con «Actualizar avance y finalizar», la tarjeta seguía en **Pausada** aunque no quedaba ninguna sesión abierta, y sus ítems conservaban la insignia «En lote LAS09» en **Lista** | `cerrar_sesion_trabajo_operador` decidía `COMPLETADA` con `privado.partida_produccion_completa(partida_id)`, que exige **todas** las metas de la partida, incluidas operaciones posteriores que ese lote no trabaja. Al no cumplirse y no haber sesiones activas, el `ELSE` la dejaba `PAUSADA` para siempre | Un lote cubre **una sola operación** por partida: la corrida se completa cuando cada ítem cubrió la meta de `privado.meta_proceso_corrida_b4`, aunque la partida tenga procesos posteriores. Una corrida de un solo ítem o una partida sin metas conservan `partida_produccion_completa`. Una pausa nunca completa. El cierre real con la operación cubierta se repara con un backfill acotado. CUELLOS §108 |

## 37. La ficha ofrecía «Iniciar proceso» de un paso ya reservado o en marcha

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| Al terminar CORTE LASER, la ficha mostraba «Iniciar proceso de DOB» aunque DOB ya estaba reclamado por otro operador o con sesión en marcha; el clic abría el checklist de un paso que el operador no podía iniciar | El bloque de siguiente paso (detalle-proceso-operador) pintaba el botón con solo mirar el primer paso no completado del ruteo, sin consultar puedeIniciar del proceso siguiente. Las RPC de ocupación consideran libre el equipo ocupado por la propia programación de la operación, así que el inicio no siempre se rechazaba | La ficha calcula el paso siguiente con siguientePasoRuteo (solo pasos con secuencia mayor a la actual) y busca el proceso real por partidaId + metaProcesoId (nunca por id, que es la clave de operación). Si ese proceso no puede iniciarse —incluido el caso en que el equipo lo ocupa otro proceso, que el servicio no refleja en puedeIniciar—, el botón se sustituye por un aviso visible que nombra al reclamante/operador y ofrece abrir la ficha del paso o pedir la liberación. abrirInicio/prepararInicio cierran con el mismo aviso en el diálogo, después de las validaciones del servidor. La RPC sigue siendo la autoridad final. Pruebas: espacio-operador.test.ts (helper y caso de equipo ocupado), detalle-proceso-operador.test.ts (aviso sin botón) |

## 38. El E2E del dashboard fallaba en `main` porque la gráfica de producción estaba vacía

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El shard 2 de E2E falló en `dashboard-roles.spec.ts:101` y `dashboard-visual-admin.spec.ts:56` esperando la dona «Producción: conteo por estado»; el reintento del mismo run pasó | `GraficaDonaDashboard` pinta `role="status"` «Sin datos para graficar en el periodo.» cuando el total es 0 y el fixture E2E no siembra órdenes del día, así que el bloque solo tenía dona si otro spec del shard ya había creado una orden | Los specs del dashboard aceptan ambos estados mediante `tests/e2e/utilidades/dashboard-produccion.ts`; la ausencia de la sección sigue siendo un fallo. CUELLOS §110 |

## 39. La cola de Órdenes mostraba «Cerrada» sin avisar que faltaba el cierre administrativo

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| El PO vio `O-1126_20` como **Cerrada** en `/ordenes` mientras su ficha decía «Cierre administrativo pendiente» | C19 cierra la orden en SII al entregar el 100 % y deja `cerrada_admin_en` nulo, pero `COLUMNAS_ORDEN_OPERATIVA` no proyectaba esa columna ni `OrdenTabla` la recibía; la ficha sí la consultaba | La regla `estado_sii = 'CERRADA' AND cerrada_admin_en IS NULL` vive en `cierreAdministrativoPendiente` y la usan la ficha, la cola y el resumen rápido; si se agrega otra superficie que pinte el estado, debe usar el mismo helper. `cerrada_admin_en` ya estaba en el GRANT por columna, así que no hay cambio de RLS |
## 40. La misma sesión de lote se veía como dos tarjetas en Producción y en Mi panel

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En «En proceso» del tablero admin y en «Mis procesos» del panel del operador aparecían a la vez la tarjeta del lote `LAS14` y la de su orden/proceso representante, como si hubiera dos trabajos; el contador de la columna sumaba dos. El modal del lote además se abría aparte de «Orden en piso» | Dos componentes pintaban la misma sesión: `GrupoLotesOrden` dibujaba el lote y el `map` de órdenes dibujaba la orden, que caía en la columna porque el servicio veía una sesión activa. En datos había **una sola** sesión: la duplicación era de presentación | En «En proceso» la unidad es la orden: una tarjeta por orden con el lote resumido dentro (`En proceso por lotes · <código> · <n> ítems`) y el cronómetro de la sesión. La tarjeta suelta del lote se conserva en Bandeja y Pausada (y como red de seguridad si la orden no está en el tablero). La ficha del lote se reutiliza en solo lectura dentro de «Orden en piso» (`DetalleLoteFicha`, con `sufijoTestId` para no duplicar testids) y «Mis procesos» oculta el proceso representante solo si el operador reclamó el lote o tiene sesiones en él. Pruebas: `kanban-produccion-lotes-ui`, `vista-kanban-operador-ui`, `mi-panel-operador`, `detalle-lote-ficha`. Sin migración |

## 41. El cierre de lote se bloqueaba con horas iguales y repartía mal los minutos

| Síntoma | Causa real | Regla |
| --- | --- | --- |
| En `O-1226_01` (LAS17) el cierre de lote respondía «La hora real de IT02 debe ser posterior a la del ítem anterior»; en `sesion_item_tiempos` quedaron IT01 con 169 min e IT02 con 2 min | El prellenado usaba solo `horasEstimadas`: IT02 no tenía estimado, recibía fracción cero y ambos ítems quedaban con la misma hora. La validación exigía horas estrictamente crecientes y los minutos se calculaban por diferencia acumulada, así que la igualdad también dejaba al segundo ítem con cero minutos | Un único campo **Hora real de fin del lote**, siempre visible y prellenado con la hora actual, `inicio + estimado` o el corte de jornada. `repartirMinutosLote` reparte los minutos netos por estimado, por piezas pendientes si falta algún estimado o en partes iguales, con al menos un minuto por ítem y suma exacta. El tiempo asignado se muestra en solo lectura y se eliminaron las horas por ítem y los botones de reparto. Pruebas: `dialogo-cierre-lote.test.ts` (0.45 h + 0.75 h sobre 2 h → 45 y 75 min) y E2E del ciclo de lotes |

## 42. El relevo se bloqueaba incluso después de cerrar la pausa

La vista de administración incluía pausas históricas y la reasignación rechazaba cualquier pausa antigua. Planeación podía separar al responsable de la reserva. Al corregir el avance, el primer material del catálogo podía desplazar al de la pieza.

La corrección distingue el último bloque válido, protege la aprobación administrativa y conserva el tiempo de los bloques anteriores. Si hay una pausa vigente, registrar el avance, completar el consumo cuando corresponda y cerrar la pausa antes de reasignar en Producción. El nuevo operador continúa con las piezas restantes. La migración requiere verificación en PostgreSQL antes de integrarse.

## 16 de diciembre de 2026 · Cierre por proceso y avisos vigentes

El comparativo asignaba al primer proceso las horas de otros pasos de la misma corrida. Se contrastó la meta de la sesión con la ruta cotizada. Un aviso de pago leído podía seguir mostrando una fecha ya resuelta. Al consultar la bandeja se verifica su estado con los permisos del destinatario. La carga de catálogos y los fallos recuperables tienen mensajes distintos.
