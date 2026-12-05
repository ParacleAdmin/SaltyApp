import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA, migrate } from './schema.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec('PRAGMA foreign_keys = ON;');

db.exec(SCHEMA);

const clean = (params) =>
  params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

// The helpers are async so the same route code also runs on Postgres (Supabase).
// SQLite has one connection, so while a transaction is open, queries from other
// requests wait until it ends instead of landing inside it.
const inTx = new AsyncLocalStorage();
let busy = null;
async function myTurn() {
  if (inTx.getStore()) return;
  while (busy) await busy;
}

/** Small helpers around node:sqlite prepared statements. */
export const q = {
  get: async (sql, ...p) => {
    await myTurn();
    return db.prepare(sql).get(...clean(p));
  },
  all: async (sql, ...p) => {
    await myTurn();
    return db.prepare(sql).all(...clean(p));
  },
  run: async (sql, ...p) => {
    await myTurn();
    const r = db.prepare(sql).run(...clean(p));
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  },
};

await migrate(q);

/** Runs `fn` in a transaction; rolls back when it throws. */
export async function tx(fn) {
  if (inTx.getStore()) return fn();
  while (busy) await busy;
  let done;
  busy = new Promise((r) => (done = r));
  db.exec('BEGIN');
  try {
    const r = await inTx.run(true, fn);
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    busy = null;
    done();
  }
}
