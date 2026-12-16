const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

/** Reconstruir desde identificadores conocidos, sin reenviar parámetros libres. */
export function destinoAviso(enlace: string | null, titulo: string): string | null {
  if (!enlace || !/^\/(ordenes|planeacion|pipeline|clientes)\?/.test(enlace)) return null;
  const [ruta, query] = enlace.split('?');
  const datos = new URLSearchParams(query);
  const id = (campo: string) => {
    const valor = datos.get(campo);
    return valor && uuid.test(valor) ? valor : null;
  };
  if (ruta === '/clientes' && id('clienteId')) return '/clientes?cliente=' + id('clienteId');
  if (ruta === '/pipeline' && id('cotizacionId')) return '/rfq?rfq=' + id('cotizacionId');
  if (ruta === '/planeacion' && id('inicio')) return '/produccion?ordenId=' + id('inicio');
  if (ruta === '/planeacion' && id('reclamoId')) return '/planeacion?reclamoId=' + id('reclamoId');
  if (ruta === '/ordenes' && id('ordenId')) {
    if (datos.get('resolver') === '1') {
      if (datos.get('entrega') === '1') return '/entregas?orden=' + id('ordenId');
      if (datos.get('cierre') === '1') return '/ordenes/' + id('ordenId');
    }
    if (id('horas')) return '/produccion?ordenId=' + id('ordenId') + '&horas=' + id('horas');
    if (id('pausa')) return '/produccion?ordenId=' + id('ordenId') + '&pausa=' + id('pausa');
    if (id('cuentaId')) return '/cobros?cuenta=' + id('cuentaId');
    return (/^Promesa de pago/i.test(titulo) ? '/cobros?orden=' : '/ordenes?ordenId=') + id('ordenId');
  }
  return null;
}
