// @vitest-environment jsdom
// G1/G2 (obs. cliente): el ruteo estimado muestra etiquetas visibles sobre sus
// campos (Preparación/Operación/Total en horas) y el desglose «Costo total
// estimado de fabricación» deriva el tiempo por uso y el costo por proceso del
// snapshot costeado, sin sumar dos veces el costo manual de máquina.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/modulos/propuestas/acciones/costear-ruteo-revision', () => ({
  costearRuteoRevisionAccion: vi.fn(),
}));
vi.mock('@/modulos/propuestas/acciones/guardar-costo-revision', () => ({
  guardarCostoRevisionAccion: vi.fn(),
}));
vi.mock('@/modulos/propuestas/acciones/eliminar-costo-revision', () => ({
  eliminarCostoRevisionAccion: vi.fn(),
}));
vi.mock('@/modulos/propuestas/acciones/editar-ruteo-item', () => ({
  editarRuteoItemAccion: vi.fn(),
}));

import type { CatalogosPropuesta } from '@/modulos/propuestas/acciones/obtener-catalogos-propuesta';
import { costearRuteoRevisionAccion } from '@/modulos/propuestas/acciones/costear-ruteo-revision';
import { guardarCostoRevisionAccion } from '@/modulos/propuestas/acciones/guardar-costo-revision';
import { eliminarCostoRevisionAccion } from '@/modulos/propuestas/acciones/eliminar-costo-revision';
import { editarRuteoItemAccion } from '@/modulos/propuestas/acciones/editar-ruteo-item';
import { PanelRuteoCosteo } from '@/modulos/propuestas/componentes/panel-ruteo-costeo';
import type { FaltantesValidacionPropuesta } from '@/modulos/propuestas/utilidades/validacion-propuesta';
import type {
  CostoRevisionPropuesta,
  PermisosPropuesta,
  PropuestaItem,
  RevisionPropuesta,
  RuteoItemPropuesta,
} from '@/modulos/propuestas/tipos/indice';

const REVISION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ITEM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROCESO_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PROCESO_SECUNDARIO_ID = '99999999-9999-4999-8999-999999999999';
const GRUPO_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const RECURSO_ID = '88888888-8888-4888-8888-888888888888';
const AREA_CODIGO = 'LASER';

const REVISION = {
  id: REVISION_ID,
  propuestaId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  letra: 'A',
  folioRevision: 'CNC-0001-A',
  estado: 'DRAFT',
  motivoCreacion: null,
  snapshotCabecera: { ivaPorcentaje: 16, moneda: 'MXN' },
  requiereRevisionRuteo: false,
  requiereRevisionCosteo: false,
  canalEnvio: null,
  destinoEnvio: null,
  enviadoEn: null,
  enviadoPor: null,
  validadaEn: null,
  validadaPor: null,
  creadoPor: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  creadoEn: '2026-10-10T00:00:00Z',
  actualizadoEn: '2026-10-10T00:00:00Z',
} as unknown as RevisionPropuesta;

const ITEM = {
  id: ITEM_ID,
  revisionId: REVISION_ID,
  revisionOrigenId: REVISION_ID,
  rfqItemId: null,
  codigo: 'IT01',
  descripcion: 'Brida',
  cantidad: 10,
  materialId: null,
  espesorId: null,
  acabado: null,
  notas: null,
  precioUnitario: 100,
  esDescuento: false,
  activo: true,
  creadoEn: '2026-10-10T00:00:00Z',
  actualizadoEn: '2026-10-10T00:00:00Z',
} as PropuestaItem;

function filaRuteo(parcial: Partial<RuteoItemPropuesta> & { id: string }): RuteoItemPropuesta {
  return {
    itemId: ITEM_ID,
    secuencia: 0,
    procesoId: PROCESO_ID,
    grupoEquipoId: GRUPO_ID,
    grupoPlaneadoId: null,
    setupHoras: 1,
    runHoras: 2,
    totalHoras: 3,
    requiereRevision: false,
    recursoId: null,
    tarifaHora: null,
    tarifaMoneda: null,
    tarifaFuente: null,
    tarifaOrigen: null,
    costoSetup: null,
    costoRun: null,
    costoTotal: null,
    costeadoEn: null,
    ...parcial,
  };
}

const RUTEO = [
  filaRuteo({
    id: 'r1',
    tarifaHora: 100,
    tarifaMoneda: 'MXN',
    tarifaFuente: 'GRUPO',
    costoSetup: 100,
    costoRun: 200,
    costoTotal: 300,
    costeadoEn: '2026-10-10T00:00:00Z',
  }),
  filaRuteo({ id: 'r2', secuencia: 1, setupHoras: 0, runHoras: 1, totalHoras: 1 }),
];

const COSTOS = [
  {
    id: 'c1',
    revisionId: REVISION_ID,
    categoria: 'material',
    monto: 50,
    nota: null,
  },
  {
    id: 'c2',
    revisionId: REVISION_ID,
    categoria: 'maquina',
    monto: 999,
    nota: null,
  },
] as unknown as CostoRevisionPropuesta[];

