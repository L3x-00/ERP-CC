/**
 * Worker de cron: pausa de jornada excedida (C27).
 *
 * Cada 5 minutos llama al endpoint del ERP, que es quien valida el secreto y
 * ejecuta la RPC `pausar_sesiones_jornada_excedida`. Este Worker no tiene lógica
 * de negocio ni acceso a Supabase: si el ERP responde distinto de 2xx, lanza
 * para que Cloudflare registre el fallo del cron.
 *
 * `CRON_SECRET` se configura con `wrangler secret put` y NUNCA en `vars` del
 * `wrangler.jsonc`, que se versiona en git.
 */

export interface Env {
  /** Base pública del ERP, sin barra final (p. ej. https://erp-cc.example). */
  ERP_URL: string;
  /** Secreto compartido con el endpoint; siempre como secreto del Worker. */
  CRON_SECRET: string;
}

const RUTA_PAUSA = '/api/cron/pausa-jornada';
const TIEMPO_LIMITE_MS = 30_000;

export default {
  async scheduled(_event: unknown, env: Env, _ctx: unknown): Promise<void> {
    const url = `${env.ERP_URL.replace(/\/$/, '')}${RUTA_PAUSA}`;

    const respuesta = await fetch(url, {
      method: 'POST',
      headers: { 'x-cron-secret': env.CRON_SECRET },
      signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(`pausa-jornada respondió ${respuesta.status}: ${detalle.slice(0, 200)}`);
    }
  },
};
