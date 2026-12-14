'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Skeleton } from '@/compartido/componentes/retroalimentacion/skeleton';
import { Button } from '@/compartido/componentes/ui/button';
import { GestorClienteOportunidad } from '@/modulos/pipeline/componentes/gestor-cliente-oportunidad';
import type { Rfq } from '@/modulos/rfq/tipos/indice';
import { esDefinicionRfqEditable } from '@/modulos/rfq/utilidades/estados';
import {
  pasoSugeridoCaptura,
  pasosConFaltantesCaptura,
  pestanaPorPasoCaptura,
} from '@/modulos/rfq/utilidades/pasos-captura';

import { obtenerRfqAccion } from '../acciones/obtener-rfq';
import { obtenerCatalogosRfqAccion } from '../acciones/obtener-catalogos';
import { validarRfqListoAccion } from '../acciones/validar-rfq-listo';
import { vincularContactoVigenteRfqAccion } from '../acciones/vincular-contacto-rfq';
import { ListaPropuestasRfq } from '@/modulos/propuestas/componentes/lista-propuestas-rfq';
import { CLAVE_VALIDACION_COLA_RFQ } from '../hooks/usar-validacion-cola-rfq';
import { ActividadRfq } from './actividad-rfq';
import { DialogoHistorialRfq } from './dialogo-historial-rfq';
import { FormularioGeneralRfq } from './formulario-general-rfq';
import { IndicadorEstadoRfq } from './indicador-estado-rfq';
import {
  NavegacionCapturaRfq,
  type PasoCapturaRfq,
} from './navegacion-captura-rfq';
import { PanelAccionesRfq } from './panel-acciones-rfq';
import { ActivarClienteRfq } from './activar-cliente-rfq';
import { AdjuntosOportunidadRfq } from './adjuntos-oportunidad-rfq';
import { PanelArchivosRfq } from './panel-archivos-rfq';
import { PanelRevisionRfq } from './panel-revision-rfq';
import { ResumenRfq } from './resumen-rfq';
import { TablaItemsRfq } from './tabla-items-rfq';

const PESTANAS = [
  { clave: 'resumen', etiqueta: 'Resumen' },
  { clave: 'items', etiqueta: 'Ítems' },
  { clave: 'archivos', etiqueta: 'Archivos' },
  { clave: 'revisar', etiqueta: 'Revisar' },
  { clave: 'propuestas', etiqueta: 'Propuestas' },
  { clave: 'actividad', etiqueta: 'Actividad' },
] as const;

type PestanaRfq = (typeof PESTANAS)[number]['clave'];

/**
 * Ficha RFQ (plan §3.8): encabezado folio + estado, acciones de negocio arriba
 * y pestañas Resumen, Ítems, Archivos, Propuestas (placeholder B4) y Actividad.
 */