const CATALOGOS: CatalogosPropuesta = {
  procesos: [
    {
      id: PROCESO_ID,
      codigo: 'LAS',
      nombre: 'Láser',
      grupoEquipoId: GRUPO_ID,
      grupoPlaneadoId: null,
      areaTrabajoCodigo: AREA_CODIGO,
    },
    {
      id: PROCESO_SECUNDARIO_ID,
      codigo: 'DOB',
      nombre: 'Doblez',
      grupoEquipoId: null,
      grupoPlaneadoId: null,
      areaTrabajoCodigo: null,
    },
  ],
  gruposEquipo: [
    {
      id: GRUPO_ID,
      codigo: 'GLAS',
      nombre: 'Grupo Láser',
      sinTarifa: false,
      advertenciaTarifa: false,
      tarifaHora: 100,
      tarifaMoneda: 'MXN',
      origenTarifa: 'Tarifa del grupo',
    },
  ],
  gruposPlaneados: [],
  recursos: [
    {
      id: RECURSO_ID,
      nombre: 'Máquina 1',
      grupoEquipoId: GRUPO_ID,
      tarifaHora: 150,
      tarifaMoneda: 'MXN',
    },
  ],
  proximasAcciones: [],
  canales: [],
  areasTrabajo: [{ codigo: AREA_CODIGO, nombre: 'Área Láser' }],
  materiales: [],
  espesores: [],
  errorItems: null,
};

const PERMISOS = {
  editarArticulo: true,
  editarPrecio: true,
  editarRuteo: true,
  editarCosto: true,
  validar: true,
  generarPdf: true,
  enviar: true,
  seguimiento: true,
  aceptar: true,
  crearRevision: true,
  cerrar: true,
} as PermisosPropuesta;

function montar(
  parcial: {
    catalogos?: CatalogosPropuesta | null;
    cargandoCatalogos?: boolean;
    reintentarCatalogos?: () => void;
    permisos?: PermisosPropuesta;
    ruteo?: RuteoItemPropuesta[];
    items?: PropuestaItem[];
    costos?: CostoRevisionPropuesta[];
    faltantes?: FaltantesValidacionPropuesta | null;
    utilidadObjetivoPorcentaje?: number;
  } = {},
) {
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(
      QueryClientProvider,
      { client: consultas },
      createElement(PanelRuteoCosteo, {
        revision: REVISION,
        items: parcial.items ?? [ITEM],
        ruteo: parcial.ruteo ?? RUTEO,
        costos: parcial.costos ?? COSTOS,
        catalogos: parcial.catalogos === undefined ? CATALOGOS : parcial.catalogos,
        cargandoCatalogos: parcial.cargandoCatalogos,
        reintentarCatalogos: parcial.reintentarCatalogos,
        permisos: parcial.permisos ?? PERMISOS,
        faltantes: parcial.faltantes ?? null,
        utilidadObjetivoPorcentaje: parcial.utilidadObjetivoPorcentaje ?? 30,
      }),
    ),
  );
}

