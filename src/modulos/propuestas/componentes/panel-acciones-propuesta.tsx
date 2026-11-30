'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';

import { BadgeEstado } from '@/compartido/componentes/diseno/badge-estado';
import { Button } from '@/compartido/componentes/ui/button';
import { Input, Select } from '@/compartido/componentes/ui/input';
import { formatearMoneda } from '@/compartido/utilidades/formatear';
import { aceptarRevisionAccion } from '@/modulos/propuestas/acciones/aceptar-revision';
import { PanelDisponibilidadPropuesta } from '@/modulos/propuestas/componentes/panel-disponibilidad-propuesta';
import { PanelOrdenPendiente } from '@/modulos/propuestas/componentes/panel-orden-pendiente';
import { cerrarPropuestaAccion } from '@/modulos/propuestas/acciones/cerrar-propuesta';
import { confirmarVentaAccion } from '@/modulos/propuestas/acciones/confirmar-venta';
import { enviarRevisionAccion } from '@/modulos/propuestas/acciones/enviar-revision';
import { firmarArchivoPropuestaAccion } from '@/modulos/propuestas/acciones/firmar-archivo-propuesta';
import { generarPdfRevisionAccion } from '@/modulos/propuestas/acciones/generar-pdf-revision';
import { rechazarPropuestaAccion } from '@/modulos/propuestas/acciones/rechazar-propuesta';
import type { CatalogosPropuesta } from '@/modulos/propuestas/acciones/obtener-catalogos-propuesta';
import { DialogoSeguimientoPropuesta } from './dialogo-seguimiento-propuesta';
import type {
  PermisosPropuesta,
} from '@/modulos/propuestas/tipos/indice';
import {
  ETIQUETA_ESTADO_PROPIESTA,
  TONO_ESTADO_PROPIESTA,
  evaluarDestinoEnvio,
} from '@/modulos/propuestas/utilidades/indice';
import { textoReferenciaFechasRfq } from '@/modulos/propuestas/utilidades/referencia-fechas-rfq';
import { CLAVE_CALENDARIO_PLANEACION } from '@/modulos/planeacion/componentes/claves-consulta';
import { diaSemanaCalendario } from '@/modulos/planeacion/utilidades/horario-laboral';
import type { FaltantesValidacionPropuesta } from '@/modulos/propuestas/utilidades/validacion-propuesta';
import { fechaHoyLocal } from '@/modulos/rfq/utilidades/proxima-accion';
import { CLASE_CAMPO_FALTANTE, CLASE_MENSAJE_FALTANTE } from '@/modulos/rfq/utilidades/faltantes';
import { claveDetallePropuesta } from './claves-consulta';
import type { DetallePropuestaFicha, RevisionConTotales } from '@/modulos/propuestas/acciones/obtener-propuesta';
import type { DocumentoPropuesta } from '@/modulos/propuestas/servicios/pdf/documento-propuesta';

type Formulario = 'ninguno' | 'enviar' | 'rechazar' | 'cerrar';

/**
 * El motor de PDF (`@react-pdf/renderer` + `pdfkit`/`fontkit`) solo se usa en el
 * navegador. Cargarlo con `ssr: false` lo deja fuera del handler del Worker (H2);
 * antes del cambio aportaba ~2 MB al `handler.mjs` de 13 MB.
 */
const MotorPdfPropuesta = dynamic(() => import('./motor-pdf-propuesta'), {
  ssr: false,
});

/** Pestañas de la ficha a las que el aviso de «falta para validar» puede llevar. */
export type DestinoFaltante = 'items' | 'ruteo' | 'archivos';

/**
 * SII-B4.11: acciones de negocio de la revisión activa (arriba de la ficha).
 * La UI solo ofrece acciones válidas por estado; el SQL revalida permisos,
 * CAS, flags y congelamiento.
 */
