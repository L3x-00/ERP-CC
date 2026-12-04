'use client';

import type { ComponentProps } from 'react';

import { Input } from '@/compartido/componentes/ui/input';

export interface PropsCampoDecimal extends Omit<
  ComponentProps<typeof Input>,
  'type' | 'inputMode' | 'onChange' | 'value'
> {
  valor: string;
  onValorCambiar: (valor: string) => void;
}

/**
 * Campo decimal sin las flechas del `input type="number"`.
 * La rueda del ratón o los steppers cambiaban cantidades sin querer; aquí solo
 * se aceptan dígitos y un separador decimal escrito por el operador.
 */
export function CampoDecimal({ valor, onValorCambiar, ...props }: PropsCampoDecimal) {
  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={valor}
      onChange={(evento) => onValorCambiar(normalizarDecimal(evento.target.value))}
    />
  );
}

/** Deja dígitos y un único separador decimal; la coma se interpreta como punto. */
export function normalizarDecimal(texto: string): string {
  const limpio = texto.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const [entero, ...resto] = limpio.split('.');
  return resto.length > 0 ? `${entero}.${resto.join('')}` : entero;
}
