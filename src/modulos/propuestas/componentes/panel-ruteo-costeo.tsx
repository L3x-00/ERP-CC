'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';

import { Button } from '@/compartido/componentes/ui/button';
import { Badge } from '@/compartido/componentes/ui/badge';
import { Input, Select } from '@/compartido/componentes/ui/input';
import { SeccionDesplegable } from '@/compartido/componentes/ui/seccion-desplegable';
import { formatearMoneda, formatearNumero } from '@/compartido/utilidades/formatear';
import { parsearMonto } from '@/compartido/utilidades/monto';
import { costearRuteoRevisionAccion } from '@/modulos/propuestas/acciones/costear-ruteo-revision';
import { editarRuteoItemAccion } from '@/modulos/propuestas/acciones/editar-ruteo-item';
import { guardarCostoRevisionAccion } from '@/modulos/propuestas/acciones/guardar-costo-revision';
import { eliminarCostoRevisionAccion } from '@/modulos/propuestas/acciones/eliminar-costo-revision';
import type { CatalogosPropuesta } from '@/modulos/propuestas/acciones/obtener-catalogos-propuesta';
import { calcularTotalesPropuesta } from '@/modulos/propuestas/servicios/calcular-totales-propuesta';
import {
  CATEGORIAS_COSTO,
  CATEGORIAS_COSTO_EDITABLES,
  type CategoriaCosto,
  type CostoRevisionPropuesta,
  type PermisosPropuesta,
  type PropuestaItem,
  type RevisionPropuesta,
  type RuteoItemPropuesta,
  type TotalesPropuesta,
} from '@/modulos/propuestas/tipos/indice';
import { ETIQUETA_CATEGORIA_COSTO } from '@/modulos/propuestas/utilidades/indice';
import { resolverGrupoEquipoDelProceso } from '@/modulos/propuestas/utilidades/ruteo-proceso';
import { diagnosticarConfiguracionRuteo } from '@/modulos/propuestas/utilidades/diagnostico-ruteo';
import {
  tieneErroresHoras,
  validarHorasRuteo,
  type ErroresHorasRuteo,
} from '@/modulos/propuestas/utilidades/horas-ruteo';
import type { FaltantesValidacionPropuesta } from '@/modulos/propuestas/utilidades/validacion-propuesta';
import { CLASE_CAMPO_FALTANTE, CLASE_MENSAJE_FALTANTE } from '@/modulos/rfq/utilidades/faltantes';
import { AvisoConfiguracionRuteo } from './aviso-configuracion-ruteo';
import { claveDetallePropuesta } from './claves-consulta';
import { PanelMaterialClientePropuesta } from './panel-material-cliente-propuesta';

/** Monto escrito en un campo de costo: 0 si está vacío, null si no es un monto válido. */
function montoDeTexto(texto: string): number | null {
  const limpio = texto.trim();
  return limpio === '' ? 0 : parsearMonto(limpio);
}

function camposVacios(): Record<CategoriaCosto, string> {
  return Object.fromEntries(
    CATEGORIAS_COSTO.map((categoria) => [categoria, '']),
  ) as Record<CategoriaCosto, string>;
}

type FilaRuteoBorrador = {
  procesoId: string;
  grupoEquipoId: string;
  grupoPlaneadoId: string;
  recursoId: string;
  setupHoras: string;
  runHoras: string;
};

/**
 * SII-B4.5/4.9/4.11: ruteo estimado por ítem y costeo por categoría de una
 * revisión DRAFT, con totales en vivo. Guardar el ruteo/costeo confirma los
 * flags "Requiere revisión".
 *
 * Obs. cliente 2026-10-13: al elegir el proceso se rellena el grupo de equipo
 * (el configurado o el que se llama igual); la máquina ya no se captura (la
 * tarifa sale del grupo); el grupo planeado ya no se captura en el ruteo: se
 * hereda del proceso para que Planeación lo siga recibiendo; y el costeo
 * interno solo pide Material y Otros, porque
 * máquina y mano de obra ya salen del ruteo costeado. Lo que falta para validar
 * (ruteo y costeo por proceso de cada ítem) se marca en rojo suave.
 */