export function PanelAccionesPropuesta({
  detalle,
  revision,
  catalogos,
  permisos,
  soloLectura = false,
  faltantes = null,
  onIrA,
}: {
  detalle: DetallePropuestaFicha;
  revision: RevisionConTotales;
  catalogos: CatalogosPropuesta | null;
  permisos: PermisosPropuesta;
  soloLectura?: boolean;
  /** Lo que impide validar (solo en borrador); bloquea «Validar» y se lista en rojo. */
  faltantes?: FaltantesValidacionPropuesta | null;
  onIrA?: (destino: DestinoFaltante) => void;
}) {
  const queryClient = useQueryClient();
  const [formulario, setFormulario] = useState<Formulario>('ninguno');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [exitoValidacion, setExitoValidacion] = useState<string | null>(null);
  const [validarAbierto, setValidarAbierto] = useState(false);
  const [validando, setValidando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [canal, setCanal] = useState('');
  const [canalDetalle, setCanalDetalle] = useState('');
  const [destino, setDestino] = useState('');
  const [destinoManual, setDestinoManual] = useState(false);
  // C4.1/DC-09: la fecha compromiso comercial se confirma al aceptar.
  const [fechaCompromiso, setFechaCompromiso] = useState('');
  const [motivo, setMotivo] = useState('');
  // Documento en cola para que el motor de PDF lo componga en el navegador.
  const [pdfPendiente, setPdfPendiente] = useState<DocumentoPropuesta | null>(null);

  const estado = revision.estado;
  const esBorrador = estado === 'DRAFT';
  const requiereRevision = revision.requiereRevisionRuteo || revision.requiereRevisionCosteo;
  const pdfVigente = revision.pdfs.find((pdf) => pdf.vigente) ?? null;
  const tieneAccion = detalle.acciones.some((accion) => accion.revisionId === revision.id);
  const esAceptada = detalle.propuesta.acceptedRevisionId === revision.id;
  // Validar reutiliza la acción vigente de esta misma revisión. El servidor la
  // reconoce como idéntica y no vuelve a insertarla; la persona puede cambiarla
  // si el siguiente paso comercial realmente cambió.
  const seguimientoVigente = [...detalle.acciones]
    .filter((accion) => accion.revisionId === revision.id)
    .sort((primera, segunda) => segunda.creadoEn.localeCompare(primera.creadoEn))[0] ?? null;
  const referenciaFechasRfq = textoReferenciaFechasRfq(detalle.fechasRfq);
  const mensajesFaltantes = esBorrador ? (faltantes?.mensajes ?? []) : [];
  const incompleta = mensajesFaltantes.length > 0;
  const primeraSeccionPendiente: 'items' | 'ruteo' | 'archivos' =
    faltantes?.sinItemsActivos || (faltantes?.itemsSinPrecio.length ?? 0) > 0
      ? 'items'
      : (faltantes?.itemsSinRuteo.length ?? 0)
          + (faltantes?.itemsSinCostear.length ?? 0)
          + (faltantes?.confirmaciones.length ?? 0) > 0
        ? 'ruteo'
        : 'archivos';
  const advertenciasTarifa = faltantes?.advertencias ?? [];

  // Aclaración cliente 2026-11-09: cada motivo de bloqueo dice dónde se
  // resuelve. La fecha compromiso no puede ser anterior a hoy.
  const hoy = fechaHoyLocal();
  const fechaInvalida = fechaCompromiso !== '' && fechaCompromiso < hoy;
  const textoFaltantes = mensajesFaltantes.join(' ').toLowerCase();
  const sugiereMateriales = /material|espesor/.test(textoFaltantes);
  const sugiereArea = /área|area/.test(textoFaltantes);
  const sugiereTarifa =
    advertenciasTarifa.length > 0 || /tarifa|costeo|costear/.test(textoFaltantes);

  // Obs. cliente 2026-10-12: el canal de envío sale del catálogo configurado
  // (DC-02). Si el catálogo no cargó, se conservan las opciones históricas.
  const canalesActivos = (catalogos?.canales ?? []).filter((opcion) => opcion.activo);
  const canalEfectivo =
    canal ||
    canalesActivos.find((opcion) => opcion.codigo === 'CORREO')?.codigo ||
    canalesActivos[0]?.codigo ||
    'correo';
  const canalSeleccionado = (catalogos?.canales ?? []).find(
    (opcion) => opcion.codigo === canalEfectivo,
  );
  const canalesVisibles = (catalogos?.canales ?? []).filter(
    (opcion) => opcion.activo || opcion.codigo === canalEfectivo,
  );
  const canalEsOtro = canalSeleccionado?.esOtro ?? false;
  const canalEnvio = canalEsOtro ? canalDetalle.trim() : canalEfectivo;

  // Obs. cliente 2026-11-12: el destino se sugiere según el canal elegido.
  function destinoSugerido(codigo: string): string {
    const cabecera = revision.snapshotCabecera;
    if (codigo === 'CORREO') {
      return cabecera.contacto?.correo || cabecera.cliente?.correo || '';
    }
    if (codigo === 'WHATSAPP' || codigo === 'TELEFONO') {
      return cabecera.contacto?.telefono || cabecera.cliente?.telefono || '';
    }
    return '';
  }

  const destinoLimpio = destino.trim();
  const validacionDestino = evaluarDestinoEnvio(canalEfectivo, destinoLimpio);
  const destinoValido = validacionDestino.valido;
  const errorDestino = validacionDestino.error;

  // Obs. cliente 2026-10-12: tras la aceptación, las demás versiones quedan
  // inhabilitadas y solo se muestran para consulta del historial.
  if (soloLectura) {
    return (
      <section
        className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie-2 p-3"
        data-testid="panel-acciones-solo-lectura"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold text-texto-secundario">
            Revisión {revision.letra}
          </span>
          <BadgeEstado
            estado={estado}
            etiqueta={ETIQUETA_ESTADO_PROPIESTA[estado]}
            tono={TONO_ESTADO_PROPIESTA[estado]}
          />
        </div>
        <p className="text-xs text-texto-secundario">
          Versión histórica: la propuesta ya tiene una revisión aceptada; esta versión se conserva
          solo para consulta.
        </p>
        <p className="text-xs text-texto-secundario">
          Totales de la revisión: {formatearMoneda(revision.totales.subtotal, revision.totales.moneda)} + IVA ={' '}
          <span className="font-medium text-texto-primario">
            {formatearMoneda(revision.totales.total, revision.totales.moneda)}
          </span>
        </p>
      </section>
    );
  }

  async function refrescar(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: claveDetallePropuesta(detalle.propuesta.id) });
    await queryClient.invalidateQueries({ queryKey: ['propuestas'] });
  }

  async function ejecutar(
    accion: () => Promise<{ exito: boolean; error?: string }>,
    { actualizarPlaneacion = false }: { actualizarPlaneacion?: boolean } = {},
  ): Promise<void> {
    setProcesando(true);
    setMensaje(null);
    try {
      const respuesta = await accion();
      if (!respuesta.exito) {
        setMensaje(respuesta.error ?? 'No se pudo completar la acción');
        return;
      }
      setFormulario('ninguno');
      setMotivo('');
      setDestino('');
      setDestinoManual(false);
      await refrescar();
      // Obs 5: solo aprobar crea la orden que debe verse en Planeación. El resto
      // de acciones (enviar, generar PDF, costear...) no deben recargar calendario.
      if (actualizarPlaneacion) {
        await queryClient.invalidateQueries({ queryKey: CLAVE_CALENDARIO_PLANEACION });
      }
    } catch {
      setMensaje('No se pudo completar la acción. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      setProcesando(false);
    }
  }

  /**
   * Prepara el PDF vigente y deja el documento en cola para el motor de PDF.
   *
   * Dos fases: la acción devuelve el documento, el navegador compone el PDF
   * (Workers no puede compilar el WASM de `yoga-layout`) y la acción lo registra.
   * `procesando` sigue activo hasta que termina la segunda fase.
   */
  async function prepararPdf(): Promise<void> {
    setProcesando(true);
    setMensaje(null);
    try {
      const preparacion = await generarPdfRevisionAccion({ revisionId: revision.id });
      if (!preparacion.exito) {
        setMensaje(preparacion.error);
        setProcesando(false);
        return;
      }
      const datos = preparacion.datos;
      if (!datos) {
        setMensaje('No se pudo preparar el PDF');
        setProcesando(false);
        return;
      }
      if (datos.estado === 'registrado') {
        await refrescar();
        setProcesando(false);
        return;
      }
      setPdfPendiente(datos.documento);
    } catch {
      setMensaje('No se pudo generar el PDF. Revisa la conexión e inténtalo de nuevo.');
      setProcesando(false);
    }
  }

  /** Registra el PDF ya compuesto en el navegador y refresca la ficha. */
  async function registrarPdf(contenidoPdf: string): Promise<void> {
    try {
      const respuesta = await generarPdfRevisionAccion({
        revisionId: revision.id,
        contenidoPdf,
      });
      if (!respuesta.exito) {
        setMensaje(respuesta.error);
        return;
      }
      await refrescar();
    } catch {
      setMensaje('No se pudo generar el PDF. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      setPdfPendiente(null);
      setProcesando(false);
    }
  }

  function errorPdf(): void {
    setPdfPendiente(null);
    setProcesando(false);
    setMensaje('No se pudo generar el PDF. Revisa la conexión e inténtalo de nuevo.');
  }

  /** Abre con URL firmada el PDF vigente (buckets privados). */
  async function verPdfGenerado(archivoId: string): Promise<void> {
    setMensaje(null);
    try {
      const respuesta = await firmarArchivoPropuestaAccion({
        propuestaId: detalle.propuesta.id,
        archivoId,
      });
      if (!respuesta.exito) {
        setMensaje(respuesta.error);
        return;
      }
      if (!respuesta.datos) {
        setMensaje('No se pudo abrir el PDF');
        return;
      }
      window.open(respuesta.datos.url, '_blank', 'noopener,noreferrer');
    } catch {
      setMensaje('No se pudo abrir el PDF');
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie-2 p-3">
      {pdfPendiente ? (
        <MotorPdfPropuesta documento={pdfPendiente} onListo={registrarPdf} onError={errorPdf} />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold text-texto-secundario">Revisión {revision.letra}</span>
        <BadgeEstado
          estado={estado}
          etiqueta={ETIQUETA_ESTADO_PROPIESTA[estado]}
          tono={TONO_ESTADO_PROPIESTA[estado]}
        />
        {requiereRevision && (
          <span className="rounded-full bg-advertencia-suave px-2 py-0.5 text-xs font-medium text-advertencia-texto">
            Requiere revisión
          </span>
        )}
        {revision.motivoCreacion && (
          <span className="text-xs text-texto-secundario">Motivo: {revision.motivoCreacion}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {esBorrador && permisos.validar && (
          <Button
            tamano="sm"
            onClick={() => {
              setMensaje(null);
              setExitoValidacion(null);
              setValidarAbierto(true);
            }}
            disabled={procesando || validando || requiereRevision || incompleta}
            title={
              incompleta
                ? 'Completa lo marcado en rojo antes de validar'
                : requiereRevision
                  ? 'Confirma ruteo y costeo antes de validar'
                  : undefined
            }
          >
            {validando ? 'Validando…' : 'Validar'}
          </Button>
        )}

        {estado === 'READY_TO_SEND' && permisos.generarPdf && (
          <Button
            tamano="sm"
            variante={pdfVigente ? 'exito' : 'contorno'}
            onClick={() => {
              if (pdfVigente) return void verPdfGenerado(pdfVigente.archivoId);
              return void prepararPdf();
            }}
            disabled={procesando}
            data-testid="boton-pdf-propuesta"
          >
            {pdfVigente ? 'Ver PDF generado' : 'Generar PDF'}
          </Button>
        )}

        {estado === 'READY_TO_SEND' && permisos.enviar && (
          <Button
            tamano="sm"
            onClick={() => {
              if (formulario === 'enviar') {
                setFormulario('ninguno');
                return;
              }
              if (!destinoManual) setDestino(destinoSugerido(canalEfectivo));
              setFormulario('enviar');
            }}
            disabled={procesando || !pdfVigente}
            title={!pdfVigente ? 'Genera el PDF antes de enviar' : undefined}
          >
            Enviar
          </Button>
        )}

        {(estado === 'SENT' || estado === 'FOLLOW_UP') && permisos.aceptar && (
          <div className="flex min-w-0 max-w-full flex-wrap items-end gap-2">
            {referenciaFechasRfq && (
              <span
                className="w-full text-xs text-texto-secundario"
                data-testid="referencia-fechas-rfq"
              >
                {referenciaFechasRfq}. La fecha compromiso la confirmas tú al aceptar.
              </span>
            )}
            <label className="flex flex-col gap-1 text-xs text-texto-secundario">
              Fecha compromiso comercial
              <Input
                type="date"
                value={fechaCompromiso}
                min={hoy}
                onChange={(evento) => setFechaCompromiso(evento.target.value)}
                aria-label="Fecha compromiso comercial"
                aria-invalid={fechaInvalida}
                aria-describedby={
                  fechaInvalida ? 'fecha-compromiso-error' : undefined
                }
                className={fechaInvalida ? CLASE_CAMPO_FALTANTE : undefined}
              />
              {fechaInvalida && (
                <span id="fecha-compromiso-error" className={CLASE_MENSAJE_FALTANTE}>
                  La fecha no puede ser anterior a hoy ({hoy}). Elige una fecha de hoy en adelante.
                </span>
              )}
              {!fechaInvalida && fechaCompromiso !== ''
                && diaSemanaCalendario(fechaCompromiso) === 0 ? (
                  <span className="text-xs text-advertencia-texto">
                    El domingo no se produce. La fecha se registra tal cual y Planeación propondrá
                    el lunes hábil más cercano con capacidad.
                  </span>
                ) : null}
            </label>
            {detalle.propuesta.acceptedRevisionId === null && (
              <PanelDisponibilidadPropuesta
                key={revision.id}
                propuestaId={detalle.propuesta.id}
                revisionId={revision.id}
                fechaSeleccionada={fechaCompromiso}
                onUsarFecha={setFechaCompromiso}
              />
            )}
            <Button
              tamano="sm"
              onClick={() => void ejecutar(() => aceptarRevisionAccion({
                revisionId: revision.id,
                actualizadoEn: revision.actualizadoEn,
                fechaCompromisoComercial: fechaCompromiso,
              }), { actualizarPlaneacion: true })}
              disabled={procesando || !fechaCompromiso || fechaInvalida}
              title={
                !fechaCompromiso
                  ? 'Indica la fecha compromiso comercial'
                  : fechaInvalida
                    ? 'La fecha compromiso no puede ser anterior a hoy'
                    : undefined
              }
            >
              Aceptar revisión
            </Button>
            {permisos.cerrar && (
              <>
                <Button
                  tamano="sm"
                  variante="fantasma"
                  onClick={() => setFormulario(formulario === 'rechazar' ? 'ninguno' : 'rechazar')}
                  disabled={procesando}
                >
                  Rechazar
                </Button>
                <Button
                  tamano="sm"
                  variante="fantasma"
                  onClick={() => setFormulario(formulario === 'cerrar' ? 'ninguno' : 'cerrar')}
                  disabled={procesando}
                >
                  Cerrar
                </Button>
              </>
            )}
          </div>
        )}

        {(estado === 'ACCEPTED' || estado === 'SALE_CONFIRMED') && esAceptada && (
          <PanelOrdenPendiente revisionId={revision.id} />
        )}

        {estado === 'ACCEPTED' && esAceptada && permisos.aceptar && (
          <Button
            tamano="sm"
            onClick={() => void ejecutar(() => confirmarVentaAccion({
              revisionId: revision.id,
              actualizadoEn: revision.actualizadoEn,
            }))}
            disabled={procesando || detalle.clienteEstado !== 'activo'}
            title={
              detalle.clienteEstado !== 'activo'
                ? 'Activa al cliente antes de confirmar la venta'
                : undefined
            }
          >
            Confirmar venta
          </Button>
        )}

        {permisos.cerrar &&
          (['DRAFT', 'READY_TO_SEND'].includes(estado) ||
            ((estado === 'SENT' || estado === 'FOLLOW_UP') && !permisos.aceptar)) && (
          <>
            <Button
              tamano="sm"
              variante="fantasma"
              onClick={() => setFormulario(formulario === 'rechazar' ? 'ninguno' : 'rechazar')}
              disabled={procesando}
            >
              Rechazar
            </Button>
            <Button
              tamano="sm"
              variante="fantasma"
              onClick={() => setFormulario(formulario === 'cerrar' ? 'ninguno' : 'cerrar')}
              disabled={procesando}
            >
              Cerrar
            </Button>
          </>
        )}
      </div>

      {incompleta && (
        <div
          data-testid="faltantes-validacion"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-advertencia/40 bg-advertencia-suave px-3 py-2 text-xs text-advertencia-texto"
        >
          <span className="font-semibold">
            {mensajesFaltantes.length === 1
              ? 'Falta 1 dato para validar'
              : `Faltan ${mensajesFaltantes.length} datos para validar`}
          </span>
          <span>Completa lo marcado en cada sección; «Validar» se habilitará solo.</span>
          <div className="flex flex-wrap items-center gap-1">
            {onIrA && (
              <>
                <Button
                  variante="contorno"
                  tamano="sm"
                  onClick={() => onIrA(primeraSeccionPendiente)}
                >
                  Ir a lo que falta
                </Button>
                {(faltantes?.sinItemsActivos || (faltantes?.itemsSinPrecio.length ?? 0) > 0) && (
                  <Button variante="fantasma" tamano="sm" onClick={() => onIrA('items')}>
                    Ir a Ítems
                  </Button>
                )}
                {(faltantes?.itemsSinRuteo.length ?? 0) +
                  (faltantes?.itemsSinCostear.length ?? 0) +
                  (faltantes?.confirmaciones.length ?? 0) >
                  0 && (
                  <Button variante="fantasma" tamano="sm" onClick={() => onIrA('ruteo')}>
                    Ir a Ruteo/Costeo
                  </Button>
                )}
                {faltantes?.sinArchivos && (
                  <Button variante="fantasma" tamano="sm" onClick={() => onIrA('archivos')}>
                    Ir a Archivos
                  </Button>
                )}
              </>
            )}
            {sugiereTarifa && (
              <Link
                href="/configuracion?pestana=tarifas"
                className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-acento underline-offset-2 hover:underline"
              >
                Configurar tarifas
              </Link>
            )}
            {sugiereMateriales && (
              <Link
                href="/inventario"
                className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-acento underline-offset-2 hover:underline"
              >
                Configurar materiales
              </Link>
            )}
            {sugiereArea && (
              <Link
                href="/configuracion?pestana=areas"
                className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-acento underline-offset-2 hover:underline"
              >
                Configurar áreas de trabajo
              </Link>
            )}
          </div>
        </div>
      )}

      {estado === 'READY_TO_SEND' && !tieneAccion && (
        <p className="text-xs text-advertencia-texto">
          Registra la próxima acción en Seguimiento antes de enviar (lo exige el servidor).
        </p>
      )}

      {advertenciasTarifa.length > 0 && (
        <div
          role="alert"
          data-testid="advertencias-tarifa-respaldo"
          className="rounded-md border border-advertencia/40 bg-advertencia-suave px-3 py-2 text-sm text-advertencia-texto"
        >
          <p className="font-medium">Tarifa de respaldo en el ruteo</p>
          <ul className="list-disc pl-5">
            {advertenciasTarifa.map((advertencia) => (
              <li key={advertencia}>{advertencia}</li>
            ))}
          </ul>
        </div>
      )}

      {formulario === 'enviar' && (
        <div className="flex flex-col gap-2 rounded-base border border-borde p-2" data-testid="formulario-envio">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Canal</span>
              <Select
                value={canalEfectivo}
                onChange={(evento) => {
                  const codigoCanal = evento.target.value;
                  setCanal(codigoCanal);
                  const siguiente = (catalogos?.canales ?? []).find(
                    (opcion) => opcion.codigo === codigoCanal,
                  );
                  if (!siguiente?.esOtro) setCanalDetalle('');
                  setDestinoManual(false);
                  setDestino(destinoSugerido(codigoCanal));
                }}
                aria-label="Canal de envío"
              >
                {canalesVisibles.length === 0 ? (
                  <>
                    <option value="correo">Correo</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="entrega">Entrega física</option>
                  </>
                ) : (
                  canalesVisibles.map((opcion) => (
                    <option key={opcion.codigo} value={opcion.codigo}>
                      {opcion.nombre}
                      {opcion.activo ? '' : ' (inactivo)'}
                    </option>
                  ))
                )}
              </Select>
            </label>
            {canalEsOtro && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Detalle del canal (Otro)</span>
                <Input
                  value={canalDetalle}
                  onChange={(evento) => setCanalDetalle(evento.target.value)}
                  maxLength={60}
                  aria-label="Detalle del canal Otro de envío"
                  placeholder="Ej. feria industrial"
                />
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Destino</span>
              <Input
                value={destino}
                onChange={(evento) => {
                  setDestino(evento.target.value);
                  setDestinoManual(true);
                }}
                aria-label="Destino de envío"
                aria-invalid={!destinoValido && destinoLimpio !== ''}
                placeholder={canalEfectivo === 'CORREO' ? 'correo@cliente.mx' : 'Teléfono o destino'}
              />
              {errorDestino && (
                <span className={CLASE_MENSAJE_FALTANTE}>{errorDestino}</span>
              )}
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Button
              tamano="sm"
              onClick={() => void ejecutar(() => enviarRevisionAccion({
                revisionId: revision.id,
                canal: canalEnvio,
                destino: destinoLimpio,
              }))}
              disabled={
                procesando ||
                !destinoValido ||
                (canalEsOtro && canalDetalle.trim().length < 3)
              }
            >
              Confirmar envío
            </Button>
            <Button tamano="sm" variante="fantasma" onClick={() => setFormulario('ninguno')}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {(formulario === 'rechazar' || formulario === 'cerrar') && (
        <div className="flex flex-col gap-2 rounded-base border border-borde p-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Motivo</span>
            <textarea
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value)}
              maxLength={300}
              rows={2}
              aria-label="Motivo"
              className="rounded-base border border-borde-fuerte bg-superficie px-2 py-1 text-sm"
            />
          </label>
          <div className="flex items-center gap-2">
            <Button
              tamano="sm"
              variante="destructivo"
              onClick={() => {
                if (formulario === 'rechazar') {
                  return void ejecutar(() => rechazarPropuestaAccion({
                    revisionId: revision.id,
                    motivo,
                    actualizadoEn: revision.actualizadoEn,
                  }));
                }
                return void ejecutar(() => cerrarPropuestaAccion({
                  revisionId: revision.id,
                  motivo,
                  actualizadoEn: revision.actualizadoEn,
                }));
              }}
              disabled={procesando || motivo.trim().length < 3}
            >
              {formulario === 'rechazar' ? 'Confirmar rechazo' : 'Confirmar cierre'}
            </Button>
            <Button tamano="sm" variante="fantasma" onClick={() => setFormulario('ninguno')}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {exitoValidacion !== null && (
        <p className="text-sm font-medium text-exito-texto" data-testid="validacion-resultado">
          {exitoValidacion}
        </p>
      )}

      {mensaje && (
        <p role="alert" className="text-sm text-peligro-texto">
          {mensaje}
        </p>
      )}

      {validarAbierto && (
        <DialogoSeguimientoPropuesta
          modo="validar"
          revision={revision}
          catalogos={catalogos}
          puedeRegistrar={permisos.seguimiento}
          canalRfq={detalle.canalRfq}
          seguimientoInicial={seguimientoVigente}
          onCerrar={() => setValidarAbierto(false)}
          onExito={({ seguimientoRegistrado }) => {
            setValidando(true);
            if (seguimientoRegistrado) {
              setExitoValidacion('Propuesta validada y seguimiento registrado.');
            }
            void refrescar().finally(() => setValidando(false));
          }}
        />
      )}

    </section>
  );
}
