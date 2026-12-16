import { expect, it, vi } from 'vitest';
import { obtenerNotificacionesUsuario, type ClienteComentarios } from '@/modulos/comentarios/servicios/comentarios-servicio';

const id = '1257c84e-c42e-4bf8-8bb3-9b251a313b94';
const aviso = {
  id: 'aviso', tipo: 'alerta_sistema', titulo: 'Promesa de pago por vencer',
  mensaje: 'Vence mañana', enlace: '/ordenes?ordenId=o&cuentaId=c&promesa=' + id, leida: true,
};

function datos(estado: string, leida = true) {
  const consulta = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [{ ...aviso, leida }] }),
    in: vi.fn().mockResolvedValue({ data: estado ? [{ id, estado }] : [] }),
  };
  return { cliente: { from: () => consulta } as unknown as ClienteComentarios, consulta };
}

it.each([
  ['CUMPLIDA', 'Promesa de pago cumplida'],
  ['CANCELADA', 'Promesa de pago cancelada'],
  ['VENCIDA', 'Promesa de pago vencida'],
  ['VIGENTE', aviso.titulo],
  ['', 'Recordatorio de pago anterior'],
])('actualiza la promesa leída sin cambiar de cuenta (%s)', async (estado, titulo) => {
  const { cliente, consulta } = datos(estado);
  const [fila] = await obtenerNotificacionesUsuario(cliente, 'usuario');
  expect(fila).toMatchObject({ titulo, leida: true, enlace: aviso.enlace });
  expect(consulta.in).toHaveBeenCalledWith('id', [id]);
  if (estado !== 'VIGENTE') expect(fila.mensaje).not.toContain('mañana');
});

it('no añade consultas a los avisos sin leer', async () => {
  const { cliente, consulta } = datos('VIGENTE', false);
  const [fila] = await obtenerNotificacionesUsuario(cliente, 'usuario');
  expect(fila.titulo).toBe(aviso.titulo);
  expect(consulta.in).not.toHaveBeenCalled();
});
