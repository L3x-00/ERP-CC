// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { VistaKanbanOperador } from '@/modulos/produccion/componentes/vista-kanban-operador';
import type { ProcesoEspacioOperador } from '@/modulos/produccion/tipos/espacio-operador';
import type { LoteTablero } from '@/modulos/produccion/tipos/indice';

afterEach(cleanup);

function reclamoDe(operadorId = 'operador-1') {
  return {
    id: 'reclamo-1',
    ordenId: 'orden-1',
    partidaId: 'partida-1',
    metaProcesoId: 'meta-1',
    programacionId: null,
    reasignacionCorrelationId: null,
    operadorId,
    fecha: '2026-10-26',
    turno: 'matutino',
    horasEstimadas: 0.25,
    estado: 'activo',
    creadoEn: '2026-10-26T08:00:00.000Z',
    actualizadoEn: '2026-10-26T08:00:00.000Z',
  };
}

function proceso(
  sobrescribir: Partial<ProcesoEspacioOperador> = {},
): ProcesoEspacioOperador {
  return {
    id: 'partida-1:meta-1',
    ordenId: 'orden-1',
    folioOrden: 'OF-001171',
    folioSii: null,
    estadoOrden: 'programada',
    estadoSii: 'PLANIFICADA',
    prioridad: 'normal',
    clienteNombre: 'Aceros y Estructuras Tijuana',
    fechaCompromiso: '2026-10-26',
    fechaOperativa: '2026-10-26',
    notas: null,
    partidaId: 'partida-1',
    codigoPieza: 'IT01',
    descripcion: 'Refuerzo',
    cantidadSolicitada: 80,
    cantidadProducida: 0,
    unidadMedida: 'pieza',
    esExterno: false,
    proveedorExterno: null,
    material: null,
    areaCodigo: 'taller',
    areaNombre: 'Sin área',
    areaMacro: null,
    areaColor: null,
    metaProcesoId: 'meta-1',
    procesoNombre: 'Fabricación',
    secuencia: 1,
    metaPiezas: 80,
    hechoPiezas: 0,
    pendientePiezas: 80,
    porcentaje: 0,
    procesoCompleto: false,
    esFinal: true,
    piezasDisponibles: null,
    procesoPrevioNombre: null,
    horasEstimadas: 0.25,
    horasAcumuladas: 0,
    programacion: null,
    reclamo: null,
    reclamadoPorMi: false,
    nombreReclamante: null,
    sesionActiva: null,
    ultimaSesion: null,
    sesiones: [],
    avisoSupervision: null,
    motivoBloqueo: null,
    pendienteActualizacionAvance: false,
    procesosRuteo: [],
    archivos: [],
    comentariosOrden: [],
    columna: 'bandeja',
    urgencia: 'normal',
    etiquetas: [],
    puedeIniciar: false,
    puedeReanudar: false,
    motivoNoInicia: null,
    ...sobrescribir,
  };
}