it('durante la carga no acusa un error de acceso y ante un fallo permite reintentar', () => {
  const reintentarCatalogos = vi.fn();
  const vista = montar({ catalogos: null, cargandoCatalogos: true, reintentarCatalogos });
  expect(screen.getByText(/Cargando procesos/)).toBeDefined();
  expect(screen.queryByText(/No se pudieron cargar los procesos/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Volver a cargar' })).toBeNull();
  vista.unmount();
  montar({ catalogos: null, cargandoCatalogos: false, reintentarCatalogos });
  expect(screen.getByText(/No se pudieron cargar los procesos/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Volver a cargar' }));
  expect(reintentarCatalogos).toHaveBeenCalledTimes(1);
});

/** Valor mostrado debajo de una etiqueta del resumen de importes. */
function importe(etiqueta: string): string | null | undefined {
  return within(screen.getByTestId('resumen-importes-propuesta')).getByText(etiqueta)
    .nextElementSibling?.textContent;
}

/** Utilidad %, precio mínimo recomendado y alertas de objetivo salieron de la interfaz principal. */
function afirmarSinIndicadorDeUtilidad(): void {
  expect(screen.queryByTestId('utilidad-sobre-costo')).toBeNull();
  expect(screen.queryByTestId('aviso-utilidad-propuesta')).toBeNull();
  expect(screen.queryByTestId('precio-minimo-recomendado')).toBeNull();
  expect(screen.queryByText(/utilidad/i)).toBeNull();
  expect(screen.queryByText(/precio m[ií]nimo/i)).toBeNull();
  expect(screen.queryByText(/objetivo/i)).toBeNull();
  expect(screen.queryByText('Margen')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('ruteo estimado con etiquetas visibles (obs. cliente)', () => {
  it('nombra cada campo encima de su control', () => {
    montar();

    expect(screen.getAllByText('Proceso').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Grupo de equipo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Preparación (h)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Operación (h)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Total (h)').length).toBeGreaterThan(0);
  });
});

describe('costo total estimado de fabricación (obs. cliente)', () => {
  it('deriva el tiempo por uso y el costo de cada proceso costeado', () => {
    montar();

    const desglose = within(screen.getByTestId('costeo-fabricacion'));
    expect(desglose.getByText('Láser')).toBeDefined();
    expect(desglose.getByText('Grupo Láser')).toBeDefined();
    expect(desglose.getByText('$100.00/h')).toBeDefined();
    // La fila del proceso y el pie «Costo de ruteo» muestran el mismo importe.
    expect(desglose.getAllByText('$300.00')).toHaveLength(2);
    expect(desglose.getByText('Total estimado de fabricación')).toBeDefined();
    // Ruteo costeado (300) + material manual (50); la máquina manual (999) no
    // se suma porque el ruteo costeado la sustituye (C3.3).
    expect(desglose.getAllByText('$350.00').length).toBeGreaterThan(0);
  });

  it('el resumen de importes usa el snapshot costeado y no el costo manual de máquina', () => {
    montar();

    // Venta sin IVA 1000 + IVA 16 % (160) = 1160; costo = ruteo 300 + material 50 = 350.
    expect(importe('Subtotal de venta')).toBe('$1,000.00');
    expect(importe('IVA (16%)')).toBe('$160.00');
    expect(importe('Total cliente')).toBe('$1,160.00');
    expect(importe('Costo estimado total')).toBe('$350.00');
    afirmarSinIndicadorDeUtilidad();
  });

  it('con el costo igual a la venta no aparece alerta de objetivo y la propuesta sigue editable', () => {
    // Material 700 + ruteo costeado 300 = costo 1,000 contra venta 1,000.
    const costosAltos = [
      { ...COSTOS[0], monto: 700 },
    ] as unknown as CostoRevisionPropuesta[];
    montar({ costos: costosAltos });

    expect(importe('Subtotal de venta')).toBe('$1,000.00');
    expect(importe('Costo estimado total')).toBe('$1,000.00');
    afirmarSinIndicadorDeUtilidad();
    expect(
      (screen.getByLabelText('Setup horas IT01 fila 1') as HTMLInputElement).disabled,
    ).toBe(false);
  });

  it('un objetivo de utilidad alto en Configuración no agrega alerta ni cambia los importes', () => {
    montar({ utilidadObjetivoPorcentaje: 200 });

    expect(importe('Subtotal de venta')).toBe('$1,000.00');
    expect(importe('Total cliente')).toBe('$1,160.00');
    expect(importe('Costo estimado total')).toBe('$350.00');
    afirmarSinIndicadorDeUtilidad();
  });

  it('sin filas costeadas explica cómo obtener el desglose', () => {
    const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      createElement(
        QueryClientProvider,
        { client: consultas },
        createElement(PanelRuteoCosteo, {
          revision: REVISION,
          items: [ITEM],
          ruteo: [filaRuteo({ id: 'r3' })],
          costos: [],
          catalogos: CATALOGOS,
          permisos: PERMISOS,
          utilidadObjetivoPorcentaje: 30,
        }),
      ),
    );

    const desglose = within(screen.getByTestId('costeo-fabricacion'));
    expect(desglose.getByText(/Pulsa «Costear ruteo»/)).toBeDefined();
    expect(desglose.getByText('El desglose se llena al costear el ruteo.')).toBeDefined();
  });
});

describe('ruteo 4b: grupo por proceso y costo en vivo (obs. cliente)', () => {
  it('al elegir un proceso autocompleta su grupo de equipo y rotula el área', () => {
    montar();

    expect(
      screen.getAllByRole('option', { name: 'Láser · Área Láser' }).length,
    ).toBeGreaterThan(0);

    const procesoFila2 = screen.getByLabelText('Proceso IT01 fila 2') as HTMLSelectElement;
    const grupoFila2 = screen.getByLabelText('Grupo de equipo IT01 fila 2') as HTMLSelectElement;
    expect(grupoFila2.value).toBe(GRUPO_ID);

    fireEvent.change(procesoFila2, { target: { value: PROCESO_SECUNDARIO_ID } });
    expect(grupoFila2.value).toBe('');

    fireEvent.change(procesoFila2, { target: { value: PROCESO_ID } });
    expect(grupoFila2.value).toBe(GRUPO_ID);
  });

  it('muestra el costo estimado en vivo con la tarifa del grupo', () => {
    montar();

    // 3 h × $100/h y 1 h × $100/h antes de costear.
    expect(screen.getByTestId('costo-estimado-IT01-1').textContent).toContain('$300.00');
    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain('$100.00/h');
    expect(screen.getByTestId('costo-estimado-IT01-2').textContent).toContain('$100.00');
  });

  it('ya no ofrece el campo Máquina (la tarifa sale del grupo de equipo)', () => {
    montar();

    expect(screen.queryByLabelText(/^Máquina IT01/)).toBeNull();
    expect(screen.queryByText('Máquina (opcional)')).toBeNull();
    expect(screen.queryByRole('option', { name: 'Máquina (tarifa del grupo)' })).toBeNull();
  });

  it('un renglón histórico con override de máquina conserva su costo en vivo', () => {
    montar({
      ruteo: [filaRuteo({ id: 'r9', recursoId: RECURSO_ID, setupHoras: 0, runHoras: 1, totalHoras: 1 })],
    });

    expect(screen.getByTestId('costo-estimado-IT01-1').textContent).toContain('$150.00');
  });

  it('avisa cuando el renglón no tiene tarifa configurada', () => {
    montar();

    fireEvent.change(screen.getByLabelText('Proceso IT01 fila 2'), {
      target: { value: PROCESO_SECUNDARIO_ID },
    });

    expect(screen.getByTestId('costo-estimado-IT01-2').textContent).toContain(
      'Sin tarifa configurada',
    );
  });

  it('avisa cuando la tarifa está en otra moneda que la propuesta', () => {
    const catalogosUsd: CatalogosPropuesta = {
      ...CATALOGOS,
      gruposEquipo: [{ ...CATALOGOS.gruposEquipo[0]!, tarifaMoneda: 'USD' }],
    };
    montar({ catalogos: catalogosUsd });

    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain(
      'otra moneda',
    );
  });

  it('sin permiso de costo no se muestra el costo estimado', () => {
    montar({ permisos: { ...PERMISOS, editarCosto: false } });

    expect(screen.queryByTestId('costo-estimado-IT01-1')).toBeNull();
  });
});

describe('ruteo: el grupo de equipo se rellena con el mismo nombre del proceso (obs. cliente 2026-10-13)', () => {
  const GRUPO_ROUTER_ID = '77777777-7777-4777-8777-777777777777';
  const PROCESO_ROUTER_ID = '66666666-6666-4666-8666-666666666666';
  const catalogoRouter: CatalogosPropuesta = {
    ...CATALOGOS,
    procesos: [
      ...CATALOGOS.procesos,
      {
        id: PROCESO_ROUTER_ID,
        codigo: 'ROUTER',
        nombre: 'CNC Router',
        grupoEquipoId: null,
        grupoPlaneadoId: null,
        areaTrabajoCodigo: null,
      },
    ],
    gruposEquipo: [
      ...CATALOGOS.gruposEquipo,
      {
        id: GRUPO_ROUTER_ID,
        codigo: 'CNC_ROUTER',
        nombre: 'CNC ROUTER',
        sinTarifa: true,
        advertenciaTarifa: false,
        tarifaHora: null,
        tarifaMoneda: null,
        origenTarifa: null,
      },
    ],
  };

  it('sin grupo configurado en el proceso, elige el grupo que se llama igual', () => {
    montar({ catalogos: catalogoRouter });

    const proceso = screen.getByLabelText('Proceso IT01 fila 2') as HTMLSelectElement;
    const grupo = screen.getByLabelText('Grupo de equipo IT01 fila 2') as HTMLSelectElement;

    fireEvent.change(proceso, { target: { value: PROCESO_ROUTER_ID } });

    expect(grupo.value).toBe(GRUPO_ROUTER_ID);
  });

  it('la fila que nace del RFQ (proceso sin grupo) ya llega con el grupo sugerido y avisa que falta guardar', () => {
    const filaDelRfq = filaRuteo({
      id: 'rfq-1',
      procesoId: PROCESO_ROUTER_ID,
      grupoEquipoId: null,
    });
    montar({ catalogos: catalogoRouter, ruteo: [filaDelRfq] });

    const grupo = screen.getByLabelText('Grupo de equipo IT01 fila 1') as HTMLSelectElement;
    expect(grupo.value).toBe(GRUPO_ROUTER_ID);
    expect(screen.getByTestId('ruteo-sin-guardar-IT01').textContent).toMatch(/Guardar ruteo/);
  });

  it('bloquea «Costear ruteo» hasta que se guarde cada ruteo pendiente', () => {
    const filaDelRfq = filaRuteo({ id: 'rfq-1', procesoId: PROCESO_ROUTER_ID, grupoEquipoId: null });
    montar({ catalogos: catalogoRouter, ruteo: [filaDelRfq] });

    const boton = screen.getByRole('button', { name: 'Costear ruteo' }) as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    expect(screen.getByTestId('aviso-ruteos-por-guardar').textContent).toContain('IT01');
    fireEvent.click(boton);
    expect(costearRuteoRevisionAccion).not.toHaveBeenCalled();
  });

  it('sin cambios pendientes costea directamente, sin guardar nada', async () => {
    vi.mocked(costearRuteoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { renglones: 2, costoRuteo: 300 },
    });
    montar();

    fireEvent.click(screen.getByRole('button', { name: 'Costear ruteo' }));

    expect(await screen.findByText('Ruteo costeado correctamente: 2 renglón(es).')).toBeDefined();
    expect(editarRuteoItemAccion).not.toHaveBeenCalled();
  });

  it('con cambios sin guardar muestra un solo aviso (no también «falta costear»)', () => {
    const filaDelRfq = filaRuteo({ id: 'rfq-1', procesoId: PROCESO_ROUTER_ID, grupoEquipoId: null });
    montar({
      catalogos: catalogoRouter,
      ruteo: [filaDelRfq],
      faltantes: {
        sinItemsActivos: false,
        itemsSinPrecio: [],
        itemsSinRuteo: [],
        itemsSinCostear: ['IT01'],
        operacionesConTarifaRespaldo: [],
        sinArchivos: false,
        confirmaciones: [],
        contenido: ['ítem IT01: costear el ruteo'],
        advertencias: [],
        mensajes: ['ítem IT01: costear el ruteo'],
      },
    });

    expect(screen.getByTestId('ruteo-sin-guardar-IT01')).toBeDefined();
    expect(screen.queryByTestId('faltante-costeo-IT01')).toBeNull();
  });

  it('un ruteo ya guardado con su grupo no muestra aviso de cambios sin guardar', () => {
    montar({ catalogos: catalogoRouter });

    expect(screen.queryByTestId('ruteo-sin-guardar-IT01')).toBeNull();
  });

  it('sin permiso de ruteo no se inventan valores: el grupo vacío sigue vacío', () => {
    const filaDelRfq = filaRuteo({
      id: 'rfq-1',
      procesoId: PROCESO_ROUTER_ID,
      grupoEquipoId: null,
    });
    montar({
      catalogos: catalogoRouter,
      ruteo: [filaDelRfq],
      permisos: { ...PERMISOS, editarRuteo: false },
    });

    expect((screen.getByLabelText('Grupo de equipo IT01 fila 1') as HTMLSelectElement).value).toBe('');
    expect(screen.queryByTestId('ruteo-sin-guardar-IT01')).toBeNull();
  });

  it('si no hay un grupo con ese nombre lo deja vacío para elegirlo', () => {
    montar({ catalogos: catalogoRouter });

    const grupo = screen.getByLabelText('Grupo de equipo IT01 fila 2') as HTMLSelectElement;
    fireEvent.change(screen.getByLabelText('Proceso IT01 fila 2'), {
      target: { value: PROCESO_SECUNDARIO_ID },
    });

    expect(grupo.value).toBe('');
  });
});

describe('costeo interno: solo Material y Otros (obs. cliente 2026-10-13)', () => {
  it('ofrece únicamente Material y Otros', () => {
    montar();

    expect(screen.getByLabelText('Costo Material')).toBeDefined();
    expect(screen.getByLabelText('Costo Otros')).toBeDefined();
    for (const retirada of ['Máquina', 'Mano de obra', 'Gastos directos', 'Subcontratación']) {
      expect(screen.queryByLabelText(`Costo ${retirada}`)).toBeNull();
    }
  });

  it('un costo histórico de categoría retirada se avisa y sigue sumando al total', () => {
    montar();

    const nota = screen.getByTestId('costos-categorias-retiradas');
    expect(nota.textContent).toContain('Máquina');
    expect(nota.textContent).toContain('$999.00');
  });

  it('al guardar envía solo Material y Otros; las categorías retiradas siguen sumando', async () => {
    vi.mocked(guardarCostoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { revisionId: REVISION_ID, itemId: null, costoTotal: 1074 },
    });
    montar();

    fireEvent.change(screen.getByLabelText('Costo Otros'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar costos' }));

    await waitFor(() => expect(guardarCostoRevisionAccion).toHaveBeenCalledTimes(1));
    expect(guardarCostoRevisionAccion).toHaveBeenCalledWith(
      expect.objectContaining({
        revisionId: REVISION_ID,
        itemId: null,
        costos: [
          { categoria: 'material', monto: 50 },
          { categoria: 'gastos_directos', monto: 25 },
        ],
      }),
    );
    expect(screen.getByTestId('costos-categorias-retiradas').textContent).toContain('$999.00');
  });
});

describe('validar: ruteo y costeo por proceso en rojo suave (obs. cliente 2026-10-13)', () => {
  const faltantes = (parcial: Partial<FaltantesValidacionPropuesta>): FaltantesValidacionPropuesta => ({
    sinItemsActivos: false,
    itemsSinPrecio: [],
    itemsSinRuteo: [],
    itemsSinCostear: [],
    operacionesConTarifaRespaldo: [],
    sinArchivos: false,
    confirmaciones: [],
    contenido: [],
    advertencias: [],
    mensajes: [],
    ...parcial,
  });

  it('un ítem sin ruteo se marca y explica qué agregar', () => {
    montar({ ruteo: [], faltantes: faltantes({ itemsSinRuteo: ['IT01'] }) });

    const mensaje = screen.getByTestId('faltante-ruteo-IT01');
    expect(mensaje.textContent).toMatch(/al menos un proceso/i);
    expect(mensaje.closest('[data-faltante]')?.getAttribute('data-faltante')).toBe('si');
  });

  it('un ruteo sin costear se marca y resalta el botón Costear ruteo', () => {
    montar({ faltantes: faltantes({ itemsSinCostear: ['IT01'] }) });

    expect(screen.getByTestId('faltante-costeo-IT01').textContent).toMatch(/Costear ruteo/);
    const boton = screen.getByRole('button', { name: 'Costear ruteo' });
    expect(boton.className).not.toContain('border-borde');
  });

  it('sin faltantes no hay marcas rojas', () => {
    montar();

    expect(screen.queryByTestId('faltante-ruteo-IT01')).toBeNull();
    expect(screen.queryByTestId('faltante-costeo-IT01')).toBeNull();
    expect(
      document.querySelector('[data-faltante="si"]'),
    ).toBeNull();
  });
});

describe('costeo interno: campos de texto libre con detalle (obs. cliente 2026-10-13)', () => {
  it('Material y Otros ya no son campos numéricos: aceptan lo que se teclea', () => {
    montar();

    for (const etiqueta of ['Costo Material', 'Costo Otros']) {
      const campo = screen.getByLabelText(etiqueta) as HTMLInputElement;
      expect(campo.type).toBe('text');
      expect(campo.getAttribute('inputmode')).toBe('decimal');
    }
  });

  it('interpreta «$1,250.50» como 1250.5 y guarda el detalle capturado', async () => {
    vi.mocked(guardarCostoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { revisionId: REVISION_ID, itemId: null, costoTotal: 1331 },
    });
    montar({ costos: [] });

    fireEvent.change(screen.getByLabelText('Costo Material'), { target: { value: '$1,250.50' } });
    fireEvent.change(screen.getByLabelText('Detalle de Material'), {
      target: { value: 'Acero A36 calibre 11' },
    });
    fireEvent.change(screen.getByLabelText('Costo Otros'), { target: { value: '80,5' } });
    fireEvent.change(screen.getByLabelText('Detalle de Otros'), { target: { value: 'Embalaje' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar costos' }));

    await waitFor(() => expect(guardarCostoRevisionAccion).toHaveBeenCalledTimes(1));
    expect(guardarCostoRevisionAccion).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: null,
        costos: [
          { categoria: 'material', monto: 1250.5, nota: 'Acero A36 calibre 11' },
          { categoria: 'gastos_directos', monto: 80.5, nota: 'Embalaje' },
        ],
      }),
    );
  });

  it('muestra el detalle ya guardado y no reenvía las categorías retiradas', async () => {
    vi.mocked(guardarCostoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { revisionId: REVISION_ID, itemId: null, costoTotal: 1049 },
    });
    montar({
      costos: [
        { id: 'c1', revisionId: REVISION_ID, categoria: 'material', monto: 50, nota: 'Lámina 3 mm' },
        { id: 'c2', revisionId: REVISION_ID, categoria: 'maquina', monto: 999, nota: 'Histórico' },
      ] as unknown as CostoRevisionPropuesta[],
    });

    expect((screen.getByLabelText('Detalle de Material') as HTMLInputElement).value).toBe('Lámina 3 mm');

    fireEvent.click(screen.getByRole('button', { name: 'Guardar costos' }));
    await waitFor(() => expect(guardarCostoRevisionAccion).toHaveBeenCalledTimes(1));
    expect(guardarCostoRevisionAccion).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: null,
        costos: [{ categoria: 'material', monto: 50, nota: 'Lámina 3 mm' }],
      }),
    );
    expect(screen.getByTestId('costos-categorias-retiradas').textContent).toContain('$999.00');
  });

  it('un monto que no es número se marca en rojo y no se envía', async () => {
    montar();

    fireEvent.change(screen.getByLabelText('Costo Material'), { target: { value: 'unos cuantos' } });

    const campo = screen.getByLabelText('Costo Material') as HTMLInputElement;
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.className).toContain('border-peligro');
    expect(screen.getByText('Escribe un monto válido, por ejemplo 1250.50.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar costos' }));
    expect(await screen.findByText(/Revisa el monto de Material/)).toBeDefined();
    expect(guardarCostoRevisionAccion).not.toHaveBeenCalled();
  });

  it('un campo vacío no es un error (la categoría simplemente no se guarda)', () => {
    montar({ costos: [] });

    expect(screen.getByLabelText('Costo Otros').getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByText('Escribe un monto válido, por ejemplo 1250.50.')).toBeNull();
  });
});

