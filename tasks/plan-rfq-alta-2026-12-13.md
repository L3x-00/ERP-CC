# Alta del RFQ y acceso a propuestas

Parte comercial del plan de verificación del 13 de diciembre de 2026 sobre d51b3e56. Conservar la validación, archivos, precios y permisos. No cambiar las reglas de conversión.

En una corrida de la versión publicada, la lista tardó aproximadamente 1,09 s, el primer guardado 1,80 s y el del ítem 1,76 s. Incluyen interacción automatizada y red. Hace falta repetir la medición después del despliegue.

El modal esperaba a abrirse para solicitar catálogos, competía con la recarga de la cola al pasar a ítems y duplicaba la invalidación de archivos. Precargar bajo intención, reutilizar la consulta durante un minuto y refrescar la cola al salir o finalizar. Comprobar con puntero y foco que se hace una sola petición, que se mantiene el alta incompleta y que la ficha lista ofrece ir a Propuestas.
