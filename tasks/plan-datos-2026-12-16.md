T3 · Autonomía del taller y base de datos

Integrar las seis ramas locales desde 7af83591 en un PR. Validar el estado de la base local sin reiniciarla. Contrastar índices actuales con las consultas de avisos, jornada, producción y planeación. Medir con miles de registros de prueba dentro de una transacción reversible. Añadir índices selectivos solo donde reduzcan trabajo e impedir duplicados por concurrencia. Evitar que un cambio de estado deje avisos desactualizados. Incluir diagnóstico de mantenimiento de solo lectura, pruebas de permisos e integridad, y comprobar el circuito del administrador y el operador.

Conservar los permisos, saldos, tiempos y el trabajo anterior del usuario. No borrar el historial ni reiniciar bases. Verificar tipos, pruebas locales, compilación y controles del PR antes de fusionar. Verificar versiones del esquema y la aplicación antes de comunicar disponibilidad.

## Evidencia local

- PostgreSQL 17.6 en el entorno de ensayo. Se incorporó primero el cambio de relevo ya presente en main que faltaba en la base local y luego las ocho migraciones del PR.
- Para repetir la medición en una copia local con un administrador de prueba, usar supabase/diagnostico/volumen-avisos-local.sql. La transacción revierte la muestra. No ejecutar el generador de volumen en producción.
- Con 30.000 avisos sintéticos, el filtro de 30 tareas pasó de descartar 29.972 filas y acceder a 916 bloques compartidos a consultar el índice parcial y acceder a 58 bloques. Muestras de 14,521 ms y 0,257 ms, sin extrapolar a otras máquinas ni a toda la aplicación.
- Ejecutar supabase/diagnostico/salud-taller.sql antes y después de una jornada grande. Investigar índices no válidos, saldos contradictorios, cambios de estadísticas y solicitudes obsoletas. Comprobar los planes antes de modificar cualquier índice. El informe solo lee totales.
- Se preserva el historial de avisos. La revisión adversarial motivó proteger los reintentos, el cierre de promesas, los avisos tardíos y la longitud de los textos. Las pruebas pgTAP verifican dos identidades y comprobaron que pagar cierra el aviso y que vencer mantiene el aviso nuevo.
- Pruebas locales focales de SQL aprobadas. La suite local masiva se interrumpió. La validación completa se delega al entorno limpio de CI. Ningún pago, entrega o inicio físico se ejecuta por abrir un aviso.
