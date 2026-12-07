'use client';

import { Button } from '@/compartido/componentes/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/compartido/componentes/ui/dialog';
import { Select, Textarea } from '@/compartido/componentes/ui/input';

export type OpcionMotivoExceso = 'OLVIDE_CERRAR' | 'OTRO';

interface PropsDialogoMotivoExceso {
  abierto: boolean;
  horasDeclaradas: number;
  horasEstimadas: number;
  opcion: OpcionMotivoExceso;
  detalle: string;
  onOpcion: (opcion: OpcionMotivoExceso) => void;
  onDetalle: (detalle: string) => void;
  onCancelar: () => void;
  onConfirmar: () => void;
}

/**
 * Motivo del exceso de tiempo al finalizar la sesión. Se abre cuando el tiempo
 * real supera el estimado aunque no llegue al margen de una hora que muestra
 * el campo de hora. Reutiliza los mismos motivos del cierre.
 */
export function DialogoMotivoExceso({
  abierto,
  horasDeclaradas,
  horasEstimadas,
  opcion,
  detalle,
  onOpcion,
  onDetalle,
  onCancelar,
  onConfirmar,
}: PropsDialogoMotivoExceso) {
  const detalleInsuficiente = opcion === 'OTRO' && detalle.trim().length < 10;
  return (
    <Dialog open={abierto} onOpenChange={(siguiente) => (!siguiente ? onCancelar() : undefined)}>
      <DialogContent data-testid="dialogo-motivo-exceso">
        <DialogHeader>
          <DialogTitle>El cierre supera el tiempo estimado</DialogTitle>
          <DialogDescription>
            La sesión lleva {horasDeclaradas.toFixed(2)} h netas y el estimado es de{' '}
            {horasEstimadas.toFixed(2)} h. Indica por qué siguió abierta más de lo previsto.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <label className="grid gap-1 text-sm font-medium">
            ¿Por qué se tardó más?
            <Select
              value={opcion}
              data-testid="motivo-exceso-modal"
              onChange={(evento) => onOpcion(evento.target.value as OpcionMotivoExceso)}
            >
              <option value="OLVIDE_CERRAR">Olvidé cerrar la sesión</option>
              <option value="OTRO">Otro</option>
            </Select>
          </label>
          {opcion === 'OTRO' ? (
            <label className="grid gap-1 text-sm font-medium">
              ¿Qué pasó?
              <Textarea
                maxLength={270}
                value={detalle}
                data-testid="detalle-demora-modal"
                placeholder="Explica por qué la operación tardó más de lo estimado"
                onChange={(evento) => onDetalle(evento.target.value)}
              />
              <span className="text-xs font-normal text-texto-tenue">
                Mínimo 10 caracteres. Se guarda con el total de horas de la sesión.
              </span>
            </label>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variante="contorno" onClick={onCancelar} data-testid="cancelar-motivo-exceso">
            Volver a revisar
          </Button>
          <Button
            type="button"
            disabled={detalleInsuficiente}
            data-testid="confirmar-motivo-exceso"
            onClick={onConfirmar}
          >
            Guardar motivo y cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
