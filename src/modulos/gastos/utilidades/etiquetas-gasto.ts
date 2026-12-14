export const ETIQUETAS_GASTO: Record<string, string> = {
  materia_prima: 'Materia prima',
  consumibles: 'Consumibles',
  herramentental: 'Herramental',
  maquila_externa: 'Maquila externa',
  logistica: 'Logística',
  servicios_generales: 'Servicios generales',
  nomina: 'Nómina',
  mantenimiento: 'Mantenimiento',
  otros: 'Otros',
};

export function etiquetaGasto(valor: string): string {
  if (Object.hasOwn(ETIQUETAS_GASTO, valor)) return ETIQUETAS_GASTO[valor];
  if (valor === 'credito_proveedor') return 'Crédito del proveedor';
  return valor.charAt(0).toUpperCase() + valor.slice(1).replaceAll('_', ' ');
}

/** Mantiene la clave que consumen los informes aunque se escriban espacios o tildes. */
export function claveCategoria(nombre: string): string {
  return nombre.trim().normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[\s_]+/g, '_');
}
