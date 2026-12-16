import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const carpeta = 'supabase/migrations/';
const archivos = readdirSync(carpeta).filter(f => /^(2026121520|2026121601)/.test(f));
it.each(archivos)('cierra cada cuerpo SQL en %s', archivo => {
  const sql = readFileSync(carpeta + archivo, 'utf8');
  const marcas = sql.match(/\$(?:function)?\$/g) ?? [];
  expect(sql).not.toMatch(/end;\s*\$;/i);
  expect(marcas.length).toBe(2 * (sql.match(/create (or replace )?function /gi)?.length ?? 0));
  for (let i=0; i<marcas.length; i+=2) expect(marcas[i]).toBe(marcas[i+1]);
});