describe('VistaKanbanOperador agrupada por orden', () => {
  it('pinta una tarjeta por orden y conserva cada ítem y proceso con sus acciones', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [
        proceso({
          id: 'partida-1:meta-1', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 1, procesoNombre: 'Corte',
        }),
        proceso({
          id: 'partida-1:meta-2', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 2, procesoNombre: 'Doblez',
        }),
        proceso({
          id: 'partida-2:meta-1', partidaId: 'partida-2', codigoPieza: 'IT02',
          descripcion: 'Tapa maquinada',
        }),
        proceso({
          id: 'partida-3:meta-1', ordenId: 'orden-2', folioOrden: 'O-1026_09',
          partidaId: 'partida-3', codigoPieza: 'IT03',
        }),
      ],
      hoy: '2026-10-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    expect(screen.getAllByTestId(/^orden-operador-/u)).toHaveLength(2);
    const tarjetaOrden = screen.getByTestId('orden-operador-orden-1');
    expect(tarjetaOrden.textContent).toContain('OF-001171');
    expect(tarjetaOrden.textContent).toContain('Aceros y Estructuras Tijuana');
    expect(tarjetaOrden.textContent).toContain('1. Corte → 2. Doblez');

    expect(tarjetaOrden.querySelectorAll('[data-testid^="proceso-"]')).toHaveLength(2);
    expect(tarjetaOrden.querySelector('[data-testid^="abrir-orden-operador-"]')).toBeTruthy();
    expect(tarjetaOrden.querySelector('[data-testid^="abrir-detalle-"]')).toBeTruthy();
    expect(tarjetaOrden.querySelector('[data-testid^="accion-"]')).toBeNull();
  });

  it('muestra la operación pausada en su columna con motivo, operador y continuación', () => {
    const sesionBase = {
      operadorId: 'operador-1',
      operadorNombre: 'Ana Operadora',
      fechaInicio: '2026-10-26T08:00:00.000Z',
      fechaFin: '2026-10-26T16:00:00.000Z',
      pendienteActualizacionAvance: false,
      sesionInvalida: false,
      recursoLiberado: false,
      recursoLiberadoPor: null,
      recursoLiberadoEn: null,
      recursoLiberadoReclamosCount: null,
      piezasProducidas: 0,
      horasBrutas: 9,
      horasNetas: 8,
      motivoPausa: 'FIN_JORNADA',
      motivoPausaNota: 'Pausa automática al cumplir la jornada del turno.',
      motivoExceso: null,
      motivoExcesoDetalle: null,
      notas: null,
      verificacionCompleta: true,
    };
    render(createElement(VistaKanbanOperador, {
      procesos: [
        proceso({
          id: 'partida-1:meta-1', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 1, procesoNombre: 'Corte', columna: 'en_proceso',
          sesionActiva: {
            ...sesionBase,
            id: 'sesion-activa',
            estadoSesion: 'activa',
            fechaFin: null,
            motivoPausa: null,
            motivoPausaNota: null,
            motivoExceso: null,
            motivoExcesoDetalle: null,
          },
        }),
        proceso({
          id: 'partida-1:meta-2', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 2, procesoNombre: 'Doblez', columna: 'pausada',
          ultimaSesion: {
            ...sesionBase,
            id: 'sesion-pausada',
            estadoSesion: 'pausada',
          },
          reclamo: reclamoDe(),
          reclamadoPorMi: true,
          nombreReclamante: 'Ana Operadora',
          puedeReanudar: true,
        }),
      ],
      hoy: '2026-10-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
      onReanudar: vi.fn(),
      onCerrarPausa: vi.fn(),
    }));

    const columnaPausada = screen.getByTestId('columna-pausada');
    expect(columnaPausada.textContent).toContain('Fin de jornada');
    expect(columnaPausada.textContent).toContain('Ana Operadora');
    expect(columnaPausada.textContent).toContain('Continuar sesión');
    expect(columnaPausada.textContent).toContain('Cerrar pausa');
    expect(columnaPausada.querySelector('[data-testid="cerrar-pausa-proceso-partida-1:meta-2"]')).toBeTruthy();

    const columnaEnProceso = screen.getByTestId('columna-en_proceso');
    expect(columnaEnProceso.textContent).toContain('1. Corte');
    expect(columnaEnProceso.textContent).not.toContain('Fin de jornada');
  });

  it('C20: pinta la columna Actualizar avance y no ofrece continuar la pausa', () => {
    const abrir = vi.fn();
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'partida-1:meta-1',
        columna: 'actualizar_avance',
        pendienteActualizacionAvance: true,
        reclamo: reclamoDe(),
        reclamadoPorMi: true,
        nombreReclamante: 'Ana Operadora',
        ultimaSesion: {
          id: 'sesion-pausada',
          operadorId: 'operador-1',
          operadorNombre: 'Ana Operadora',
          estadoSesion: 'pausada',
          fechaInicio: '2026-10-26T08:00:00.000Z',
          fechaFin: '2026-10-26T17:00:00.000Z',
          pendienteActualizacionAvance: true,
          sesionInvalida: false,
          recursoLiberado: false,
          recursoLiberadoPor: null,
          recursoLiberadoEn: null,
          recursoLiberadoReclamosCount: null,
          piezasProducidas: 0,
          horasBrutas: 9,
          horasNetas: 9,
          motivoPausa: 'FIN_JORNADA',
          motivoPausaNota: null,
          motivoExceso: null,
          motivoExcesoDetalle: null,
          notas: null,
          verificacionCompleta: true,
        },
      })],
      hoy: '2026-10-26',
      soloLectura: false,
      onAbrir: abrir,
      onAbrirOrden: vi.fn(),
      onReanudar: vi.fn(),
      onCerrarPausa: vi.fn(),
      onActualizarAvance: abrir,
    }));

    const columna = screen.getByTestId('columna-actualizar_avance');
    expect(columna.textContent).toContain('Actualizar avance');
    expect(columna.textContent).toContain('avance pendiente');
    expect(columna.querySelector('[data-testid="actualizar-avance-proceso-partida-1:meta-1"]')).toBeTruthy();
    expect(columna.querySelector('[data-testid="reanudar-proceso-partida-1:meta-1"]')).toBeNull();
    expect(columna.textContent).not.toContain('Cerrar pausa');
  });

  it('no ofrece acciones de pausa en un proceso tomado por otro operador', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'partida-1:meta-1',
        columna: 'actualizar_avance',
        pendienteActualizacionAvance: true,
        reclamo: reclamoDe('operador-otro'),
        reclamadoPorMi: false,
        nombreReclamante: 'Ana Operadora',
        ultimaSesion: {
          id: 'sesion-pausada',
          operadorId: 'operador-otro',
          operadorNombre: 'Ana Operadora',
          estadoSesion: 'pausada',
          fechaInicio: '2026-10-26T08:00:00.000Z',
          fechaFin: '2026-10-26T17:00:00.000Z',
          pendienteActualizacionAvance: true,
          sesionInvalida: false,
          recursoLiberado: false,
          recursoLiberadoPor: null,
          recursoLiberadoEn: null,
          recursoLiberadoReclamosCount: null,
          piezasProducidas: 0,
          horasBrutas: 9,
          horasNetas: 9,
          motivoPausa: 'FIN_JORNADA',
          motivoPausaNota: null,
          motivoExceso: null,
          motivoExcesoDetalle: null,
          notas: null,
          verificacionCompleta: true,
        },
      })],
      hoy: '2026-10-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
      onReanudar: vi.fn(),
      onCerrarPausa: vi.fn(),
      onActualizarAvance: vi.fn(),
    }));

    const columna = screen.getByTestId('columna-actualizar_avance');
    expect(columna.textContent).toContain('Tomado por Ana Operadora');
    expect(columna.textContent).toContain('avance pendiente');
    expect(columna.querySelector('[data-testid="actualizar-avance-proceso-partida-1:meta-1"]')).toBeNull();
    expect(columna.querySelector('[data-testid="reanudar-proceso-partida-1:meta-1"]')).toBeNull();
    expect(columna.querySelector('[data-testid="cerrar-pausa-proceso-partida-1:meta-1"]')).toBeNull();
    expect(columna.textContent).not.toContain('Continuar sesión');
    expect(columna.textContent).not.toContain('Cerrar pausa');
  });

  it('muestra el lote recién creado en Bandeja hasta que se inicia', () => {
    const lote: LoteTablero = {
      id: 'corrida-1',
      codigo: 'LAS02',
      estado: 'PLANIFICADA',
      ordenId: 'orden-1',
      folioOrden: 'OF-001171',
      clienteNombre: 'Manufacturing Group',
      procesoNombre: 'CORTE LASER',
      areaCodigo: 'LASER',
      areaCodigos: ['LASER'],
      cantidadPlanificada: 180,
      items: [
        { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 60 },
        { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 120 },
      ],
      creadoEn: '2026-11-26T00:09:51.000Z',
    };

    render(createElement(VistaKanbanOperador, {
      procesos: [],
      lotes: [lote],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const columna = screen.getByTestId('columna-bandeja');
    const tarjeta = columna.querySelector('[data-testid="tarjeta-lote-piso-corrida-1"]');
    expect(tarjeta).not.toBeNull();
    expect(tarjeta!.textContent).toContain('LAS02');
    expect(tarjeta!.textContent).toContain('Planificada');
    expect(tarjeta!.textContent).toContain('IT01');
    expect(tarjeta!.textContent).toContain('IT02');
    expect(tarjeta!.textContent).toContain('180');
    expect(screen.getByTestId('columna-en_proceso').querySelector('[data-testid="tarjeta-lote-piso-corrida-1"]')).toBeNull();
  });

  it('mueve el lote a En proceso cuando la corrida ya se inició', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [],
      lotes: [{
        id: 'corrida-2',
        codigo: 'LAS03',
        estado: 'EN_PROCESO',
        ordenId: 'orden-1',
        folioOrden: 'OF-001171',
        clienteNombre: 'Manufacturing Group',
        procesoNombre: 'CORTE LASER',
        areaCodigo: 'LASER',
        areaCodigos: ['LASER'],
        cantidadPlanificada: 60,
        items: [{ id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 60 }],
        creadoEn: '2026-11-26T00:09:51.000Z',
      }],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    expect(screen.getByTestId('columna-en_proceso').querySelector('[data-testid="tarjeta-lote-piso-corrida-2"]')).not.toBeNull();
    expect(screen.getByTestId('columna-bandeja').querySelector('[data-testid="tarjeta-lote-piso-corrida-2"]')).toBeNull();
  });

  it('lleva el lote pausado por jornada a Actualizar avance y oculta el ítem', () => {
    const lote: LoteTablero = {
      id: 'corrida-pausada',
      codigo: 'LAS09',
      estado: 'PAUSADA',
      ordenId: 'orden-1',
      folioOrden: 'O-1126_20',
      clienteNombre: 'Electrodomésticos del Pacífico',
      procesoNombre: 'CORTE LASER',
      areaCodigo: 'LASER',
      areaCodigos: ['LASER'],
      cantidadPlanificada: 40,
      items: [
        { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 20 },
        { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 20 },
      ],
      creadoEn: '2026-11-30T00:00:00.000Z',
      sesion: {
        sesionId: 'sesion-1',
        partidaId: 'partida-1',
        programacionId: 'programacion-1',
        actualizadoEnEsperado: '2026-11-30T10:00:00.000Z',
        fechaInicio: '2026-11-30T08:00:00.000Z',
        fechaFin: '2026-11-30T16:00:00.000Z',
        estadoSesion: 'pausada',
        horasNetas: 8,
        operadorId: 'operador-ana',
        operadorNombre: 'Ana Operadora',
        motivoPausa: 'FIN_JORNADA',
        pendienteActualizacionAvance: true,
      },
    };
    const representante = proceso({
      partidaId: 'partida-1',
      procesoNombre: 'CORTE LASER',
      loteId: 'corrida-pausada',
      loteCodigo: 'LAS09',
      columna: 'actualizar_avance',
      pendienteActualizacionAvance: true,
      programacion: { estadoPlaneacion: 'bloqueada' } as never,
    });

    render(createElement(VistaKanbanOperador, {
      procesos: [representante],
      lotes: [lote],
      hoy: '2026-11-30',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
      onAbrirLote: vi.fn(),
    }));

    const actualizar = screen.getByTestId('columna-actualizar_avance');
    expect(actualizar.querySelector('[data-testid="tarjeta-lote-piso-corrida-pausada"]')).not.toBeNull();
    expect(actualizar.querySelector('[data-testid^="orden-operador-"]')).toBeNull();
    expect(screen.getByTestId('columna-pausada')
      .querySelector('[data-testid="tarjeta-lote-piso-corrida-pausada"]')).toBeNull();
  });

  it('no duplica el ítem del lote en En proceso y conserva la orden en Aprobada', () => {
    const lote: LoteTablero = {
      id: 'corrida-3',
      codigo: 'LAS05',
      estado: 'EN_PROCESO',
      ordenId: 'orden-1',
      folioOrden: 'O-1126_13',
      clienteNombre: 'alex prueba',
      procesoNombre: 'CORTE LASER',
      areaCodigo: 'LASER',
      areaCodigos: ['LASER'],
      cantidadPlanificada: 100,
      items: [{ id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 100 }],
      creadoEn: '2026-11-27T00:00:00.000Z',
    };
    const delLote = proceso({
      partidaId: 'partida-1',
      procesoNombre: 'CORTE LASER',
      loteId: 'corrida-3',
      loteCodigo: 'LAS05',
      columna: 'en_proceso',
      programacion: { estadoPlaneacion: 'en_proceso' } as never,
    });
    const secundario = proceso({
      id: 'partida-2:meta-2',
      partidaId: 'partida-2',
      codigoPieza: 'IT02',
      procesoNombre: 'DOB',
      estadoSii: 'CONFIRMADA',
      columna: 'aprobada',
      secuencia: 2,
    });

    render(createElement(VistaKanbanOperador, {
      procesos: [delLote, secundario],
      lotes: [lote],
      hoy: '2026-11-27',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const enProceso = screen.getByTestId('columna-en_proceso');
    expect(enProceso.querySelector('[data-testid="tarjeta-lote-piso-corrida-3"]')).not.toBeNull();
    expect(enProceso.querySelector('[data-testid^="orden-operador-"]')).toBeNull();
    expect(screen.getByTestId('columna-aprobada').querySelector('[data-testid^="orden-operador-"]')).not.toBeNull();
  });

  it('mantiene la tarjeta completa del proceso secundario aunque el lote oculte la columna principal', () => {
    const lote: LoteTablero = {
      id: 'corrida-4',
      codigo: 'LAS06',
      estado: 'EN_PROCESO',
      ordenId: 'orden-1',
      folioOrden: 'O-1126_13',
      clienteNombre: 'alex prueba',
      procesoNombre: 'CORTE LASER',
      areaCodigo: 'LASER',
      areaCodigos: ['LASER'],
      cantidadPlanificada: 100,
      items: [{ id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 100 }],
      creadoEn: '2026-11-27T00:00:00.000Z',
    };
    const delLote = proceso({
      partidaId: 'partida-1',
      procesoNombre: 'CORTE LASER',
      loteId: 'corrida-4',
      loteCodigo: 'LAS06',
      columna: 'en_proceso',
      programacion: { estadoPlaneacion: 'en_proceso' } as never,
    });
    const doblado = proceso({
      id: 'partida-2:meta-2',
      ordenId: 'orden-1',
      folioOrden: 'O-1126_13',
      partidaId: 'partida-2',
      codigoPieza: 'IT02',
      procesoNombre: 'DOB',
      columna: 'bandeja',
      secuencia: 2,
    });

    render(createElement(VistaKanbanOperador, {
      procesos: [delLote, doblado],
      lotes: [lote],
      hoy: '2026-11-27',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const tarjeta = screen.getByTestId('columna-bandeja').querySelector('[data-testid="orden-operador-orden-1"]');
    expect(tarjeta).not.toBeNull();
    expect(tarjeta!.getAttribute('data-vista')).toBeNull();
    expect(tarjeta!.textContent).toContain('Ver detalle');
    expect(tarjeta!.textContent).toContain('O-1126_13');
  });

  it('muestra la tarjeta completa también en la columna secundaria', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [
        proceso({
          id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 1, procesoNombre: 'Corte', columna: 'en_proceso',
        }),
        proceso({
          id: 'p2', partidaId: 'partida-2', codigoPieza: 'IT02',
          secuencia: 1, procesoNombre: 'Corte', columna: 'pausada',
        }),
      ],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const principal = screen.getByTestId('columna-en_proceso')
      .querySelector('[data-testid="orden-operador-orden-1"]');
    expect(principal).not.toBeNull();
    expect(principal!.getAttribute('data-vista')).toBeNull();

    const secundaria = screen.getByTestId('columna-pausada')
      .querySelector('[data-testid="orden-operador-orden-1"]');
    expect(secundaria!.getAttribute('data-vista')).toBeNull();
    expect(secundaria!.textContent).toContain('Ver detalle');
    expect(secundaria!.querySelector('[data-testid="abrir-detalle-p2"]')).not.toBeNull();
  });

  it('muestra tarjetas completas en Bandeja y Lista aunque otra operación de la orden esté en proceso', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [
        proceso({
          id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01',
          secuencia: 1, procesoNombre: 'CORTE LASER', columna: 'en_proceso',
          programacion: { estadoPlaneacion: 'en_proceso' } as never,
        }),
        proceso({
          id: 'p2', partidaId: 'partida-2', codigoPieza: 'IT02',
          secuencia: 1, procesoNombre: 'DOB', columna: 'bandeja',
        }),
        proceso({
          id: 'p3', partidaId: 'partida-3', codigoPieza: 'IT03',
          secuencia: 1, procesoNombre: 'DOB', columna: 'lista',
        }),
      ],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    for (const columna of ['bandeja', 'lista']) {
      const tarjeta = screen.getByTestId(`columna-${columna}`)
        .querySelector('[data-testid="orden-operador-orden-1"]');
      expect(tarjeta).not.toBeNull();
      expect(tarjeta!.getAttribute('data-vista')).toBeNull();
      expect(tarjeta!.textContent).toContain('Ver detalle');
    }
  });

  it('etiqueta el ítem con el lote en que se trabajó aunque ya esté terminado', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01', secuencia: 1,
        procesoNombre: 'Corte', corridaReferencia: {
          id: 'corrida-1', codigo: 'LAS02', estado: 'COMPLETADA', cantidadItems: 2,
        },
      })],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const etiqueta = screen.getByTestId('corrida-item-p1');
    expect(etiqueta.textContent).toContain('Trabajado en lote LAS02');
  });

  it('no muestra etiqueta de lote ni de corrida para el trabajo independiente terminado', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01', secuencia: 1,
        procesoNombre: 'Corte', corridaReferencia: null,
      })],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    expect(screen.queryByTestId('corrida-item-p1')).toBeNull();
  });

  it('resalta en la ruta el paso pendiente del ítem', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01',
        columna: 'bandeja', procesoNombre: 'DOB', secuencia: 2,
        metaProcesoId: 'meta-2',
        procesosRuteo: [
          {
            id: 'meta-1', secuencia: 1, nombre: 'CORTE LASER',
            metaPiezas: 100, hechoPiezas: 100, completado: true,
          },
          {
            id: 'meta-2', secuencia: 2, nombre: 'DOB',
            metaPiezas: 100, hechoPiezas: 0, completado: false,
          },
        ],
      })],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const paso = screen.getByTestId('ruta-paso-activo');
    expect(paso.textContent).toContain('DOB');
    expect(paso.className).toContain('text-acento-texto');
  });

  it('resalta un solo paso aunque coincida la secuencia con otra etapa', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [proceso({
        id: 'p1', partidaId: 'partida-1', codigoPieza: 'IT01',
        columna: 'bandeja', procesoNombre: 'DOB', secuencia: 2,
        metaProcesoId: 'meta-2',
        procesosRuteo: [
          {
            id: 'meta-1', secuencia: 2, nombre: 'CORTE LASER',
            metaPiezas: 100, hechoPiezas: 100, completado: true,
          },
          {
            id: 'meta-2', secuencia: 2, nombre: 'DOB',
            metaPiezas: 100, hechoPiezas: 0, completado: false,
          },
        ],
      })],
      hoy: '2026-11-26',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const pasos = screen.getAllByTestId('ruta-paso-activo');
    expect(pasos).toHaveLength(1);
    expect(pasos[0]!.textContent).toContain('DOB');
  });

  it('muestra el cronómetro del lote con sesión activa', () => {
    const sesion: NonNullable<LoteTablero['sesion']> = {
      sesionId: 'sesion-1',
      partidaId: 'partida-1',
      programacionId: 'programacion-1',
      actualizadoEnEsperado: '2026-11-27T10:00:00.000Z',
      fechaInicio: '2026-11-27T15:00:00.000Z',
      estadoSesion: 'activa',
      horasNetas: 0.5,
      operadorId: 'operador-1',
      operadorNombre: 'Jorge Ramírez',
      motivoPausa: null,
      pendienteActualizacionAvance: false,
    };
    render(createElement(VistaKanbanOperador, {
      procesos: [],
      lotes: [{
        id: 'corrida-reloj',
        codigo: 'LAS14',
        estado: 'EN_PROCESO',
        ordenId: 'orden-1',
        folioOrden: 'OP-001251',
        clienteNombre: 'alex prueba',
        procesoNombre: 'CORTE LASER',
        areaCodigo: 'LASER',
        areaCodigos: ['LASER'],
        cantidadPlanificada: 180,
        limiteHoras: 0.25,
        sesion,
        items: [
          { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 100 },
          { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 80 },
        ],
        creadoEn: '2026-12-02T00:00:00.000Z',
      }],
      hoy: '2026-12-02',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const tarjeta = screen.getByTestId('columna-en_proceso')
      .querySelector('[data-testid="tarjeta-lote-piso-corrida-reloj"]');
    expect(tarjeta).not.toBeNull();
    expect(tarjeta!.querySelector('[data-testid="contador-sesion-lote-corrida-reloj"]')).not.toBeNull();
  });

  it('no muestra cronómetro vivo cuando la jornada dejó el lote pendiente de avance', () => {
    render(createElement(VistaKanbanOperador, {
      procesos: [],
      lotes: [{
        id: 'corrida-pendiente',
        codigo: 'LAS15',
        estado: 'EN_PROCESO',
        ordenId: 'orden-1',
        folioOrden: 'OP-001251',
        clienteNombre: 'alex prueba',
        procesoNombre: 'CORTE LASER',
        areaCodigo: 'LASER',
        areaCodigos: ['LASER'],
        cantidadPlanificada: 180,
        limiteHoras: 0.25,
        sesion: {
          sesionId: 'sesion-2',
          partidaId: 'partida-1',
          programacionId: 'programacion-1',
          actualizadoEnEsperado: '2026-11-27T10:00:00.000Z',
          fechaInicio: '2026-11-27T15:00:00.000Z',
          estadoSesion: 'activa',
          horasNetas: 0.5,
          operadorId: 'operador-1',
          operadorNombre: 'Jorge Ramírez',
          motivoPausa: null,
          pendienteActualizacionAvance: true,
        },
        items: [
          { id: null, partidaId: 'partida-1', codigoItem: 'IT01', cantidad: 100 },
          { id: null, partidaId: 'partida-2', codigoItem: 'IT02', cantidad: 80 },
        ],
        creadoEn: '2026-12-02T00:00:00.000Z',
      }],
      hoy: '2026-12-02',
      soloLectura: false,
      onAbrir: vi.fn(),
      onAbrirOrden: vi.fn(),
    }));

    const tarjeta = screen.getByTestId('columna-actualizar_avance')
      .querySelector('[data-testid="tarjeta-lote-piso-corrida-pendiente"]');
    expect(tarjeta).not.toBeNull();
    expect(tarjeta!.querySelector('[data-testid="contador-sesion-lote-corrida-pendiente"]')).toBeNull();
    expect(tarjeta!.textContent).toContain('Pausada');
  });
});
