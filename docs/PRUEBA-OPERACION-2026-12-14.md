# Prueba de operación y finanzas

Usa datos ficticios y folios nuevos para cada ejecución. Comprueba el cambio de estado en las dos vistas y repite la consulta después de recargar. Evita repetir una operación ya registrada si la pantalla tarda en actualizarse.

| Módulo | Prueba | Resultado esperado |
| --- | --- | --- |
| Materiales y costos | Proponer el precio de un material de demostración y confirmarlo sin recalcular consumos. | Aparece en el historial y se conserva el costo de los consumos anteriores. |
| Órdenes | Abrir el resumen de una orden entregada con y sin permiso de cierre. | Solo un usuario autorizado ve el enlace para completar el cierre. Tras confirmar en la ficha desaparece el aviso pendiente. |
| Planeación | Completar un primer proceso en dos avances sin programación previa. Abrir la programación de una partida con dos procesos. | La partida es visible desde el inicio y solo se sugiere el proceso pendiente. |
| Producción | Usar una pausa de fin de jornada con tiempo neto redondeado. Intentar registrar piezas cuando falta la primera inspección. | El tiempo sugerido cabe en el bloque. La inspección usa la corrida de la pausa, conserva la captura y permite revisarla antes de guardar. |
| Producción | Comparar el tablero con la ficha de una operación intermedia terminada y otra en pausa por actualizar. | Cantidad y porcentaje coinciden. El trabajo terminado no genera urgencia y el pendiente forma parte de las pausas. |
| Entregas | Entregar una parte, revisar lo disponible y entregar el resto. Repetir con varias partidas. | Se registra una nota por entrega, se descuenta cada cantidad una vez y la orden sale de pendientes. |
| Cobros y tesorería | Registrar un abono y luego el saldo. Probar una orden manual de demostración sin cuenta. | Recibos y cartera coinciden sin recargar. Un cliente con varias monedas se cuenta una vez. No se consulta Tesorería sin permiso. |
| Egresos | Registrar un gasto y una compra. Confirmar la compra, recibirla y registrar el pago simulado. | El borrador no genera deuda. La recepción conserva el saldo. El pago lo descuenta y la cabecera permanece actualizada al cambiar de pestaña. |
| Cierre administrativo | Revisar cantidades entregadas, costos y porcentajes de más de tres cifras. | La fabricación suma mano de obra y material. Los gastos adicionales se consultan en Rentabilidad. La ausencia de propuesta no se interpreta como margen cero. |
| Configuración | Agregar una categoría con espacios y tildes. Probar un duplicado, revisar la etiqueta en Egresos y retirar la categoría temporal. | Se conserva una sola clave interna, se explica cada error y se restablece el catálogo. |

Estas pruebas cubren registros internos. Quedan fuera los movimientos bancarios reales, la emisión fiscal, las firmas y los envíos a terceros.
