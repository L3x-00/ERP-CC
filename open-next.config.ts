import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({
  // Caché incremental opcional en R2. Descomentar junto con el binding/r2 en
  // wrangler.jsonc si se habilita ISR o rutas cacheadas en producción.
  // import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
  // incrementalCache: r2IncrementalCache,
});