export function FichaRfq({
  rfqId,
  continuar = false,
  puedeEditarCliente = false,
}: {
  rfqId: string;
  continuar?: boolean;
  puedeEditarCliente?: boolean;
}) {
  const [pestana, setPestana] = useState<PestanaRfq>('resumen');
  const [pasoCaptura, setPasoCaptura] = useState<PasoCapturaRfq>('solicitud');
  const [editandoResumen, setEditandoResumen] = useState(false);
  const [resumenGuardado, setResumenGuardado] = useState(false);
  const [historialAbierto, setHistorialAbierto] = useState(false);
  const continuidadAplicada = useRef(false);

  const consulta = useQuery({
    queryKey: ['rfq', rfqId],
    queryFn: () => obtenerRfqAccion({ rfqId }),
  });
  const catalogos = useQuery({
    queryKey: ['rfq-catalogos'],
    queryFn: () => obtenerCatalogosRfqAccion(),
    staleTime: 60_000,
  });

  const rfq: Rfq | undefined = consulta.data?.exito ? consulta.data.datos : undefined;
  const capturaIncompleta = rfq?.estadoRfq === 'INCOMPLETE';
  // En READY_FOR_PROPOSAL el RFQ sigue siendo editable: editar el resumen crea
  // una versión CABECERA. `validar_rfq_listo` es de solo lectura, así que se
  // puede volver a consultar para verificar el efecto de esas ediciones sin
  // inventar una transición READY→READY ni cambiar el estado. `capturaIncompleta`
  // sigue rigiendo la navegación de captura y el distintivo «Listo para validar».
  const puedeValidar =
    rfq?.estadoRfq === 'INCOMPLETE' || rfq?.estadoRfq === 'READY_FOR_PROPOSAL';
  // Al validar, la captura deja de estar incompleta y la pestaña «Revisar»
  // desaparece: sin este ajuste la ficha queda vacía hasta refrescar.
  const pestanaActiva: PestanaRfq =
    pestana === 'revisar' && !puedeValidar ? 'resumen' : pestana;
  const validacion = useQuery({
    queryKey: ['rfq-validacion-listo', rfqId],
    queryFn: () => validarRfqListoAccion({ rfqId }),
    enabled: puedeValidar,
    // El verde de «Listo para validar» debe salir de una consulta reciente, no de
    // una validación en caché de una visita anterior.
    refetchOnMount: 'always',
  });
  const catalogosDatos = catalogos.data?.exito ? (catalogos.data.datos ?? null) : null;
  const validacionDatos = validacion.data?.exito ? (validacion.data.datos ?? null) : null;
  // Mientras se revalida o si la última consulta falló, los datos en caché no
  // bastan para afirmar que la captura está completa.
  const validacionConfirmada =
    validacion.isFetching || validacion.isError ? null : validacionDatos;
  const faltantes = validacionDatos?.secciones;

  // Un RFQ existente y editable con cliente pero sin contacto se completa solo: se
  // pide al servidor (escritura explícita, con sus permisos y auditoría) ligar el
  // contacto vigente del cliente. Una vez por RFQ y cliente; si no procede, la
  // ficha queda como estaba y el faltante sigue visible para corregirlo a mano.
  const clienteConsultas = useQueryClient();
  const vinculo = useMutation({
    mutationFn: (idRfq: string) => vincularContactoVigenteRfqAccion({ rfqId: idRfq }),
    onSuccess: async (respuesta) => {
      if (!respuesta.exito || !respuesta.datos?.vinculado) return;
      // La ficha y su validación sí se esperan para no reabrir con datos viejos;
      // cola, contactos y pipeline se refrescan en background.
      await Promise.all([
        clienteConsultas.invalidateQueries({ queryKey: ['rfq', rfqId] }),
        clienteConsultas.invalidateQueries({ queryKey: ['rfq-validacion-listo', rfqId] }),
      ]);
      void clienteConsultas.invalidateQueries({ queryKey: [CLAVE_VALIDACION_COLA_RFQ] });
      void clienteConsultas.invalidateQueries({ queryKey: ['rfq-contactos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['pipeline'] });
    },
  });
  const { mutate: vincularContacto } = vinculo;
  const intentoVinculo = useRef<string | null>(null);
  useEffect(() => {
    if (!rfq || !rfq.clienteId || rfq.contactoId || !esDefinicionRfqEditable(rfq.estadoRfq)) return;
    const clave = `${rfq.id}:${rfq.clienteId}`;
    if (intentoVinculo.current === clave) return;
    intentoVinculo.current = clave;
    vincularContacto(rfq.id);
  }, [rfq, vincularContacto]);

  const errorValidacion = validacion.isError
    ? 'No se pudo revisar el avance del RFQ'
    : validacion.data && !validacion.data.exito
      ? validacion.data.error
      : null;
  const error = consulta.isError
    ? 'No se pudo cargar el RFQ'
    : consulta.data && !consulta.data.exito
      ? consulta.data.error
      : null;

  useEffect(() => {
    if (!continuar || continuidadAplicada.current || !validacionDatos) return;
    const sugerido = pasoSugeridoCaptura(validacionDatos);
    continuidadAplicada.current = true;
    setPasoCaptura(sugerido);
    setPestana(pestanaPorPasoCaptura(sugerido));
    setEditandoResumen(sugerido === 'solicitud');
  }, [continuar, validacionDatos]);

  function seleccionarPasoCaptura(paso: PasoCapturaRfq): void {
    // Navegar a mano cancela el salto de "Continuar captura" si la validación aún no llega.
    continuidadAplicada.current = true;
    setPasoCaptura(paso);
    setPestana(pestanaPorPasoCaptura(paso));
    setEditandoResumen(paso === 'solicitud');
    setResumenGuardado(false);
    if (paso === 'revisar') void validacion.refetch();
  }

  function refrescarCaptura(): void {
    void consulta.refetch();
    if (puedeValidar) void validacion.refetch();
  }

  if (consulta.isLoading) {
    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !rfq) {
    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-4">
        <p role="alert" className="text-sm text-peligro-texto">
          {error ?? 'El RFQ no existe'}
        </p>
        <Link href="/rfq" className="text-sm font-semibold text-acento hover:underline">
          Volver a la cola
        </Link>
      </div>
    );
  }

  const folio = rfq.folio;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4" data-testid="ficha-rfq">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link href="/rfq" className="text-xs font-semibold text-acento hover:underline">
            ← Cola de RFQ
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-xl font-bold">{folio}</h1>
            <IndicadorEstadoRfq estadoRfq={rfq.estadoRfq} validacion={validacionConfirmada} />
            {rfq.folioCnc && (
              <span className="text-xs text-texto-secundario">CNC {rfq.folioCnc}</span>
            )}
          </div>
          <p className="text-sm text-texto-secundario">
            {rfq.descripcionGeneral ?? 'Sin descripción general'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rfq.estadoRfq === 'READY_FOR_PROPOSAL' && pestanaActiva !== 'propuestas' && (
            <Button tamano="sm" onClick={() => setPestana('propuestas')}>Ir a propuestas</Button>
          )}
          <Button variante="contorno" tamano="sm" onClick={() => setHistorialAbierto(true)}>
            Historial
          </Button>
          <Button variante="contorno" tamano="sm" onClick={() => void consulta.refetch()}>
            Actualizar
          </Button>
        </div>
      </div>

      {capturaIncompleta && (
        <NavegacionCapturaRfq
          pasoActual={pasoCaptura}
          pasosConFaltantes={validacionDatos ? pasosConFaltantesCaptura(validacionDatos) : []}
          onSeleccionar={seleccionarPasoCaptura}
        />
      )}

      {rfq.clienteId ? (
        <ActivarClienteRfq
          clienteId={rfq.clienteId}
          puedeEditarCliente={puedeEditarCliente}
        />
      ) : null}

      <PanelAccionesRfq rfq={rfq} catalogos={catalogosDatos} onCambio={() => void consulta.refetch()} />

      <div role="tablist" aria-label="Secciones del RFQ" className="flex flex-wrap gap-1 rounded-xl bg-superficie-2/50 p-1">
        {PESTANAS.filter((opcion) => opcion.clave !== 'revisar' || puedeValidar).map((opcion) => (
          <button
            key={opcion.clave}
            type="button"
            role="tab"
            aria-selected={pestanaActiva === opcion.clave}
            onClick={() => {
              continuidadAplicada.current = true;
              setPestana(opcion.clave);
              if (opcion.clave === 'resumen') setPasoCaptura('solicitud');
              if (opcion.clave === 'items' || opcion.clave === 'archivos' || opcion.clave === 'revisar') {
                setPasoCaptura(opcion.clave);
              }
              if (opcion.clave === 'revisar') void validacion.refetch();
            }}
            className={
              pestanaActiva === opcion.clave
                ? 'rounded-lg bg-superficie px-3.5 py-2 text-sm font-semibold text-texto-primario shadow-xs transition-all duration-200 ease-suave'
                : 'rounded-lg px-3.5 py-2 text-sm text-texto-secundario transition-all duration-200 ease-suave hover:bg-superficie/70 hover:text-texto-primario'
            }
          >
            {opcion.etiqueta}
          </button>
        ))}
      </div>

      {pestanaActiva === 'resumen' && (
        <div className="flex flex-col gap-4">
          {capturaIncompleta && pasoCaptura === 'cliente' ? (
            <section className="grid gap-3 rounded-xl bg-superficie p-4 shadow-suave" aria-label="Cliente del RFQ">
              <div>
                <h2 className="text-base font-semibold text-texto-primario">Cliente</h2>
                <p className="text-sm text-texto-secundario">
                  Liga un cliente y contacto vigentes para completar la solicitud.
                </p>
              </div>
              <GestorClienteOportunidad
                oportunidadId={rfq.id}
                clienteId={rfq.clienteId}
                condicionesPago={rfq.condicionesPago}
                faltantesCliente={faltantes?.cliente}
                onCambio={refrescarCaptura}
              />
            </section>
          ) : editandoResumen ? (
            <>
              <div className="flex justify-end">
                <Button
                  variante="contorno"
                  tamano="sm"
                  onClick={() => setEditandoResumen(false)}
                >
                  Cancelar edición
                </Button>
              </div>
              {catalogosDatos && !vinculo.isPending ? (
                <FormularioGeneralRfq
                  key={rfq.actualizadoEn}
                  rfq={rfq}
                  catalogos={catalogosDatos}
                  faltantes={{
                    cliente: faltantes?.cliente,
                    general: faltantes?.general,
                    seguimiento: faltantes?.seguimiento,
                  }}
                  onGuardado={() => {
                    setResumenGuardado(true);
                    setEditandoResumen(false);
                    refrescarCaptura();
                  }}
                />
              ) : (
                <Skeleton className="h-64 w-full" />
              )}
            </>
          ) : (
            <>
              {resumenGuardado && (
                <p
                  role="status"
                  aria-live="polite"
                  className="rounded-md bg-exito-suave px-3 py-2 text-sm font-medium text-exito-texto"
                >
                  Datos guardados.
                </p>
              )}
              <ResumenRfq
                rfq={rfq}
                catalogos={catalogosDatos}
                faltantes={{
                  cliente: faltantes?.cliente,
                  general: faltantes?.general,
                  seguimiento: faltantes?.seguimiento,
                }}
                onEditar={() => {
                  setResumenGuardado(false);
                  setEditandoResumen(true);
                }}
              />
            </>
          )}
        </div>
      )}

      {pestana === 'items' && (
        <TablaItemsRfq
          rfq={rfq}
          catalogos={catalogosDatos}
          faltantes={faltantes?.items}
          onCambio={refrescarCaptura}
        />
      )}

      {pestana === 'archivos' && (
        <>
          <PanelArchivosRfq
            rfq={rfq}
            faltantes={faltantes?.archivos}
            onCambio={() => void validacion.refetch()}
          />
          <AdjuntosOportunidadRfq pipelineId={rfq.id} />
        </>
      )}

      {pestanaActiva === 'revisar' && puedeValidar && (
        <PanelRevisionRfq
          rfq={rfq}
          catalogos={catalogosDatos}
          validacion={validacionDatos}
          validando={validacion.isLoading || validacion.isFetching}
          error={errorValidacion}
          onRevalidar={() => void validacion.refetch()}
          onEditarResumen={() =>
            seleccionarPasoCaptura(
              validacionDatos?.secciones.cliente.length ? 'cliente' : 'solicitud',
            )
          }
          onIrAItems={() => seleccionarPasoCaptura('items')}
          onIrAArchivos={() => seleccionarPasoCaptura('archivos')}
        />
      )}

      {pestanaActiva === 'propuestas' && (
        <ListaPropuestasRfq rfqId={rfq.id} estadoRfq={rfq.estadoRfq} />
      )}

      {pestanaActiva === 'actividad' && <ActividadRfq rfqId={rfq.id} />}

      {historialAbierto && (
        <DialogoHistorialRfq rfqId={rfq.id} abierto onCambioApertura={setHistorialAbierto} />
      )}
    </div>
  );
}
