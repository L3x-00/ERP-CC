# Plan: README, URLs retiradas de Vercel y guarda de build — 2026-12-01

## Encargo

Cerrar los pendientes que dejó el despliegue del PR #393:

1. Incluir en un commit los cambios del PO en `README.md` (regla de integración: el agente con control también fusiona el PR).
2. Quitar las URL antiguas de Vercel del repositorio; la producción vive en `https://erp-cc.cc-manufacturing.workers.dev`.
3. Evitar que vuelva a desplegarse un build sin las variables `NEXT_PUBLIC_*`, que dejó la web completa en 500.

## Clasificación

T2 (toca una guarda de build y documentación de proceso; no toca reglas de negocio, migraciones ni UI del ERP).

## Alcance

- `README.md`: URL de producción, reglas de integración reconciliadas con `AGENTS.md`, requisitos del build de Workers.
- `scripts/verificar-sitio-url.mjs`: carga `.env.local` si existe, exige `NEXT_PUBLIC_SITIO_URL`, `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`, y rechaza dominios `*.vercel.app`.
- `docs/CUELLOS-DE-BOTELLA.md`: entrada 109 con la causa real del 500.
- `REPORTE_E2E_ORCA_20261117.md`: marcar que la URL de Vercel es histórica y está retirada.
- `tests/unitarias/comentarios-menciones-correo.test.ts`: el valor de `VERCEL_URL` deja de ser un dominio real.
- `.env.local` local (no versionado): `NEXT_PUBLIC_SITIO_URL` apunta ya a Cloudflare.

## Exclusiones

- No se elimina el Worker `erp-cron-pausa-jornada`: es el cron de producción de la pausa por jornada (C27). El PO confirmó mantenerlo.
- No se toca ningún `docs/*.md` sin rastrear del árbol de trabajo del PO.
- No se tocan reglas de negocio, RPC, migraciones ni pantallas.

## Decisiones

- La regla del `README` se reconcilia a favor de `AGENTS.md`: el agente con control fusiona cuando todas las capas de CI/CD y los gates están en verde; el PO puede hacerlo cuando prefiera. No se commitea «El PO fusiona cada PR» porque contradiría `AGENTS.md`.
- La guarda de build no reemplaza la carga de `.env.local` que hace Next: solo verifica antes de compilar y falla temprano, para que nadie despliegue un bundle sin URL o sin clave anónima.
- Las menciones históricas a Vercel en `REPORTE_E2E_ORCA_20261117.md` se conservan como registro de lo que se ejecutó esa fecha, anotando que la plataforma está retirada.

## Verificación

- `node scripts/verificar-sitio-url.mjs` sin `.env.local` → falla enumerando las tres variables.
- Con `.env.local` → pasa y muestra la URL inlinada.
- Con `NEXT_PUBLIC_SITIO_URL=https://erp-cc-flame.vercel.app` → falla por dominio retirado.
- `pnpm vitest run tests/unitarias/comentarios-menciones-correo.test.ts`.
- `pnpm exec tsc --noEmit` y `pnpm lint` sobre los archivos tocados.
- `git grep -n "vercel\\.app"` solo debe devolver la guarda y las notas históricas.
- GET real a `/`, `/login` y `/operador/mi-panel` en producción → 200.
