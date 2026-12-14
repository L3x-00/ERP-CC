# T3 | Verificación RFQ y producción, 13 de diciembre de 2026

Base d51b3e56. Mantener intactos los documentos de la copia principal. No incluir credenciales ni generar respaldos. Usar QA-1312, sin comunicaciones externas ni cambios globales de configuración.

1. Reproducir el alta de RFQ y medir esperas hasta que se pueda actuar. Revisar validación, conversión a propuesta, aceptación, orden, programación y visibilidad en piso.
2. Contrastar en ambos roles jornada neta acumulada de 8 h, pausas, avance pendiente, traspaso, tiempo y piezas antes/después. Examinar lotes, reintentos, sesiones ajenas y acciones autorizadas.
3. Corregir únicamente causas confirmadas, en tandas aisladas. Preservar permisos, reglas de tiempo, importes e idempotencia. No forzar el reloj de producción ni modificar órdenes ajenas.
4. Aceptar si hay evidencia de continuidad sin duplicar tiempos ni piezas, la interfaz permite recuperar errores y el alta conserva sus controles. Pruebas focales, suite, tipos, lint, revisión, integración, concurrencia, pgTAP y navegador según alcance. Documentar lo pendiente. No integrar ni desplegar con verificaciones pendientes.

## Evidencia de la versión publicada

La prueba recorrió RFQ, propuesta validada, aceptación por visita simulada, orden, programación, inicio, pausa administrativa, avance de tres piezas y aprobación. La reanudación conservó tres piezas. Otra pausa agregó dos. Se reprodujo un conflicto de reserva al cambiar el responsable desde Planeación. Se restableció la asignación, se registró material y se cerró la pausa. La reasignación directa seguía bloqueada por una pausa histórica.

Después de liberar la reserva, otro operador tomó el trabajo con cinco de diez piezas y el tiempo anterior. El sistema rechazó seis y aceptó cinco. Ambos perfiles mostraron la orden completa con diez piezas, 0,03 h y 1 m². Prueba previa a los cambios, sin modificar el reloj ni esperar una jornada.

## Revisión y alcance de las pruebas

La revisión identificó tres riesgos adicionales. Cerrar una pausa podía omitir la aprobación, una corrección histórica podía bloquear un trabajo activo y la interfaz sugería cantidades de consumo basadas en piezas. Se corrigieron las tres rutas. Se mantiene la obligación de cerrar la pausa vigente antes del relevo.

TypeScript y ESLint de los cambios sin errores. Pasaron 165 pruebas focalizadas de producción y 54 de jornada y pausas. La compilación local usó Webpack y las fuentes guardadas previamente, porque la red no permitió descargar las fuentes. Verificar pgTAP C15, C21, C27 y C31, integración, concurrencia y E2E en entorno aislado. Repetir la prueba en navegador con la versión integrada. La evidencia del alta se registra en la rama comercial.
