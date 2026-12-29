// G2 apply step: throwaway databases only. The migration itself has no guard,
// because it must stay applicable to the real database later (design 13.2).
import { readFileSync } from 'node:fs';
import { buildSetup } from '../local/build.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
export const MIGRATION = '20261229000300_case_store.sql';

export async function assertThrowaway(client) {
  const { rows: [r] } = await client.query(`select current_database() as db,
    current_setting('server_version_num')::int as version,
    exists (select 1 from pg_catalog.pg_database where datname = 'clinova_dev') as own`);
  if (!/^clinova_g2_[a-z0-9_]+$/.test(r.db)) throw new Error(`Refused: database "${r.db}" is not named clinova_g2_*`);
  if (r.own) throw new Error('Refused: this server holds clinova_dev, so it is not a throwaway server');
  if (r.version < 170000) throw new Error(`Refused: PostgreSQL 17 or newer is required (server_version_num ${r.version})`);
  return r.db;
}

async function inTransaction(client, sql) {
  await client.query('begin');
  try { await client.query(sql); await client.query('commit'); }
  catch (cause) { await client.query('rollback'); throw cause; }
}

export async function applyBase(client) {
  const db = await assertThrowaway(client);
  // setup.sql carries its own transaction. Only the database name differs from the local setup.
  try { await client.query(buildSetup().replaceAll('clinova_dev', db)); }
  catch (cause) { await client.query('rollback'); throw cause; }
}

export async function applyRoles(client) {
  await assertThrowaway(client);
  await inTransaction(client, read('./roles.sql'));
}

export async function applyCaseStore(client) {
  await assertThrowaway(client);
  await inTransaction(client, read(`../../supabase/migrations/${MIGRATION}`));
}
