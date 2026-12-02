# Plan — CI resiliente al registro de Supabase (2026-12-02)

**Nivel: T1 — Bajo.** Solo `.github/actions/preparar-supabase/action.yml` y
documentación. Sin producto, esquema, RLS, permisos ni migración.

- **Rama:** `fix/ci-supabase-ghcr-resiliente-2026-12-02`, desde `fdc62411`.

## Evidencia (fallo real)

Dos corridas del run de `main` posterior al merge de #398 (`fdc62411`,
run `46936199303`) fallaron en el shard 4 de E2E, no en una prueba:

```
Error response from daemon: Get "https://ghcr.io/v2/": EOF
##[error]Process completed with exit code 1.
failed to inspect container health: No such container: supabase_db_ERP-CC
```

El error ocurre en el paso **"Autenticar descargas públicas de Supabase"**
(`docker login ghcr.io`), que era obligatorio. Los shards 1–3 y las capas de
tipos, unitarias, pgTAP e integración terminaron en verde. Es un fallo de
registro externo (GHCR), no de código.

## Causa

1. El `docker login` era fatal aunque la autenticación solo evita el límite
   anónimo; sin él, la precarga y `supabase start` pueden usar el respaldo
   (`public.ecr.aws`).
2. La precarga solo intentaba GHCR; si GHCR devolvía EOF, dejaba el trabajo a
   `supabase start`, que volvía a salir a la red.
3. `supabase start` no reintentaba un pull transitorio.

## Cambio

- El login degrada a `::warning::` y el job continúa.
- La precarga intenta GHCR y, si falla, descarga el mismo tag de
  `public.ecr.aws` y lo etiqueta como `ghcr.io/supabase/<tag>`: el CLI lo
  encuentra local aunque GHCR siga caído.
- `supabase start` se reintenta hasta 3 veces con `supabase stop --no-backup`
  entre intentos y espera creciente; el último fallo conserva `docker ps -a`.

## Verificación

- `bash -n` sobre los cuatro `run` del composite (Git Bash local).
- Parseo YAML con el paquete `yaml`.
- El propio run de CI del PR es la prueba de integración: con GHCR caído debe
  pasar por ECR; con GHCR sano, por GHCR.
- Sin migración ni despliegue (no cambia la app).
