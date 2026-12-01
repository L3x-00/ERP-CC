import type { AlmacenKV } from '@/compartido/cache/kv-cache';

/**
 * Bindings de Cloudflare que declara `wrangler.jsonc`.
 *
 * `cloudflare-env.d.ts` se genera con `pnpm cf-typegen` pero está ignorado por
 * git y excluido de `tsconfig`, así que el tipo `CloudflareEnv` que publica
 * `@opennextjs/cloudflare` no conoce nuestros bindings. Esta declaración es la
 * que entra al proyecto: si se añade un binding en `wrangler.jsonc`, se añade
 * aquí con su subconjunto de API.
 */
declare global {
  interface CloudflareEnv {
    /** Namespace KV de catálogos (`ERP_KV` en `wrangler.jsonc`). */
    ERP_KV?: AlmacenKV;
  }
}

export {};
