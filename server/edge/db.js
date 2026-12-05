/**
 * Supabase replacement for server/db.js: the same async `q` / `tx` helpers on Postgres,
 * through the database URL Supabase gives every Edge Function.
 */
import postgres from 'npm:postgres@3.4.10';
import { AsyncLocalStorage } from 'node:async_hooks';
import { makeQ } from '../pg.js';
import { env } from './env.js';

const toNumber = { serialize: (x) => String(x), parse: (x) => Number(x) };

const sql = postgres(env('SUPABASE_DB_URL'), {
  prepare: false, // works through Supabase's transaction pooler too
  max: Number(env('DB_POOL_SIZE') || 4),
  idle_timeout: 20,
  onnotice: () => {},
  // COUNT(), SUM() and bigint ids come back as numbers, like SQLite.
  types: {
    int8: { to: 20, from: [20], ...toNumber },
    numeric: { to: 1700, from: [1700], ...toNumber },
  },
});

// Queries inside tx() must use the transaction's connection.
const current = new AsyncLocalStorage();

export const q = makeQ(async (text, params) => {
  const rows = await (current.getStore() || sql).unsafe(text, params);
  return { rows, count: rows.count };
});

/** Runs `fn` in a transaction; rolls back when it throws. */
export async function tx(fn) {
  if (current.getStore()) return fn();
  return sql.begin((t) => current.run(t, fn));
}
