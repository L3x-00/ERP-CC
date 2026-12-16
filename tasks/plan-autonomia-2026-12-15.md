# T3 · Autonomía para un taller pequeño · 15 de diciembre de 2026

Seis ramas locales encadenadas desde 7af83591. Sin cambios remotos. Una máquina por estación y menos de cinco operadores. Solo avisos internos para los nuevos flujos. No decidir por el usuario el inicio físico, las cantidades, los pagos o la aprobación de un plan.

1. Enlaces tipados y compatibles, destinatario y permisos, total real y paginación. Separar tareas vigentes y lecturas. Probar rutas y límites.
2. Bandeja privada PIN en panel y piso. Calcular tareas del estado vigente del operador y guardar lecturas por usuario. Probar cambio de usuario y delegación.
3. Cerrar el circuito de pausas, programación, relevo y tiempo. Reutilizar acciones y consultas vigentes con referencias verificadas y actualización en ambas vistas. Comprobar transiciones.
4. Proponer un plan confirmable con validadores existentes. Recomendar la siguiente operación por ruta y disponibilidad para piezas y lotes. Conservar la elección del operador.
5. Preparar entregas, saldos y cierre con enlaces a los registros. Programar revisión de promesas independiente de navegación. Evitar duplicar cobros o entregas.
6. Preferencias de automatización centralizadas y supervisión de pendientes. Mantener obligatorias decisiones humanas y alertas de bloqueo.

Auditoría previa. Limitar la lectura antes de contar, proteger sesiones delegadas y verificar la operación vigente antes de cambiar reservas. Revalidar disponibilidad en la transacción de programación. Separar tiempo, pagos y permisos de Configuración. Probar concurrencia y permisos SQL cuando esté disponible la base local.

Verificación por fase con pruebas focales, tipos, lint y diff. Regresión completa al final, sin conectar servicios de producción. Riesgos a contrastar en cada cambio: permiso retirado, sesión delegada, datos desactualizados, doble acción y renovación de terminal.

## Fase 1 · dirigir avisos por entidad y contar todos los pendientes

26 pruebas focales, tipos, lint y diff sin errores. Migración local para limitar la lectura y actualización por usuario y rol. Docker denegó acceso al motor, falta pgTAP. Los vínculos anteriores a promesas sin identificador de cuenta se resuelven por orden y permiten elegir si hay varias cuentas.

## Fase 2 · bandeja personal de piso para órdenes y lotes

20 pruebas locales, tipos y lint aprobados. Las tareas se derivan del tablero vigente, los avisos recientes del PIN se leen con el servidor y nunca se ofrecen a una vista delegada. El historial muestra hasta 50 filas priorizando las nuevas. Falta ejecutar la migración local.

## Fase 3 · conectar pausas, relevo, programación y decisiones de tiempo

31 pruebas focales, tipos y lint aprobados. Las nuevas decisiones de administración se mantienen aparte de las lecturas. Se abre la orden para las pausas y se destaca la solicitud de tiempo. Pruebas pgTAP preparadas, no ejecutadas. El historial cubre eventos nuevos y no reconstruye decisiones pasadas.

## Fase 4 · confirmar horarios y recomendar la siguiente operación

101 pruebas de taller, cuatro revisiones de delimitadores, tipos y lint aprobados. Se revisan hasta doce horarios disponibles con las reglas de la bolsa. Cada horario se guarda antes de asignar responsable. Un fallo interrumpe el grupo y requiere actualizar para no repetir. Verificar bloqueo concurrente en base local pendiente.

## Fase 5 · dirigir entregas, cobros y cierre desde pendientes vigentes

32 pruebas focales, tipos y lint aprobados. La revisión periódica de promesas aprovecha el cron existente y conserva la fecha de negocio de Tijuana. Las tareas de entrega y cierre se crean por cambios posteriores de estado. No se importan eventos históricos ni se registran pagos o entregas por adelantado. Validación real del cron y de los disparadores pendiente.

## Fase 6 · configurar las sugerencias y los recordatorios del taller

22 pruebas focales, tipos, lint y diff sin errores. Configuración solo para administradores activos con permiso. Las cuatro preferencias se inicializan activas, se comparan versiones al guardar y, si no se pueden leer, queda disponible la operación manual. Los controles de jornada y las decisiones de negocio no se desactivan.

## Entrega local y orden de revisión

Ramas encadenadas. La diferencia de cada PR se revisa contra la rama anterior. Para publicar más adelante, conservar los commits compartidos o actualizar las bases si se integra por squash. La última rama contiene el conjunto completo.

| Fase | Rama | Base | Revisión funcional |
| --- | --- | --- | --- |
| 1 | local/f1-avisos | main en 7af83591 | Abrir una mención y marcar la bandeja sin perder avisos posteriores. |
| 2 | local/f2-bandeja | local/f1-avisos | Cambiar de operador. Confirmar que el historial del anterior desaparece. |
| 3 | local/f3-circuito | local/f2-bandeja | Pausar por jornada, aprobar una pausa administrativa y comprobar el relevo sin modificar tiempos. |
| 4 | local/f4-guia | local/f3-circuito | Aceptar la revisión, abrir el plan, ocupar una máquina en paralelo. Completar corte y comprobar doblado por pieza y por lote. |
| 5 | local/f5-finanzas | local/f4-guia | Probar entrega parcial, entrega total, saldo y cierre. Ejecutar el cron dos veces y revisar que cada promesa produzca un único aviso por etapa. |
| 6 | local/f6-preferencias | local/f5-finanzas | Cambiar opciones desde dos ventanas. Revisar los accesos manuales y los avisos de tareas que ya se atendieron. |

La suite local aprobó 3.499 pruebas en 416 archivos. Después se comprobaron las cuatro pruebas nuevas de interfaz y se repitieron los grupos afectados. Tipos y lint aprobados. Se revisaron las 43 referencias a campos de los siete disparadores contra los tipos del esquema.

Pendiente antes de integrar: aplicar en una base desechable las seis migraciones de 20261215200000 a 20261215205900 en orden y ejecutar los archivos avisos_autonomia.test.sql y preferencias_autonomia.test.sql de supabase/tests. Validar los recorridos anteriores con dos sesiones independientes en móvil y escritorio, con atención a los permisos y la actualización de avisos sin recargar. No hay evidencia de ejecución de PostgreSQL ni de pruebas de extremo a extremo con la base local.