export function PanelRuteoCosteo({
  revision,
  items,
  ruteo,
  costos,
  catalogos,
  cargandoCatalogos = false,
  reintentarCatalogos,
  avisoCatalogos,
  permisos,
  faltantes = null,
  utilidadObjetivoPorcentaje,
}: {
  revision: RevisionPropuesta;
  items: PropuestaItem[];
  ruteo: RuteoItemPropuesta[];
  costos: CostoRevisionPropuesta[];
  catalogos: CatalogosPropuesta | null;
  cargandoCatalogos?: boolean;
  reintentarCatalogos?: () => void;
  avisoCatalogos?: string | null;
  permisos: PermisosPropuesta;
  /** Lo que impide validar (solo en borrador); marca en rojo los ítems pendientes. */
  faltantes?: FaltantesValidacionPropuesta | null;
  /** Utilidad objetivo vigente (% sobre costo) de Configuración. */
  utilidadObjetivoPorcentaje: number;
}) {
  const queryClient = useQueryClient();
  const [ruteoBorrador, setRuteoBorrador] = useState<Record<string, FilaRuteoBorrador[] | undefined>>({});
  const [costosBorrador, setCostosBorrador] = useState<Record<CategoriaCosto, string> | null>(null);
  const [notasBorrador, setNotasBorrador] = useState<Record<CategoriaCosto, string> | null>(null);
  // '' = costeo general (filas heredadas sin ítem); si no, id del ítem costeado.
  const [itemCosto, setItemCosto] = useState('');
  const [mensaje, setMensaje] = useState<{ texto: string; tono: 'error' | 'exito' } | null>(null);
  /** Error del costeo, junto al botón para que el usuario no lo pase por alto. */
  const [errorCosto, setErrorCosto] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  // Aclaración cliente 2026-11-09: tiempos inválidos se marcan en rojo por campo.
  const [erroresHoras, setErroresHoras] = useState<Record<string, ErroresHorasRuteo>>({});
  // El estado de React se actualiza de forma asíncrona. Esta referencia evita
  // que dos clics muy rápidos disparen dos costeos antes de que el botón se
  // pinte como bloqueado.
  const costeandoRef = useRef(false);

  const esBorrador = revision.estado === 'DRAFT';
  const itemsRevision = useMemo(
    () => items.filter((item) => item.revisionId === revision.id),
    [items, revision.id],
  );
  const itemsActivos = useMemo(() => itemsRevision.filter((item) => item.activo), [itemsRevision]);

  /**
   * Sugerencia para el costeo del ítem seleccionado: el precio unitario vigente
   * del material tal como está en el catálogo. Solo se ofrece en DRAFT y a quien
   * puede editar el costo. No se convierte de moneda ni se escribe en la base:
   * el usuario la acepta o la cambia y se guarda con «Guardar costos».
   */
  const itemCostoSeleccionado = itemsRevision.find((item) => item.id === itemCosto) ?? null;
  const materialSugerencia = useMemo(() => {
    if (!esBorrador || !permisos.editarCosto || !itemCostoSeleccionado?.materialId) return null;
    const material = catalogos?.materiales.find(
      (opcion) => opcion.id === itemCostoSeleccionado.materialId,
    );
    return material?.costoVigente != null ? material : null;
  }, [esBorrador, permisos.editarCosto, itemCostoSeleccionado, catalogos]);

  const catalogoProcesos = catalogos?.procesos ?? [];

  /**
   * Obs. cliente 2026-10-13: las filas que nacen del RFQ traen el proceso pero no
   * el grupo de equipo. En un borrador editable el grupo (y el planeado) vacíos se
   * sugieren desde el proceso para no repetir el dato; solo se persiste al guardar.
   */
  function sugerenciaDeFila(fila: RuteoItemPropuesta): { grupoEquipoId: string; grupoPlaneadoId: string } {
    if (!esBorrador || !permisos.editarRuteo) return { grupoEquipoId: '', grupoPlaneadoId: '' };
    const proceso = catalogoProcesos.find((candidato) => candidato.id === fila.procesoId);
    if (!proceso) return { grupoEquipoId: '', grupoPlaneadoId: '' };
    return {
      grupoEquipoId: fila.grupoEquipoId
        ? ''
        : resolverGrupoEquipoDelProceso(proceso, catalogos?.gruposEquipo ?? []),
      grupoPlaneadoId: fila.grupoPlaneadoId ? '' : (proceso.grupoPlaneadoId ?? ''),
    };
  }

  function filasDe(itemId: string): FilaRuteoBorrador[] {
    const borrador = ruteoBorrador[itemId];
    if (borrador) return borrador;
    return ruteo
      .filter((fila) => fila.itemId === itemId)
      .sort((a, b) => a.secuencia - b.secuencia)
      .map((fila) => {
        const sugerida = sugerenciaDeFila(fila);
        return {
          procesoId: fila.procesoId,
          grupoEquipoId: fila.grupoEquipoId ?? sugerida.grupoEquipoId,
          grupoPlaneadoId: fila.grupoPlaneadoId ?? sugerida.grupoPlaneadoId,
          recursoId: fila.recursoId ?? '',
          setupHoras: String(fila.setupHoras),
          runHoras: String(fila.runHoras),
        };
      });
  }

  /** El ítem muestra datos (editados o sugeridos) que todavía no están en la base. */
  function ruteoSinGuardar(itemId: string): boolean {
    if (ruteoBorrador[itemId]) return true;
    return ruteo
      .filter((fila) => fila.itemId === itemId)
      .some((fila) => {
        const sugerida = sugerenciaDeFila(fila);
        return sugerida.grupoEquipoId !== '' || sugerida.grupoPlaneadoId !== '';
      });
  }

  const itemsPendientesDeGuardar = itemsActivos.filter((item) => {
    const tieneFilas = ruteo.some((fila) => fila.itemId === item.id);
    return !tieneFilas || ruteoSinGuardar(item.id);
  });
  const ruteoPendienteDeCostear = itemsActivos.some((item) =>
    ruteo.some((fila) => fila.itemId === item.id && fila.costeadoEn === null),
  );
  const puedeCostearRuteo =
    itemsActivos.length > 0 && itemsPendientesDeGuardar.length === 0 && ruteoPendienteDeCostear;

  function actualizarFilas(itemId: string, filas: FilaRuteoBorrador[]): void {
    setRuteoBorrador((actual) => ({ ...actual, [itemId]: filas }));
  }

  function claveHoras(itemId: string, indice: number): string {
    return `${itemId}-${indice}`;
  }

  function erroresDeFila(itemId: string, indice: number): ErroresHorasRuteo {
    return erroresHoras[claveHoras(itemId, indice)] ?? {};
  }

  function limpiarErrorHoras(
    itemId: string,
    indice: number,
    campo: keyof ErroresHorasRuteo,
  ): void {
    const clave = claveHoras(itemId, indice);
    setErroresHoras((actual) => {
      if (!actual[clave]?.[campo]) return actual;
      const copia = { ...actual[clave], [campo]: undefined };
      return { ...actual, [clave]: copia };
    });
  }

  function limpiarErroresItem(itemId: string): void {
    setErroresHoras((actual) =>
      Object.fromEntries(
        Object.entries(actual).filter(([clave]) => !clave.startsWith(`${itemId}-`)),
      ),
    );
  }

  // Aclaración cliente 2026-11-09: explicar qué configuración falta y dónde se
  // resuelve, antes de que el usuario intente costear y reciba un error.
  const filasVisibles = itemsRevision.flatMap((item) => filasDe(item.id));
  const pendientesConfiguracion = diagnosticarConfiguracionRuteo({
    catalogos,
    procesosUsados: [...new Set(filasVisibles.map((fila) => fila.procesoId))].filter(Boolean),
    gruposUsados: [...new Set(filasVisibles.map((fila) => fila.grupoEquipoId))].filter(Boolean),
    hayItemsActivos: itemsActivos.length > 0,
  });

  /** Obs. cliente 2026-10-12 (4b): el área configurada rotula el proceso. */
  const nombreArea = (codigo: string | null): string | null =>
    codigo
      ? (catalogos?.areasTrabajo.find((area) => area.codigo === codigo)?.nombre ?? null)
      : null;

  /**
   * Tarifa vigente de un renglón para el costo estimado en vivo: el override de
   * la máquina si está configurado; si no, la tarifa estándar del grupo (propia
   * o de Tarifas / TC) y, solo si no existe, la de respaldo con advertencia.
   * Solo llega con permiso de costo (los montos vienen en null para el resto).
   */
  function tarifaDeFila(
    fila: FilaRuteoBorrador,
  ): { tarifa: number; moneda: 'MXN' | 'USD'; origen: string; advertencia: boolean } | null {
    if (fila.recursoId) {
      const recurso = (catalogos?.recursos ?? []).find((item) => item.id === fila.recursoId);
      if (recurso?.tarifaHora != null && recurso.tarifaMoneda) {
        return {
          tarifa: recurso.tarifaHora,
          moneda: recurso.tarifaMoneda,
          origen: `Tarifa propia de la máquina «${recurso.nombre}»`,
          advertencia: false,
        };
      }
    }
    const grupo = (catalogos?.gruposEquipo ?? []).find((item) => item.id === fila.grupoEquipoId);
    if (grupo?.tarifaHora != null && grupo.tarifaMoneda) {
      return {
        tarifa: grupo.tarifaHora,
        moneda: grupo.tarifaMoneda,
        origen: grupo.advertenciaTarifa
          ? (grupo.origenTarifa ?? 'Tarifa de respaldo: el grupo no tiene tarifa estándar')
          : `Tarifa del grupo «${grupo.nombre}»`,
        advertencia: grupo.advertenciaTarifa === true,
      };
    }
    return null;
  }

  const costosGuardados = useMemo(
    () => costos.filter((fila) => fila.revisionId === revision.id),
    [costos, revision.id],
  );
  const filasDelCosteo = useMemo(
    () => costosGuardados.filter((fila) => (fila.itemId ?? '') === itemCosto),
    [costosGuardados, itemCosto],
  );

  /** Un costeo guardado agrupa las filas de Material y Otros de un mismo ítem. */
  const costeosGuardados = useMemo(() => {
    const grupos = new Map<string, { itemId: string; etiqueta: string; filas: CostoRevisionPropuesta[] }>();
    for (const fila of costosGuardados) {
      const clave = fila.itemId ?? '';
      const item = itemsRevision.find((candidato) => candidato.id === fila.itemId);
      if (!grupos.has(clave)) {
        grupos.set(clave, {
          itemId: clave,
          etiqueta: item ? `${item.codigo} · ${item.descripcion}` : 'General (sin ítem)',
          filas: [],
        });
      }
      grupos.get(clave)!.filas.push(fila);
    }
    return [...grupos.values()];
  }, [costosGuardados, itemsRevision]);

  const costosActuales = useMemo(() => {
    if (costosBorrador) return costosBorrador;
    const base = camposVacios();
    for (const costo of filasDelCosteo) base[costo.categoria] = String(costo.monto);
    return base;
  }, [costosBorrador, filasDelCosteo]);

  // Obs. cliente 2026-10-13: Material y Otros aceptan detalle libre además del monto.
  const notasActuales = useMemo(() => {
    if (notasBorrador) return notasBorrador;
    const base = camposVacios();
    for (const costo of filasDelCosteo) base[costo.categoria] = costo.nota ?? '';
    return base;
  }, [notasBorrador, filasDelCosteo]);

  function montoDe(categoria: CategoriaCosto): number | null {
    return montoDeTexto(costosActuales[categoria]);
  }

  /** Al cambiar de ítem se limpia la captura y se sugiere el costo del material. */
  function camposParaItem(itemId: string): Record<CategoriaCosto, string> {
    const campos = camposVacios();
    if (!esBorrador || !permisos.editarCosto) return campos;
    const item = itemsRevision.find((i) => i.id === itemId);
    if (!item?.materialId) return campos;
    const material = catalogos?.materiales.find((opcion) => opcion.id === item.materialId);
    if (material?.costoVigente == null) return campos;
    campos.material = String(
      Math.round(material.costoVigente * item.cantidad * 10_000) / 10_000,
    );
    return campos;
  }

  // C3.3: el ruteo costeado sustituye al costo manual de máquina y alimenta el
  // desglose «costo total estimado de fabricación» (tiempo por uso por proceso).
  const ruteoActivoCosteado = useMemo(() => {
    const idsActivos = new Set(
      itemsRevision.filter((item) => item.activo).map((item) => item.id),
    );
    return ruteo.filter(
      (fila) => idsActivos.has(fila.itemId) && fila.costeadoEn !== null,
    );
  }, [itemsRevision, ruteo]);

  /** Operaciones ya costeadas con tarifa de respaldo (advertencia visible). */
  const operacionesConRespaldo = useMemo(
    () => ruteoActivoCosteado.filter((fila) => fila.tarifaFuente === 'RESPALDO'),
    [ruteoActivoCosteado],
  );

  // Los totales siempre incluyen los costeos guardados. El costeo en edición se
  // sustituye temporalmente por lo que el usuario está escribiendo.
  const costosParaTotales = useMemo(() => {
    const base = Object.fromEntries(
      CATEGORIAS_COSTO.map((categoria) => [categoria, 0]),
    ) as Record<CategoriaCosto, number>;
    for (const fila of costosGuardados) base[fila.categoria] += fila.monto;
    for (const categoria of CATEGORIAS_COSTO_EDITABLES) {
      const texto = costosBorrador?.[categoria];
      if (texto === undefined || texto.trim() === '') continue;
      const guardadoDelItem = filasDelCosteo
        .filter((fila) => fila.categoria === categoria)
        .reduce((suma, fila) => suma + fila.monto, 0);
      base[categoria] = base[categoria] - guardadoDelItem + (montoDeTexto(texto) ?? 0);
    }
    return base;
  }, [costosGuardados, filasDelCosteo, costosBorrador]);

  // El material se muestra separado de los otros costos capturados a mano:
  // es un insumo por unidad, no una tarifa ni un gasto diverso.
  const costoMaterial = costosParaTotales.material ?? 0;

  const totales = useMemo(
    () =>
      calcularTotalesPropuesta({
        items: itemsRevision.map((item) => ({
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          esDescuento: item.esDescuento,
          activo: item.activo,
        })),
        costoTotal: CATEGORIAS_COSTO.reduce(
          (suma, categoria) => suma + costosParaTotales[categoria],
          0,
        ),
        costoManualMaquina: costosParaTotales.maquina,
        costoRuteo: ruteoActivoCosteado.reduce(
          (suma, fila) => suma + (fila.costoTotal ?? 0),
          0,
        ),
        ruteoCosteado: ruteoActivoCosteado.length > 0,
        ivaPorcentaje: revision.snapshotCabecera.ivaPorcentaje,
        utilidadObjetivoPorcentaje,
        moneda: revision.snapshotCabecera.moneda,
      }),
    [itemsRevision, costosParaTotales, ruteoActivoCosteado, revision.snapshotCabecera, utilidadObjetivoPorcentaje],
  );

  /** Categorías históricas ya sin captura que aún tienen monto: no se ocultan del total. */
  const categoriasRetiradasConMonto = CATEGORIAS_COSTO.filter(
    (categoria) =>
      !(CATEGORIAS_COSTO_EDITABLES as readonly CategoriaCosto[]).includes(categoria) &&
      costosParaTotales[categoria] > 0,
  );

  async function guardarRuteo(item: PropuestaItem): Promise<void> {
    const filas = filasDe(item.id);
    if (filas.some((fila) => fila.procesoId === '')) {
      setMensaje({ texto: 'Cada fila de ruteo requiere un proceso.', tono: 'error' });
      return;
    }
    if (filas.some((fila) => fila.grupoEquipoId === '')) {
      setMensaje({
        texto:
          'Cada fila de ruteo requiere un grupo de equipo: es el que define la tarifa estándar del proceso.',
        tono: 'error',
      });
      return;
    }

    // Aclaración cliente 2026-11-09: una operación con 0 horas produce costo
    // cero. Se marca el campo exacto antes de enviar nada al servidor.
    const erroresFila: Record<string, ErroresHorasRuteo> = {};
    filas.forEach((fila, indice) => {
      const delFila = validarHorasRuteo(fila.setupHoras, fila.runHoras);
      if (tieneErroresHoras(delFila)) {
        erroresFila[claveHoras(item.id, indice)] = delFila;
      }
    });
    if (Object.keys(erroresFila).length > 0) {
      setErroresHoras((actual) => ({ ...actual, ...erroresFila }));
      const numeroFila = filas.findIndex((_, indice) =>
        Boolean(erroresFila[claveHoras(item.id, indice)]),
      );
      setMensaje({
        texto: `Revisa los tiempos marcados en rojo de ${item.codigo}${
          numeroFila >= 0 ? `, fila ${numeroFila + 1}` : ''
        }: la operación debe sumar más de 0 horas.`,
        tono: 'error',
      });
      return;
    }

    setGuardando(`ruteo-${item.id}`);
    setMensaje(null);
    try {
      const respuesta = await editarRuteoItemAccion({
        itemId: item.id,
        actualizadoEn: revision.actualizadoEn,
        filas: filas.map((fila) => ({
          procesoId: fila.procesoId,
          grupoEquipoId: fila.grupoEquipoId,
          grupoPlaneadoId: fila.grupoPlaneadoId || null,
          recursoId: fila.recursoId || null,
          setupHoras: Number(fila.setupHoras) || 0,
          runHoras: Number(fila.runHoras) || 0,
        })),
      });
      if (!respuesta.exito) {
        setMensaje({ texto: respuesta.error, tono: 'error' });
        return;
      }
      limpiarErroresItem(item.id);
      // Primero se refresca la caché y solo después se suelta el borrador: si se
      // limpia antes, las filas caen al dato viejo y el usuario ve parpadear la tabla.
      await queryClient.invalidateQueries({ queryKey: claveDetallePropuesta(revision.propuestaId) });
      setRuteoBorrador((actual) => ({ ...actual, [item.id]: undefined }));
      setMensaje({ texto: `Ruteo de ${item.codigo} guardado correctamente.`, tono: 'exito' });
    } finally {
      setGuardando(null);
    }
  }

  function limpiarBorradorCosto(): void {
    setCostosBorrador(camposVacios());
    setNotasBorrador(camposVacios());
    setItemCosto('');
  }

  async function guardarCostos(): Promise<void> {
    const invalidas = CATEGORIAS_COSTO_EDITABLES.filter((categoria) => montoDe(categoria) === null);
    if (invalidas.length > 0) {
      setErrorCosto(
        `Revisa el monto de ${invalidas.map((categoria) => ETIQUETA_CATEGORIA_COSTO[categoria]).join(', ')}: escribe un número, por ejemplo 1250.50.`,
      );
      return;
    }
    const filas = CATEGORIAS_COSTO_EDITABLES.filter(
      (categoria) => costosActuales[categoria].trim() !== '',
    ).map((categoria) => {
      const nota = notasActuales[categoria].trim();
      return {
        categoria,
        monto: montoDe(categoria) ?? 0,
        ...(nota !== '' ? { nota } : {}),
      };
    });
    if (filas.length === 0) {
      setErrorCosto('Captura al menos un monto para guardar el costeo.');
      return;
    }
    setGuardando('costos');
    setMensaje(null);
    setErrorCosto(null);
    try {
      const respuesta = await guardarCostoRevisionAccion({
        revisionId: revision.id,
        itemId: itemCosto === '' ? null : itemCosto,
        actualizadoEn: revision.actualizadoEn,
        costos: filas,
      });
      if (!respuesta.exito) {
        setErrorCosto(respuesta.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: claveDetallePropuesta(revision.propuestaId) });
      // Los campos quedan listos para capturar el costeo del siguiente ítem.
      limpiarBorradorCosto();
      setErrorCosto(null);
      setMensaje({ texto: 'Costos guardados correctamente.', tono: 'exito' });
    } finally {
      setGuardando(null);
    }
  }

  function editarCostoGuardado(itemId: string): void {
    const filas = costosGuardados.filter((fila) => (fila.itemId ?? '') === itemId);
    const montos = camposVacios();
    const notas = camposVacios();
    for (const fila of filas) {
      montos[fila.categoria] = String(fila.monto);
      notas[fila.categoria] = fila.nota ?? '';
    }
    setCostosBorrador(montos);
    setNotasBorrador(notas);
    setItemCosto(itemId);
    setMensaje({ texto: 'Costeo cargado para editar. Guárdalo para aplicar los cambios.', tono: 'exito' });
  }

  async function eliminarCostoGuardado(itemId: string): Promise<void> {
    setGuardando(`eliminar-${itemId}`);
    setMensaje(null);
    const respuesta = await eliminarCostoRevisionAccion({
      revisionId: revision.id,
      itemId: itemId === '' ? null : itemId,
      actualizadoEn: revision.actualizadoEn,
    });
    setGuardando(null);
    if (!respuesta.exito) {
      setMensaje({ texto: respuesta.error, tono: 'error' });
      return;
    }
    if (itemCosto === itemId) limpiarBorradorCosto();
    await queryClient.invalidateQueries({ queryKey: claveDetallePropuesta(revision.propuestaId) });
    setMensaje({ texto: 'Costeo eliminado.', tono: 'exito' });
  }

  /** Costea solo ruteos ya confirmados, para que sea evidente qué se persiste. */
  async function costearRuteo(): Promise<void> {
    if (costeandoRef.current || !puedeCostearRuteo) return;
    costeandoRef.current = true;
    setGuardando('ruteo-costeo');
    setMensaje(null);
    try {
      const respuesta = await costearRuteoRevisionAccion({ revisionId: revision.id });
      if (!respuesta.exito) {
        setMensaje({ texto: respuesta.error, tono: 'error' });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: claveDetallePropuesta(revision.propuestaId) });
      setMensaje({
        texto: `Ruteo costeado correctamente: ${respuesta.datos?.renglones ?? 0} renglón(es).`,
        tono: 'exito',
      });
    } catch {
      setMensaje({
        texto: 'No se pudo costear el ruteo. Revisa la conexión e inténtalo de nuevo.',
        tono: 'error',
      });
    } finally {
      costeandoRef.current = false;
      setGuardando(null);
    }
  }

  return (
    <section className="flex flex-col gap-4" data-testid="panel-ruteo-costeo">
      <div
        className="grid gap-2 rounded-lg border border-borde bg-superficie-2 p-3 text-sm sm:grid-cols-4"
        data-testid="resumen-importes-propuesta"
      >
        <Resumen etiqueta="Subtotal de venta" valor={formatearMoneda(totales.subtotal, totales.moneda)} />
        <Resumen etiqueta={`IVA (${totales.ivaPorcentaje}%)`} valor={formatearMoneda(totales.iva, totales.moneda)} />
        <Resumen etiqueta="Total cliente" valor={formatearMoneda(totales.total, totales.moneda)} />
        <Resumen etiqueta="Costo estimado total" valor={formatearMoneda(totales.costoTotal, totales.moneda)} />
      </div>

      {catalogos === null || catalogos.errorRuteo ? (
        cargandoCatalogos ? (
          <p role="status" className="text-sm">Cargando procesos, equipos y tarifas…</p>
        ) : (
          <div role="alert" className="rounded-lg bg-advertencia-suave p-3 text-sm text-advertencia-texto">
            <p>{catalogos?.errorRuteo ?? avisoCatalogos ?? 'No se pudieron cargar los procesos, equipos y tarifas.'}</p>
            {reintentarCatalogos && (
              <Button type="button" tamano="sm" onClick={reintentarCatalogos}>Volver a cargar</Button>
            )}
          </div>
        )
      ) : (
        <AvisoConfiguracionRuteo pendientes={pendientesConfiguracion} />
      )}

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-texto-primario">Ruteo estimado</h3>
        {itemsRevision.map((item) => {
          const filas = filasDe(item.id);
          const requiereRevisionItem = ruteo.some(
            (fila) => fila.itemId === item.id && fila.requiereRevision,
          );
          const sinRuteoItem = faltantes?.itemsSinRuteo.includes(item.codigo) === true;
          const sinCostearItem =
            filas.length > 0 &&
            !ruteoSinGuardar(item.id) &&
            faltantes?.itemsSinCostear.includes(item.codigo) === true;
          const ruteoCompleto =
            filas.length > 0 && !ruteoSinGuardar(item.id) && !sinCostearItem && !requiereRevisionItem;
          const sinTarifaEnItem =
            catalogos !== null && !catalogos.errorRuteo &&
            permisos.editarCosto &&
            filas.some((fila) => fila.grupoEquipoId !== '' && tarifaDeFila(fila) === null);
          return (
            <div
              key={item.id}
              data-faltante={sinRuteoItem || sinCostearItem ? 'si' : 'no'}
              className={`flex flex-col gap-2 rounded-lg border p-3 ${
                sinRuteoItem || sinCostearItem ? 'border-peligro/50' : 'border-borde'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono text-xs">{item.codigo}</span>
                <span className="font-medium">{item.descripcion}</span>
                {requiereRevisionItem && (
                  <span className="rounded-full bg-advertencia-suave px-2 py-0.5 text-xs text-advertencia-texto">
                    Requiere revisión
                  </span>
                )}
                {ruteoCompleto ? (
                  <span
                    className="rounded-full bg-exito-suave px-2 py-0.5 text-xs font-medium text-exito-texto"
                    data-testid={`ruteo-guardado-${item.codigo}`}
                  >
                    {faltantes === null ? 'Ruteo guardado' : 'Ruteo guardado y costeado'}
                  </span>
                ) : filas.length > 0 && !ruteoSinGuardar(item.id) && !requiereRevisionItem ? (
                  <span
                    className="rounded-full bg-advertencia-suave px-2 py-0.5 text-xs font-medium text-advertencia-texto"
                    data-testid={`ruteo-guardado-${item.codigo}`}
                  >
                    Ruteo guardado · falta costear
                  </span>
                ) : null}
              </div>

              {filas.length === 0 && (
                <p className="text-xs text-texto-secundario">Sin ruteo capturado.</p>
              )}
              {sinRuteoItem && (
                <p data-testid={`faltante-ruteo-${item.codigo}`} className={CLASE_MENSAJE_FALTANTE}>
                  Agrega al menos un proceso al ruteo de {item.codigo} y guarda el ruteo.
                </p>
              )}
              {ruteoSinGuardar(item.id) && esBorrador && permisos.editarRuteo && (
                <p
                  data-testid={`ruteo-sin-guardar-${item.codigo}`}
                  className="text-xs font-medium text-advertencia-texto"
                >
                  Cambios sin guardar en el ruteo de {item.codigo}: pulsa «Guardar ruteo» para habilitar
                  el costeo.
                </p>
              )}
              {sinCostearItem && (
                <div
                  data-testid={`faltante-costeo-${item.codigo}`}
                  className="flex flex-col gap-1"
                >
                  <p className="text-xs font-medium text-peligro-texto">
                    Falta costear el ruteo de {item.codigo}: pulsa «Costear ruteo» para calcular el
                    costo con los tiempos y la tarifa capturados.
                  </p>
                  {sinTarifaEnItem && (
                    <p className="text-xs text-texto-secundario">
                      Si el botón no te deja continuar, revisa que la tarifa del grupo esté
                      configurada:{' '}
                      <Link
                        href="/configuracion?pestana=tarifas"
                        className="font-semibold text-acento underline-offset-2 hover:underline"
                      >
                        Abrir Tarifas y costos
                      </Link>
                    </p>
                  )}
                </div>
              )}

              {filas.map((fila, indice) => {
                const tarifa = permisos.editarCosto ? tarifaDeFila(fila) : null;
                const horasFila = (Number(fila.setupHoras) || 0) + (Number(fila.runHoras) || 0);
                const procesoFila = catalogoProcesos.find((proceso) => proceso.id === fila.procesoId);
                const areaFila = procesoFila ? nombreArea(procesoFila.areaTrabajoCodigo) : null;
                const grupoFila = fila.grupoEquipoId
                  ? (catalogos?.gruposEquipo ?? []).find((grupo) => grupo.id === fila.grupoEquipoId)
                  : null;
                return (
                <div key={indice} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-texto-secundario">Proceso</span>
                    <Select
                      value={fila.procesoId}
                      onChange={(evento) => {
                        const procesoId = evento.target.value;
                        const proceso = catalogoProcesos.find((item) => item.id === procesoId);
                        const copia = [...filas];
                        // Obs. cliente 4b + 2026-10-13: el grupo de equipo se rellena
                        // solo (el configurado en el proceso o el que se llama igual);
                        // el usuario puede ajustarlo después.
                        copia[indice] = {
                          ...fila,
                          procesoId,
                          grupoEquipoId: proceso
                            ? resolverGrupoEquipoDelProceso(proceso, catalogos?.gruposEquipo ?? [])
                            : '',
                          grupoPlaneadoId: proceso?.grupoPlaneadoId ?? '',
                          recursoId: '',
                        };
                        actualizarFilas(item.id, copia);
                      }}
                      disabled={!esBorrador || !permisos.editarRuteo}
                      aria-label={`Proceso ${item.codigo} fila ${indice + 1}`}
                    >
                      <option value="">Proceso…</option>
                      {catalogoProcesos.map((proceso) => {
                        const area = nombreArea(proceso.areaTrabajoCodigo);
                        return (
                          <option key={proceso.id} value={proceso.id}>
                            {area ? `${proceso.nombre} · ${area}` : proceso.nombre}
                          </option>
                        );
                      })}
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-texto-secundario">Grupo de equipo</span>
                    <Select
                      value={fila.grupoEquipoId}
                      onChange={(evento) => {
                        const copia = [...filas];
                        copia[indice] = { ...fila, grupoEquipoId: evento.target.value, recursoId: '' };
                        actualizarFilas(item.id, copia);
                      }}
                      disabled={!esBorrador || !permisos.editarRuteo}
                      aria-label={`Grupo de equipo ${item.codigo} fila ${indice + 1}`}
                    >
                      <option value="">Equipo…</option>
                      {(catalogos?.gruposEquipo ?? []).map((grupo) => (
                        <option key={grupo.id} value={grupo.id}>
                          {grupo.advertenciaTarifa
                            ? `${grupo.nombre} (usará respaldo)`
                            : grupo.sinTarifa
                              ? `${grupo.nombre} (sin tarifa)`
                              : grupo.nombre}
                        </option>
                      ))}
                    </Select>
                    <span
                      className="text-[10px] leading-tight text-texto-tenue"
                      data-testid={`ayuda-equipo-ruteo-${item.codigo}-${indice + 1}`}
                    >
                      {grupoFila
                        ? grupoFila.advertenciaTarifa
                          ? `Sin tarifa estándar: el costeo usará la tarifa de respaldo y quedará marcado con advertencia.`
                          : `Planeación usará ${grupoFila.nombre}${areaFila ? ` (área ${areaFila})` : ''} para elegir la máquina.`
                        : procesoFila
                          ? 'Este proceso no tiene grupo de equipo. Configúralo en Catálogos → Procesos o elígelo aquí.'
                          : 'Elige un proceso para heredar su grupo de equipo.'}
                    </span>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-texto-secundario">Preparación (h)</span>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={fila.setupHoras}
                      onChange={(evento) => {
                        const copia = [...filas];
                        copia[indice] = { ...fila, setupHoras: evento.target.value };
                        actualizarFilas(item.id, copia);
                        limpiarErrorHoras(item.id, indice, 'preparacion');
                      }}
                      disabled={!esBorrador || !permisos.editarRuteo}
                      aria-label={`Setup horas ${item.codigo} fila ${indice + 1}`}
                      aria-invalid={Boolean(erroresDeFila(item.id, indice).preparacion)}
                      aria-describedby={
                        erroresDeFila(item.id, indice).preparacion
                          ? `setup-horas-error-${item.codigo}-${indice + 1}`
                          : undefined
                      }
                      className={
                        erroresDeFila(item.id, indice).preparacion
                          ? CLASE_CAMPO_FALTANTE
                          : undefined
                      }
                    />
                    {erroresDeFila(item.id, indice).preparacion && (
                      <span
                        id={`setup-horas-error-${item.codigo}-${indice + 1}`}
                        className={CLASE_MENSAJE_FALTANTE}
                      >
                        {erroresDeFila(item.id, indice).preparacion}
                      </span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-texto-secundario">Operación (h)</span>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={fila.runHoras}
                      onChange={(evento) => {
                        const copia = [...filas];
                        copia[indice] = { ...fila, runHoras: evento.target.value };
                        actualizarFilas(item.id, copia);
                        limpiarErrorHoras(item.id, indice, 'operacion');
                      }}
                      disabled={!esBorrador || !permisos.editarRuteo}
                      aria-label={`Run horas ${item.codigo} fila ${indice + 1}`}
                      aria-invalid={Boolean(erroresDeFila(item.id, indice).operacion)}
                      aria-describedby={
                        erroresDeFila(item.id, indice).operacion
                          ? `run-horas-error-${item.codigo}-${indice + 1}`
                          : undefined
                      }
                      className={
                        erroresDeFila(item.id, indice).operacion
                          ? CLASE_CAMPO_FALTANTE
                          : undefined
                      }
                    />
                    {erroresDeFila(item.id, indice).operacion && (
                      <span
                        id={`run-horas-error-${item.codigo}-${indice + 1}`}
                        className={CLASE_MENSAJE_FALTANTE}
                      >
                        {erroresDeFila(item.id, indice).operacion}
                      </span>
                    )}
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-texto-secundario">Total (h)</span>
                    <div className="flex h-9 items-center gap-1">
                      <span className="text-sm tabular-nums text-texto-secundario">
                        {formatearNumero(horasFila)} h
                      </span>
                      {esBorrador && permisos.editarRuteo && (
                        <Button
                          variante="fantasma"
                          tamano="sm"
                          aria-label={`Quitar fila ${indice + 1} de ${item.codigo}`}
                          onClick={() =>
                            actualizarFilas(
                              item.id,
                              filas.filter((_, posicion) => posicion !== indice),
                            )
                          }
                        >
                          ×
                        </Button>
                      )}
                    </div>
                  </div>
                  {permisos.editarCosto && (
                    // Aclaración cliente 2026-11-06: el origen de la tarifa debe
                    // ser visible por operación, con advertencia si es respaldo.
                    <div
                      className="flex flex-col gap-1"
                      data-testid={`origen-tarifa-${item.codigo}-${indice + 1}`}
                    >
                      <span className="text-xs text-texto-secundario">Tarifa / Origen</span>
                      {tarifa === null ? (
                        <span className="flex min-h-9 flex-col justify-center gap-0.5 text-xs text-texto-secundario">
                          <span>Sin tarifa</span>
                          <Link
                            href="/configuracion?pestana=tarifas"
                            className="w-fit font-semibold text-acento underline-offset-2 hover:underline"
                          >
                            Configurar tarifa
                          </Link>
                        </span>
                      ) : (
                        <span className="flex min-h-9 flex-col justify-center gap-0.5 leading-tight">
                          <span className="text-sm tabular-nums">
                            {formatearMoneda(tarifa.tarifa, tarifa.moneda)}/h
                            {tarifa.moneda !== revision.snapshotCabecera.moneda
                              ? ' · otra moneda'
                              : ''}
                          </span>
                          {tarifa.advertencia ? (
                            <Badge variante="alerta">Advertencia: tarifa de respaldo</Badge>
                          ) : null}
                          <span
                            className={
                              tarifa.advertencia
                                ? 'text-[11px] text-advertencia-texto'
                                : 'text-[11px] text-texto-secundario'
                            }
                          >
                            {tarifa.origen}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                  {permisos.editarCosto && (
                    // Obs. cliente 2026-10-12 (4b): costo estimado en vivo al
                    // capturar horas, con la tarifa del grupo o de la máquina.
                    <div
                      className="flex flex-col gap-1"
                      data-testid={`costo-estimado-${item.codigo}-${indice + 1}`}
                    >
                      <span className="text-xs text-texto-secundario">Costo estimado</span>
                      {tarifa === null ? (
                        <span className="flex min-h-9 flex-col justify-center gap-0.5 text-xs leading-tight text-advertencia-texto">
                          <span>Sin tarifa configurada</span>
                          <span className="text-texto-secundario">
                            {fila.grupoEquipoId
                              ? `El grupo${grupoFila ? ` «${grupoFila.nombre}»` : ''} no tiene tarifa propia ni estación vinculada. Configúrala en Tarifas y costos → Tarifario del ruteo.`
                              : 'Elige el grupo de equipo; su tarifa viene del tarifario de Tarifas y costos.'}
                          </span>
                          <Link
                            href="/configuracion?pestana=tarifas"
                            className="w-fit font-semibold text-acento underline-offset-2 hover:underline"
                          >
                            Abrir Tarifas y costos
                          </Link>
                        </span>
                      ) : (
                        <span className="flex h-9 items-center text-sm tabular-nums">
                          {formatearMoneda(horasFila * tarifa.tarifa, tarifa.moneda)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                );
              })}

              {esBorrador && permisos.editarRuteo && (
                <div className="flex items-center gap-2">
                  <Button
                    variante="contorno"
                    tamano="sm"
                    onClick={() =>
                      actualizarFilas(item.id, [
                        ...filas,
                        {
                          procesoId: '',
                          grupoEquipoId: '',
                          grupoPlaneadoId: '',
                          recursoId: '',
                          setupHoras: '0',
                          runHoras: '0',
                        },
                      ])
                    }
                  >
                    Agregar fila
                  </Button>
                  <Button
                    tamano="sm"
                    onClick={() => void guardarRuteo(item)}
                    disabled={guardando === `ruteo-${item.id}`}
                  >
                    {guardando === `ruteo-${item.id}` ? '…' : 'Guardar ruteo'}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2" data-testid="costeo-ruteo">
          <p className="text-sm text-texto-secundario">
            Costo del ruteo: {formatearMoneda(totales.costoRuteo, totales.moneda)}
            {totales.costoRuteo > 0
              ? ' · sustituye al costo de máquina capturado a mano en la propuesta (no al costo de material)'
              : ' · sin costear'}
          </p>
          {esBorrador && permisos.editarCosto && (
            <Button
              tamano="sm"
              variante={puedeCostearRuteo ? 'primario' : 'contorno'}
              onClick={() => void costearRuteo()}
              disabled={guardando === 'ruteo-costeo' || !puedeCostearRuteo}
              title={
                !puedeCostearRuteo
                  ? itemsPendientesDeGuardar.length > 0
                    ? 'Guarda el ruteo de todos los ítems antes de costear.'
                    : 'El ruteo ya está costeado. Edita y guarda un ítem para volver a costearlo.'
                  : undefined
              }
            >
              {guardando === 'ruteo-costeo' ? 'Costeando…' : 'Costear ruteo'}
            </Button>
          )}
        </div>
        {itemsPendientesDeGuardar.length > 0 && esBorrador && permisos.editarCosto && (
          <p className="text-xs text-advertencia-texto" data-testid="aviso-ruteos-por-guardar">
            Guarda el ruteo de {itemsPendientesDeGuardar.map((item) => item.codigo).join(', ')} para
            habilitar el costeo.
          </p>
        )}
        {esBorrador &&
          permisos.editarCosto &&
          !puedeCostearRuteo &&
          itemsPendientesDeGuardar.length === 0 && (
            <p
              className="text-xs text-texto-secundario"
              data-testid="motivo-costeo-deshabilitado"
            >
              El ruteo ya está costeado. Si cambias horas o tarifa, guarda el ruteo otra vez para
              volver a costearlo.
            </p>
          )}
        {operacionesConRespaldo.length > 0 && (
          <p
            role="alert"
            className="rounded-md border border-advertencia/40 bg-advertencia-suave px-3 py-2 text-xs font-medium text-advertencia-texto"
            data-testid="aviso-tarifa-respaldo"
          >
            Advertencia: {operacionesConRespaldo.length === 1
              ? 'hay 1 operación costeada'
              : `hay ${operacionesConRespaldo.length} operaciones costeadas`}{' '}
            con tarifa de respaldo porque su grupo de equipo no tiene tarifa estándar. Revisa
            Configuración → Tarifas y costos antes de enviar la propuesta.
          </p>
        )}
        <SeccionDesplegable
          titulo="Costeo interno"
          descripcion="Material, otros costos y su detalle"
          dataTestId="seccion-costeo-interno"
          dataTestIdBoton="alternar-costeo-interno"
        >
        <div className="flex flex-col gap-1 text-sm sm:max-w-md">
          <label htmlFor="item-costo" className="font-medium">Ítem del costeo</label>
          <Select
            id="item-costo"
            data-testid="item-costo"
            aria-label="Ítem del costeo"
            value={itemCosto}
            onChange={(evento) => {
              setItemCosto(evento.target.value);
              setCostosBorrador(camposParaItem(evento.target.value));
              setNotasBorrador(camposVacios());
            }}
            disabled={!esBorrador || !permisos.editarCosto}
          >
            <option value="">General (sin ítem)</option>
            {itemsActivos.map((item) => (
              <option key={item.id} value={item.id}>
                {item.codigo} · {item.descripcion}
              </option>
            ))}
          </Select>
          <p className="text-xs text-texto-secundario">
            Guarda un costeo por ítem. Los campos se limpian para capturar el siguiente.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {CATEGORIAS_COSTO_EDITABLES.map((categoria) => {
            const etiqueta = ETIQUETA_CATEGORIA_COSTO[categoria];
            const montoInvalido = montoDe(categoria) === null;
            return (
              <div key={categoria} className="flex flex-col gap-1 text-sm">
                <label htmlFor={`costo-${categoria}`} className="font-medium">
                  {etiqueta}
                </label>
                <Input
                  id={`costo-${categoria}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={costosActuales[categoria]}
                  onChange={(evento) =>
                    setCostosBorrador({ ...costosActuales, [categoria]: evento.target.value })
                  }
                  disabled={!esBorrador || !permisos.editarCosto}
                  aria-label={`Costo ${etiqueta}`}
                  aria-invalid={montoInvalido}
                  aria-describedby={montoInvalido ? `costo-${categoria}-error` : undefined}
                  className={montoInvalido ? CLASE_CAMPO_FALTANTE : undefined}
                />
                {montoInvalido && (
                  <span id={`costo-${categoria}-error`} className={CLASE_MENSAJE_FALTANTE}>
                    Escribe un monto válido, por ejemplo 1250.50.
                  </span>
                )}
                <Input
                  type="text"
                  maxLength={500}
                  autoComplete="off"
                  placeholder="Detalle (opcional)"
                  value={notasActuales[categoria]}
                  onChange={(evento) =>
                    setNotasBorrador({ ...notasActuales, [categoria]: evento.target.value })
                  }
                  disabled={!esBorrador || !permisos.editarCosto}
                  aria-label={`Detalle de ${etiqueta}`}
                />
                {categoria === 'material' && materialSugerencia ? (
                  <div className="flex flex-col gap-1" data-testid="sugerencia-costo-material">
                    <span className="text-[11px] text-texto-secundario">
                      Costo vigente de {materialSugerencia.codigo}:{' '}
                      {formatearMoneda(
                        materialSugerencia.costoVigente!,
                        materialSugerencia.monedaCosto ?? 'MXN',
                      )}
                      {materialSugerencia.fechaVigenciaCosto
                        ? ` · vigente desde ${materialSugerencia.fechaVigenciaCosto}`
                        : ''}
                      . Puedes cambiarlo; no se guarda hasta que guardes los costos.
                    </span>
                    <button
                      type="button"
                      className="self-start text-xs text-texto-secundario underline"
                      onClick={() =>
                        setCostosBorrador({
                          ...costosActuales,
                          material: String(
                            Math.round(
                              materialSugerencia.costoVigente! * (itemCostoSeleccionado?.cantidad ?? 1) * 10_000,
                            ) / 10_000,
                          ),
                        })
                      }
                    >
                      Usar costo vigente del material
                    </button>
                    {materialSugerencia.monedaCosto &&
                    materialSugerencia.monedaCosto !== revision.snapshotCabecera.moneda ? (
                      <span
                        role="status"
                        data-testid="aviso-moneda-costo-material"
                        className="text-[11px] text-advertencia-texto"
                      >
                        El material está en {materialSugerencia.monedaCosto} y la cotización en{' '}
                        {revision.snapshotCabecera.moneda}. El monto se captura tal cual, sin
                        conversión automática. Ajusta el valor si la cotización debe expresarse en
                        otra moneda.
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        {categoriasRetiradasConMonto.length > 0 && (
          <p data-testid="costos-categorias-retiradas" className="text-xs text-texto-secundario">
            Costos de categorías que ya no se capturan (se conservan en el total):{' '}
            {categoriasRetiradasConMonto
              .map(
                (categoria) =>
                  `${ETIQUETA_CATEGORIA_COSTO[categoria]} ${formatearMoneda(costosParaTotales[categoria], totales.moneda)}`,
              )
              .join(' · ')}
            .
          </p>
        )}
        {esBorrador && permisos.editarCosto && (
          <div>
            <Button tamano="sm" onClick={() => void guardarCostos()} disabled={guardando === 'costos'}>
              {guardando === 'costos' ? 'Guardando…' : 'Guardar costos'}
            </Button>
            {errorCosto ? (
              <p role="alert" data-testid="error-costo-inline" className="mt-2 text-xs text-peligro-texto">
                {errorCosto}
              </p>
            ) : null}
          </div>
        )}
        {costeosGuardados.length > 0 && (
          <section data-testid="lista-costos-guardados" className="rounded-lg border border-borde bg-superficie-2 p-3">
            <h4 className="text-sm font-semibold text-texto-primario">Costeos guardados</h4>
            <ul className="mt-2 flex flex-col gap-2">
              {costeosGuardados.map((grupo) => {
                const clave = grupo.itemId === '' ? 'general' : grupo.itemId;
                const material = grupo.filas.find((fila) => fila.categoria === 'material');
                const otros = grupo.filas.find((fila) => fila.categoria === 'gastos_directos');
                return (
                  <li
                    key={clave}
                    data-testid={`costo-guardado-${clave}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-borde bg-superficie px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-texto-primario">{grupo.etiqueta}</span>
                      <span className="text-xs text-texto-secundario">
                        Material {formatearMoneda(material?.monto ?? 0, totales.moneda)}
                        {' · '}
                        Otros {formatearMoneda(otros?.monto ?? 0, totales.moneda)}
                      </span>
                    </div>
                    {esBorrador && permisos.editarCosto ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          tamano="sm"
                          variante="contorno"
                          data-testid={`editar-costo-${clave}`}
                          onClick={() => editarCostoGuardado(grupo.itemId)}
                        >
                          Editar
                        </Button>
                        <Button
                          type="button"
                          tamano="sm"
                          variante="destructivo"
                          data-testid={`eliminar-costo-${clave}`}
                          disabled={guardando === `eliminar-${clave}`}
                          onClick={() => void eliminarCostoGuardado(grupo.itemId)}
                        >
                          {guardando === `eliminar-${clave}` ? 'Eliminando…' : 'Eliminar'}
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {!permisos.editarCosto && (
          <p className="text-xs text-texto-secundario">
            El costo interno solo lo edita Management/Admin.
          </p>
        )}
        </SeccionDesplegable>
      </div>

      <DesgloseFabricacion
        filas={ruteoActivoCosteado}
        items={itemsRevision}
        catalogos={catalogos}
        totales={totales}
        costoMaterial={costoMaterial}
      />

      <PanelMaterialClientePropuesta
        revision={revision}
        items={itemsActivos}
        materiales={catalogos?.materiales ?? []}
        puedeEditar={esBorrador && permisos.editarRuteo}
      />

      {mensaje && (
        <p
          role={mensaje.tono === 'error' ? 'alert' : 'status'}
          className={`text-sm font-medium ${
            mensaje.tono === 'error' ? 'text-peligro-texto' : 'text-exito-texto'
          }`}
        >
          {mensaje.texto}
        </p>
      )}
    </section>
  );
}

function Resumen({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-texto-secundario">{etiqueta}</span>
      <span className="font-medium tabular-nums">{valor}</span>
    </div>
  );
}

/**
 * C3.3 / observación del cliente: «Costo total estimado de fabricación» debajo
 * del Costeo interno. Deriva el tiempo por uso de cada proceso (preparación +
 * operación × tarifa congelada) para saber el costo por proceso y el total
 * estimado, sin duplicar el costeo manual.
 */
function DesgloseFabricacion({
  filas,
  items,
  catalogos,
  totales,
  costoMaterial,
}: {
  filas: RuteoItemPropuesta[];
  items: PropuestaItem[];
  catalogos: CatalogosPropuesta | null;
  totales: TotalesPropuesta;
  costoMaterial: number;
}) {
  const nombreProceso = (procesoId: string): string =>
    catalogos?.procesos.find((proceso) => proceso.id === procesoId)?.nombre ?? 'Proceso';
  const nombreGrupo = (grupoId: string | null): string | null =>
    grupoId ? (catalogos?.gruposEquipo.find((grupo) => grupo.id === grupoId)?.nombre ?? null) : null;
  const nombreRecurso = (recursoId: string | null): string | null =>
    recursoId ? (catalogos?.recursos.find((recurso) => recurso.id === recursoId)?.nombre ?? null) : null;
  const filasPorItem = items
    .map((item) => ({ item, filas: filas.filter((fila) => fila.itemId === item.id) }))
    .filter(({ filas: filasItem }) => filasItem.length > 0);

  return (
    <div className="flex flex-col gap-2" data-testid="costeo-fabricacion">
      <h3 className="text-sm font-semibold text-texto-primario">
        Costo total estimado de fabricación
      </h3>
      <p className="text-xs text-texto-secundario">
        Este desglose muestra los procesos de cada partida; no agrega ítems comerciales. El PDF
        de la propuesta solo incluye las partidas activas, una vez cada una.
      </p>
      <p className="text-xs text-texto-secundario">
        Regla V1: tarifa propia de la máquina → tarifa estándar del grupo de equipo
        (definida en Tarifas / TC) → tarifa de respaldo, siempre señalada. Cada operación
        muestra el origen de la tarifa que realmente usó.
      </p>
      {filas.length === 0 && (
        <p className="text-xs text-texto-secundario">
          Sin ruteo costeado todavía. Pulsa «Costear ruteo» para ver el tiempo por uso y el costo
          de cada proceso.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-borde">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-superficie-2 text-xs text-texto-secundario">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Ítem</th>
              <th scope="col" className="px-3 py-2 font-medium">Proceso</th>
              <th scope="col" className="px-3 py-2 font-medium">Máquina / grupo</th>
              <th scope="col" className="px-3 py-2 font-medium">Origen de la tarifa</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Preparación (h)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Operación (h)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Total (h)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Tarifa (h)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Costo</th>
            </tr>
          </thead>
          <tbody>
            {filas.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-3 text-xs text-texto-secundario">
                  El desglose se llena al costear el ruteo.
                </td>
              </tr>
            ) : (
              filasPorItem.flatMap(({ item, filas: filasItem }) =>
                filasItem.map((fila, indice) => {
                  const maquina = nombreRecurso(fila.recursoId) ?? nombreGrupo(fila.grupoEquipoId);
                  const monedaFila = fila.tarifaMoneda ?? totales.moneda;
                  return (
                    <tr key={fila.id} className="border-t border-borde">
                      {indice === 0 && (
                        <th
                          scope="rowgroup"
                          rowSpan={filasItem.length}
                          className="px-3 py-2 align-top text-left"
                        >
                          <span className="block font-mono text-xs">{item.codigo}</span>
                          <span className="mt-0.5 block text-xs font-normal text-texto-secundario">
                            {item.descripcion}
                          </span>
                        </th>
                      )}
                      <td className="px-3 py-2">{nombreProceso(fila.procesoId)}</td>
                      <td className="px-3 py-2">{maquina ?? '—'}</td>
                      <td className="px-3 py-2 text-xs">
                        {fila.tarifaFuente === 'RESPALDO' ? (
                          <span className="rounded-full bg-advertencia-suave px-2 py-0.5 font-medium text-advertencia-texto">
                            Advertencia: tarifa de respaldo
                          </span>
                        ) : (
                          (fila.tarifaOrigen ??
                            (fila.tarifaFuente === 'RECURSO'
                              ? 'Tarifa propia de la máquina'
                              : fila.tarifaFuente === 'ESTACION'
                                ? 'Tarifas y costos'
                                : 'Tarifa del grupo'))
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatearNumero(fila.setupHoras)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatearNumero(fila.runHoras)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatearNumero(fila.totalHoras)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {fila.tarifaHora === null
                          ? '—'
                          : `${formatearMoneda(fila.tarifaHora, monedaFila)}/h`}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatearMoneda(fila.costoTotal ?? 0, monedaFila)}
                      </td>
                    </tr>
                  );
                }),
              )
            )}
          </tbody>
          <tfoot className="border-t border-borde bg-superficie-2">
            <tr>
              <td colSpan={8} className="px-3 py-2 text-right font-medium">
                Costo de ruteo (tiempo por uso)
              </td>
              <td className="px-3 py-2 text-right font-medium tabular-nums">
                {formatearMoneda(totales.costoRuteo, totales.moneda)}
              </td>
            </tr>
            <tr>
              <td colSpan={8} className="px-3 py-2 text-right text-texto-secundario">
                Material (capturado en la propuesta, por unidad)
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-texto-secundario">
                {formatearMoneda(costoMaterial, totales.moneda)}
              </td>
            </tr>
            <tr>
              <td colSpan={8} className="px-3 py-2 text-right text-texto-secundario">
                Otros costos manuales
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-texto-secundario">
                {formatearMoneda(totales.costoManual - costoMaterial, totales.moneda)}
              </td>
            </tr>
            <tr>
              <td colSpan={8} className="px-3 py-2 text-right font-semibold">
                Total estimado de fabricación
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                {formatearMoneda(totales.costoTotal, totales.moneda)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
