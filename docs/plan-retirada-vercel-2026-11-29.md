# Plan: retirada de Vercel — 2026-11-29

## Objetivo

Quitar toda la configuración y las dependencias de Vercel del repositorio ahora que el destino es Cloudflare Workers (`https://erp-cc.cc-manufacturing.workers.dev/`). No se toca nada de la aplicación fuera de esos puntos.

## Hallazgos (investigación, solo lectura)

| Punto | Archivo:línea | Tratamiento |
|---|---|---|
| Fallback de URL para correos | `src/modulos/comentarios/servicios/notificar-menciones-correo.ts:56-68` (`VERCEL_URL`) | Eliminar; la única fuente es `NEXT_PUBLIC_SITIO_URL` |
| Consumidor real sin `sitioUrl` | `src/modulos/comentarios/acciones/agregar-comentario.ts:70-75` | Verificar que el Worker enlaza `NEXT_PUBLIC_SITIO_URL`; sin él los correos salen sin enlace |
| Identificador de rate limit | `src/nucleo/autenticacion/limitar-intentos.ts:8-38` (`x-vercel-forwarded-for`) | Extraer helper puro y usar `cf-connecting-ip`, cabecera fijada por Cloudflare |
| Plantillas de entorno | `.env.example:3,13`, `.dev.vars.example`, `README.md:33`, `docs/tecnologias.md:73` | `.env.example` queda para `pnpm dev`; `.dev.vars.example` es la del Worker |
| Ignorados | `.gitignore:71-74` (`.vercel`) | Eliminar el bloque; no existe `.vercel` local |
| Documentación viva | `docs/tecnologias.md:57`, `CLAUDE.md` (hosting, gitignored) | Cloudflare Workers + URL desplegada |
| Expediente histórico | `REPORTE_E2E_ORCA_20261117.md`, comentario de migración `20260924001000` | Se conservan: evidencia, no configuración |
| Check de GitHub | Integración `Vercel` en PR checks | Fuera del repo: el PO debe desinstalar la GitHub App |

## Cuestionamiento adversarial (ciclo 1)

Revisor con contexto fresco, prompt «encuentra fallos; no valides». Hallazgos incorporados:

1. El criterio de grep era autorreferencial porque este plan menciona Vercel → se acota con pathspec y se declaran las excepciones.
2. `agregar-comentario.ts` llama al correo sin `sitioUrl`: hay que verificar el binding de la variable en el Worker, no solo borrar el fallback.
3. `cf-connecting-ip` no abre suplantación (la fija Cloudflare y XFF se lee por el último salto), pero hay que probar el caso adversario con cabeceras inyectadas.
4. El plan nombraba una función inexistente → se crea `identificadorDeCabeceras` extractable y testeable.
5. Quedaba un comentario con «Vercel» en `limitar-intentos.ts:10` → incluido.
6. `CLAUDE.md` está gitignored y ya actualizado → fuera del alcance versionado; se registra en memoria local.
7. Faltaba decidir la plantilla canónica → `.dev.vars.example` para Workers, `.env.example` para desarrollo local.
8. Faltaban `cross-review` y registro durable → se añaden a la verificación.

Sin hallazgos que exigieran revertir el enfoque. No hubo segundo ciclo de plan: los 8 puntos quedaron resueltos antes de escribir código.

### Cross-review del diff (tras implementar)

Revisión independiente del diff, clasificada:

| Hallazgo | Clasificación | Resolución |
|---|---|---|
| `x-real-ip` se trataba como cabecera de plataforma | **HIGH** | Eliminada de la cadena; solo `cf-connecting-ip`. Test actualizado y añadido caso que comprueba que `x-real-ip` se rechaza |
| Sin fuente versionada de `NEXT_PUBLIC_SITIO_URL` en el build | **HIGH** | `scripts/verificar-sitio-url.mjs` encabeza `preview`/`deploy`/`upload` y falla si la URL falta o no es https; README y tecnologías lo explican |
| Tests de helper puro sin comprobar cableado | **MEDIUM** | Test que mockea `next/headers` y verifica `obtenerIdentificadorSolicitante()` |
| `public/vercel.svg` sin usar | **LOW** | Eliminado |
| Cambio de clave de rate limit sin migración | **LOW** | Documentado como reset aceptado en CUELLOS §90 |
| `pnpm lint` completo terminó en OOM (~4 GB) | Ruido de entorno | Se usó ESLint acotado a los archivos del diff: 0 errores |

Tras corregir los dos HIGH, se repitieron tsc, ESLint y las unitarias.

## Criterios de aceptación

1. `git grep -i vercel` sobre archivos versionados solo devuelve: este plan, el expediente E2E histórico, el comentario de la migración ya aplicada, la frase de `docs/tecnologias.md` que declara la retirada y los tests que prueban que la variable se ignora. Ninguna configuración activa.
2. `resolverSitioPublico()` ignora `VERCEL_URL` y usa solo `NEXT_PUBLIC_SITIO_URL`.
3. El rate limit usa `cf-connecting-ip` y conserva la defensa contra XFF inyectado (prueba adversaria incluida).
4. Tipos, lint y unitarias en verde; sin cambios de esquema ni migraciones.
5. Revisión cruzada del diff y registro en memoria local.

## Verificación

- Unitarias nuevas: `resolverSitioPublico` (con/sin variable, con `VERCEL_URL`) e `identificadorDeCabeceras` (Cloudflare, XFF inyectado, `x-real-ip`, sin cabeceras).
- `pnpm typecheck`, `pnpm lint`, `pnpm test` y escaneo de mojibake.
- `cross-review` del diff (toca un control de seguridad).
- Pendiente del PO: smoke en preview con `cf-connecting-ip` real y comprobar el binding de `NEXT_PUBLIC_SITIO_URL` en el Worker.

## Exclusiones

- No se borra el informe E2E histórico ni se reescribe la migración aplicada.
- No se ejecuta ninguna acción en Vercel ni se toca la integración de GitHub (requiere UI del PO).
- `CLAUDE.md`/`AGENTS.md` están gitignored; su cambio es local a la sesión.
