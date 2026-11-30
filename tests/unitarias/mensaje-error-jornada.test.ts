import { describe, expect, it } from 'vitest';
import {
  describirErrorJornada,
  describirErrorProduccion,
} from '@/modulos/produccion/utilidades/mensajes-error-produccion';
import { ErrorProduccion, mensajeErrorSesion } from '@/modulos/produccion/servicios/sesiones-servicio';

const DOMINGO = '2026-11-29';
const SABADO = '2026-11-28';
const LUNES = '2026-11-30';

describe('errores de jornada en lenguaje de piso', () => {
  it('dice que es domingo aunque el código sea de exceso de jornada', () => {
    const mensaje = describirErrorJornada('proceso_excede_jornada', DOMINGO);
    expect(mensaje).toContain('no labora el domingo');
    expect(mensaje).toContain('lunes a sábado');
  });

  it('dice que es domingo también cuando el código es de capacidad', () => {
    expect(describirErrorJornada('capacidad_diaria_insuficiente', DOMINGO))
      .toContain('no labora el domingo');
  });

  it('en sábado explica la jornada de 4 h', () => {
    expect(describirErrorJornada('proceso_excede_jornada', SABADO))
      .toContain('sábado hay solo 4 h');
  });

  it('en sábado, un error de capacidad no se atribuye a la duración del proceso', () => {
    expect(describirErrorJornada('capacidad_diaria_insuficiente', SABADO))
      .toContain('No hay capacidad suficiente');
  });

  it('en día laboral, un proceso de más de 8 h remite a Planeación', () => {
    expect(describirErrorJornada('proceso_excede_jornada', LUNES))
      .toContain('más de 8 h');
  });

  it('sin fecha da un texto honesto y sin códigos técnicos', () => {
    const mensaje = describirErrorJornada('proceso_excede_jornada');
    expect(mensaje).toContain('no tiene jornada suficiente');
    expect(mensaje).not.toContain('proceso_excede_jornada');
  });

  it('otros códigos no se tocan', () => {
    expect(describirErrorJornada('recurso_ocupado', DOMINGO)).toBeNull();
  });

  it('describirErrorProduccion usa la fecha cuando llega', () => {
    expect(describirErrorProduccion('proceso_excede_jornada', DOMINGO).mensaje)
      .toContain('no labora el domingo');
  });

  it('mensajeErrorSesion conserva el mensaje del operador con fecha', () => {
    const error = new ErrorProduccion('proceso_excede_jornada', 'proceso_excede_jornada');
    expect(mensajeErrorSesion(error, { fecha: DOMINGO })).toContain('no labora el domingo');
  });

  it('un error ajeno a jornada mantiene su mensaje', () => {
    const error = new ErrorProduccion('recurso_ocupado', 'recurso_ocupado');
    expect(mensajeErrorSesion(error, { fecha: DOMINGO }))
      .not.toContain('no labora el domingo');
  });
});