describe('ruteo: la tarifa dice de dónde sale (tarifario único)', () => {
  it('muestra la tarifa del grupo y su origen', () => {
    const catalogos: CatalogosPropuesta = {
      ...CATALOGOS,
      gruposEquipo: [
        {
          ...CATALOGOS.gruposEquipo[0]!,
          tarifaHora: 650,
          origenTarifa: 'Tarifa del grupo',
        },
      ],
    };
    montar({ catalogos });

    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain('$650.00/h');
    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain('Tarifa del grupo');
  });

  it('marca la tarifa de respaldo con advertencia visible', () => {
    const catalogos: CatalogosPropuesta = {
      ...CATALOGOS,
      gruposEquipo: [
        {
          ...CATALOGOS.gruposEquipo[0]!,
          sinTarifa: true,
          advertenciaTarifa: true,
          tarifaHora: 680,
          origenTarifa: 'Tarifa de respaldo (el grupo no tiene tarifa estándar)',
        },
      ],
    };
    montar({ catalogos });

    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain('Advertencia');
    expect(screen.getByTestId('origen-tarifa-IT01-1').textContent).toContain('Tarifa de respaldo');
  });

  it('sin tarifa explica dónde configurarla', () => {
    montar();

    fireEvent.change(screen.getByLabelText('Proceso IT01 fila 2'), {
      target: { value: PROCESO_SECUNDARIO_ID },
    });

    const aviso = screen.getByTestId('costo-estimado-IT01-2').textContent ?? '';
    expect(aviso).toContain('Sin tarifa configurada');
    expect(aviso).toContain('Elige el grupo de equipo; su tarifa viene del tarifario de Tarifas y costos.');
  });
});

