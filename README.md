# ORCA MFG ERP v2

ERP de CC Manufacturing Group / Mi Robot Centro CNC para cotización, órdenes, planeación, producción, entregas, finanzas y tesorería. Next.js + TypeScript + Supabase/PostgreSQL.

## Estado actual

El sistema está **en producción** y cubre el ciclo completo de manufactura: comercial (RFQ, pipeline y propuestas), órdenes, planeación y capacidad, piso de taller, entregas, cobranza, tesorería, compras, gastos, facturación interna, dashboard por rol y configuración maestra.

- El detalle operativo vigente está en [`docs/estado-actual.md`](docs/estado-actual.md).
- Producción: `https://erp-cc.cc-manufacturing.workers.dev` (Cloudflare Workers; Vercel quedó retirado).
- El agente con control fusiona cada PR cuando **todas** las capas de CI/CD de GitHub y los gates locales están en verde, aplica las migraciones en Supabase remoto (en orden y registrando el ledger) y despliega en Cloudflare Workers; el PO puede ejecutar cualquiera de esos pasos cuando lo prefiera. Las migraciones nuevas se crean y validan **solo en local** antes de aplicarse.
- El ERP no timbra CFDI; el alcance fiscal sigue pendiente de decisión.

## Stack

- Next.js 16 (App Router), React 19, TypeScript estricto y Tailwind CSS v4.
- Supabase: PostgreSQL, Auth, Storage, Realtime, RLS y pgTAP.
- TanStack Query, Zustand, Zod y React Hook Form.
- Vitest, Testing Library, Playwright y pgTAP.

Las versiones exactas están en [`docs/tecnologias.md`](docs/tecnologias.md).

## Puesta en marcha

Requisitos: Node 24, pnpm 11, Docker y Supabase CLI.

```bash
pnpm install --frozen-lockfile
supabase start
supabase migration up --local
pnpm dev
```

La app queda en `http://localhost:3000`. Las variables locales salen del stack de Supabase (`supabase status`); no uses credenciales de producción para pruebas que mutan datos. La plantilla para `pnpm dev` es `.env.example`; para Cloudflare Workers usa `.dev.vars.example`. El build de Workers exige `NEXT_PUBLIC_SITIO_URL`, `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`: se inlinean en el bundle y `scripts/verificar-sitio-url.mjs` falla si faltan o si la URL apunta a Vercel. Desde un worktree, copia `.env.local` de la raíz o exporta las tres variables antes de `pnpm preview`/`deploy`/`upload`.

## Comandos de verificación

```bash
pnpm typecheck          # TypeScript
pnpm lint               # ESLint
pnpm test               # Vitest (tests/unitarias)
pnpm build              # build de Next.js
supabase test db        # pgTAP
pnpm exec playwright test tests/e2e/<spec>.spec.ts   # E2E contra loopback
```

Los gates y el cierre de una tanda están en `.agents/skills/cerrar-tanda/` y `.agents/skills/orca-ejecutar-tanda/`. Antes de tocar migraciones, CI o E2E, lee `docs/CUELLOS-DE-BOTELLA.md`.

## Mapa del código

- `src/app/` — rutas y páginas (RSC).
- `src/modulos/` — dominio por módulo (componentes, acciones, servicios, tipos, validaciones).
- `src/compartido/` — tipos, utilidades y UI compartida.
- `src/nucleo/` — autenticación, Supabase, permisos, IA y correo.
- `supabase/migrations/` — esquema y RPC; `supabase/tests/` — pgTAP.
- `tests/unitarias/`, `tests/integracion/`, `tests/e2e/`.
- `content/docs/` — documentación que se muestra dentro del producto.

## Documentación

- [`docs/README.md`](docs/README.md) — índice de la documentación del sistema.
- [`docs/estado-actual.md`](docs/estado-actual.md) — qué está operativo y qué queda pendiente.
- [`docs/arquitectura.md`](docs/arquitectura.md) — capas, seguridad, concurrencia y flujos críticos.
- [`docs/tecnologias.md`](docs/tecnologias.md) — stack frontend, backend, pruebas e infraestructura.
- [`docs/apis.md`](docs/apis.md) — Server Actions, RPCs, integraciones y reglas de contrato.
- [`docs/contexto.md`](docs/contexto.md) y [`docs/alcance.md`](docs/alcance.md) — negocio, flujo, límites y decisiones pendientes.
- [`docs/CUELLOS-DE-BOTELLA.md`](docs/CUELLOS-DE-BOTELLA.md) — fallos que ya costaron ciclos y cómo evitarlos.
- `AGENTS.md` — autoridad, roles y reglas de ingeniería.
- `.ai-shared/memory/` — estado y decisiones de los agentes; `.ai-shared/context/` — contexto estable.

## Reglas de integración

- Una rama por cambio desde `origin/main`; PR con todas las capas de CI/CD de GitHub y los gates locales en verde; **el agente con control también fusiona el PR**, aplica las migraciones remotas y despliega (el PO puede hacerlo cuando prefiera).
- Nunca `git add -A`, `push --force`, `--no-verify` ni `supabase db push` sin reconciliar el ledger.
- No se versionan `.env` reales, evidencia local de pruebas ni archivos `scratch-*`.
- Las respuestas registradas del cliente mandan sobre los defaults de las fichas.
