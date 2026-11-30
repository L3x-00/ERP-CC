'use client';

import { useState } from 'react';

import { Button } from '@/compartido/componentes/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/compartido/componentes/ui/dialog';
import { Textarea } from '@/compartido/componentes/ui/input';
import { formatearFecha } from '@/compartido/utilidades/formatear';
import type { VerificacionInicio } from '@/modulos/produccion/tipos/indice';
import { camposChecklistInicio } from '@/modulos/produccion/utilidades/procesos';

/**
 * SII-B6.2: checklist obligatorio de eventos críticos antes de iniciar una
 * sesión o corrida. El servidor revalida el checklist completo.
 */
export function DialogoChecklistInicio({
  abierto,
  procesando,
  titulo,
  procesoNombre,
  areaMacro,
  fecha,
  turno,
  onAbiertoCambiar,
  onConfirmar,
}: {
  abierto: boolean;
  procesando: boolean;
  titulo: string;
  procesoNombre?: string | null;
  areaMacro?: string | null;
  fecha?: string | null;
  turno?: string | null;
  onAbiertoCambiar: (abierto: boolean) => void;
  onConfirmar: (verificacion: VerificacionInicio) => Promise<{ exito: true } | { exito: false; error: string }>;
}) {
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);

  const campos = camposChecklistInicio(procesoNombre, areaMacro);
  const completo = campos.every((campo) => marcados[campo.clave] === true);

  function limpiar(): void {
    setMarcados({});
    setObservaciones('');
    setError(null);
  }

  function cerrar(): void {
    if (procesando) return;
    limpiar();
    onAbiertoCambiar(false);
  }

  async function confirmar(): Promise<void> {
    setError(null);
    const resultado = await onConfirmar({
      material: true,
      espesor: true,
      cantidad: true,
      archivo: true,
      proceso_equipo: true,
      observaciones: observaciones.trim(),
    });
    if (resultado.exito) {
      // Punto 11: el inicio ya se registró, así que el checklist se cierra solo.
      // No se usa `cerrar()` porque el padre puede seguir marcando `procesando`
      // durante este render y el modal quedaría abierto tras un inicio exitoso.
      limpiar();
      onAbiertoCambiar(false);
      return;
    }
    setError(resultado.error);
  }

  function alternarTodos(marcar: boolean): void {
    setMarcados(
      Object.fromEntries(campos.map((campo) => [campo.clave, marcar])),
    );
  }

  return (
    <Dialog open={abierto} onOpenChange={(valor) => (valor ? onAbiertoCambiar(true) : cerrar())}>
      <DialogContent aria-label={`Checklist de inicio: ${titulo}`} data-testid="checklist-inicio">
        <DialogHeader>
          <DialogTitle>Checklist de eventos críticos</DialogTitle>
          <DialogDescription>
            {titulo}. Confirma cada punto antes de iniciar; sin el checklist completo el servidor rechaza el inicio.
          </DialogDescription>
          {fecha ? (
            <p className="text-sm font-semibold text-texto-primario" data-testid="checklist-jornada">
              Día de la jornada: {formatearFecha(fecha)} · Turno: {turno ?? 'matutino'}
            </p>
          ) : null}
        </DialogHeader>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Eventos críticos</legend>
          <label className="mb-1 flex items-center justify-between gap-2 border-b border-borde pb-2 text-sm font-semibold">
            <span>Marcar todos</span>
            <input
              type="checkbox"
              checked={completo}
              onChange={(evento) => alternarTodos(evento.target.checked)}
              data-testid="marcar-todos-checklist"
            />
          </label>
          {campos.map((campo) => (
            <label key={campo.clave} className="flex items-center gap-2 text-sm" htmlFor={`checklist-${campo.clave}`}>
              <input
                id={`checklist-${campo.clave}`}
                type="checkbox"
                checked={marcados[campo.clave] === true}
                onChange={(evento) => setMarcados((previos) => ({
                  ...previos,
                  [campo.clave]: evento.target.checked,
                }))}
              />
              {campo.etiqueta}
            </label>
          ))}
        </fieldset>
        <label className="grid gap-1 text-sm font-medium" htmlFor="checklist-observaciones">
          Observaciones (opcional)
          <Textarea
            id="checklist-observaciones"
            className="min-h-11"
            maxLength={1000}
            value={observaciones}
            onChange={(evento) => setObservaciones(evento.target.value)}
          />
        </label>
        {error !== null && <p role="alert" className="text-sm text-peligro-texto">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variante="contorno" disabled={procesando} onClick={cerrar}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!completo || procesando}
            data-testid="confirmar-checklist-inicio"
            onClick={() => void confirmar()}
          >
            {procesando ? 'Iniciando…' : 'Iniciar con checklist'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