describe('ruteo: horas válidas y salidas claras (aclaración cliente 2026-11-09)', () => {
  const faltantesRuteo = (
    parcial: Partial<FaltantesValidacionPropuesta>,
  ): FaltantesValidacionPropuesta => ({
    sinItemsActivos: false,
    itemsSinPrecio: [],
    itemsSinRuteo: [],
    itemsSinCostear: [],
    operacionesConTarifaRespaldo: [],
    sinArchivos: false,
    confirmaciones: [],
    contenido: [],
    advertencias: [],
    mensajes: [],
    ...parcial,
  });

  it('una operación con 0 horas se marca en rojo y no se envía', async () => {
    montar();

    fireEvent.change(screen.getByLabelText('Run horas IT01 fila 1'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ruteo' }));

    expect(await screen.findByText(/Revisa los tiempos marcados en rojo/)).toBeDefined();
    const campo = screen.getByLabelText('Run horas IT01 fila 1') as HTMLInputElement;
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.className).toContain('border-peligro');
    expect(
      screen.getByText('Debe ser mayor que 0: es el tiempo que genera el costo.'),
    ).toBeDefined();
    expect(editarRuteoItemAccion).not.toHaveBeenCalled();
  });

  it('al corregir el tiempo el error rojo desaparece', async () => {
    montar();

    const campo = screen.getByLabelText('Run horas IT01 fila 1') as HTMLInputElement;
    fireEvent.change(campo, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ruteo' }));
    await screen.findByText(/Revisa los tiempos marcados en rojo/);

    fireEvent.change(campo, { target: { value: '2.5' } });
    expect(campo.getAttribute('aria-invalid')).toBe('false');
    expect(campo.className).not.toContain('border-peligro');
  });

  it('un ruteo guardado sin costear se muestra en ámbar, no en verde', () => {
    montar({ faltantes: faltantesRuteo({ itemsSinCostear: ['IT01'] }) });

    const insignia = screen.getByTestId('ruteo-guardado-IT01');
    expect(insignia.textContent).toContain('falta costear');
    expect(insignia.className).toContain('advertencia');
  });

  it('un ruteo guardado y costeado se muestra en verde', () => {
    montar({ faltantes: faltantesRuteo({}) });

    const insignia = screen.getByTestId('ruteo-guardado-IT01');
    expect(insignia.textContent).toContain('guardado y costeado');
    expect(insignia.className).toContain('exito');
  });

  it('sin materiales avisa y enlaza directo a Materiales y costos', () => {
    montar();

    const aviso = screen.getByTestId('configuracion-pendiente-ruteo');
    expect(aviso.textContent).toContain('No hay materiales activos');
    expect(aviso.getAttribute('role')).toBeNull();
    const enlace = within(aviso).getByRole('link', { name: /Materiales y costos/ });
    expect(enlace.getAttribute('href')).toBe('/inventario');
  });

  it('sin tarifa enlaza directo a Tarifas y costos', () => {
    montar();

    fireEvent.change(screen.getByLabelText('Proceso IT01 fila 2'), {
      target: { value: PROCESO_SECUNDARIO_ID },
    });

    const celda = screen.getByTestId('costo-estimado-IT01-2');
    const enlace = within(celda).getByRole('link', { name: /Tarifas/ });
    expect(enlace.getAttribute('href')).toBe('/configuracion?pestana=tarifas');
  });
});

describe('costeo interno: varios costeos por ítem', () => {
  const costeoItem = [
    { id: 'c1', revisionId: REVISION_ID, itemId: ITEM_ID, categoria: 'material', monto: 40, nota: 'Acero', creadoEn: null },
    { id: 'c2', revisionId: REVISION_ID, itemId: ITEM_ID, categoria: 'gastos_directos', monto: 20, nota: 'Gas', creadoEn: null },
  ] as unknown as CostoRevisionPropuesta[];

  it('guarda el costeo del ítem, limpia los campos y lo muestra en la lista', async () => {
    vi.mocked(guardarCostoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { revisionId: REVISION_ID, itemId: ITEM_ID, costoTotal: 60 },
    });
    montar({ costos: [] });

    fireEvent.change(screen.getByTestId('item-costo'), { target: { value: ITEM_ID } });
    fireEvent.change(screen.getByLabelText('Costo Material'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Costo Otros'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar costos' }));

    await waitFor(() =>
      expect(guardarCostoRevisionAccion).toHaveBeenCalledWith(
        expect.objectContaining({
          revisionId: REVISION_ID,
          itemId: ITEM_ID,
          costos: [
            { categoria: 'material', monto: 40 },
            { categoria: 'gastos_directos', monto: 20 },
          ],
        }),
      ),
    );
    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Costo Otros') as HTMLInputElement).value).toBe('');
  });

  it('lista los costeos guardados y carga sus valores al editar', () => {
    montar({ costos: costeoItem });

    const lista = screen.getByTestId('lista-costos-guardados');
    expect(within(lista).getByTestId(`costo-guardado-${ITEM_ID}`).textContent).toContain('IT01');

    fireEvent.click(screen.getByTestId(`editar-costo-${ITEM_ID}`));
    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('40');
    expect((screen.getByLabelText('Detalle de Material') as HTMLInputElement).value).toBe('Acero');
    expect((screen.getByTestId('item-costo') as HTMLSelectElement).value).toBe(ITEM_ID);
  });

  it('elimina el costeo completo del ítem', async () => {
    vi.mocked(eliminarCostoRevisionAccion).mockResolvedValue({
      exito: true,
      datos: { revisionId: REVISION_ID, itemId: ITEM_ID, costoTotal: 0 },
    });
    montar({ costos: costeoItem });

    fireEvent.click(screen.getByTestId(`eliminar-costo-${ITEM_ID}`));

    await waitFor(() =>
      expect(eliminarCostoRevisionAccion).toHaveBeenCalledWith(
        expect.objectContaining({ revisionId: REVISION_ID, itemId: ITEM_ID }),
      ),
    );
    expect(await screen.findByText('Costeo eliminado.')).toBeDefined();
  });
});

describe('costeo DRAFT: sugerencia del costo vigente del material', () => {
  const MATERIAL_ID = '11111111-1111-4111-8111-111111111111';
  const itemConMaterial = { ...ITEM, materialId: MATERIAL_ID } as PropuestaItem;

  function catalogoConCosto(
    parcial: Partial<CatalogosPropuesta['materiales'][number]> = {},
  ): CatalogosPropuesta {
    return {
      ...CATALOGOS,
      materiales: [
        {
          id: MATERIAL_ID,
          codigo: 'AC-01',
          nombre: 'Acero',
          costoVigente: 1250.5,
          monedaCosto: 'MXN',
          fechaVigenciaCosto: '2026-11-20',
          ...parcial,
        },
      ],
    };
  }

  it('precarga el costo vigente al elegir un ítem con material y muestra su origen', () => {
    montar({ catalogos: catalogoConCosto(), items: [itemConMaterial] });

    fireEvent.change(screen.getByTestId('item-costo'), { target: { value: ITEM_ID } });

    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('12505');
    const sugerencia = screen.getByTestId('sugerencia-costo-material');
    expect(sugerencia.textContent).toContain('AC-01');
    expect(sugerencia.textContent).toContain('2026-11-20');
    expect(sugerencia.textContent).toContain('Puedes cambiarlo');
  });

  it('avisa de la moneda distinta sin convertir el monto sugerido', () => {
    montar({
      catalogos: catalogoConCosto({ monedaCosto: 'USD' }),
      items: [itemConMaterial],
    });

    fireEvent.change(screen.getByTestId('item-costo'), { target: { value: ITEM_ID } });

    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('12505');
    const aviso = screen.getByTestId('aviso-moneda-costo-material');
    expect(aviso.textContent).toContain('USD');
    expect(aviso.textContent).toContain('MXN');
    expect(aviso.textContent).toContain('sin');
    expect(aviso.textContent).toContain('conversión automática');
  });

  it('permite volver a aplicar la sugerencia si el usuario limpió el campo', () => {
    montar({ catalogos: catalogoConCosto(), items: [itemConMaterial] });

    fireEvent.change(screen.getByTestId('item-costo'), { target: { value: ITEM_ID } });
    fireEvent.change(screen.getByLabelText('Costo Material'), { target: { value: '' } });
    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Usar costo vigente del material' }));
    expect((screen.getByLabelText('Costo Material') as HTMLInputElement).value).toBe('12505');
  });

  it('sin permiso de costo no expone la sugerencia', () => {
    montar({
      catalogos: catalogoConCosto(),
      items: [itemConMaterial],
      permisos: { ...PERMISOS, editarCosto: false },
    });

    expect(screen.queryByTestId('sugerencia-costo-material')).toBeNull();
    expect(screen.getByTestId('item-costo').hasAttribute('disabled')).toBe(true);
  });
});
