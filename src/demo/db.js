/**
 * Browser replacement for server/db.js (demo build only): SQLite compiled to WebAssembly (sql.js),
 * saved to IndexedDB after every change. Exposes the same `q` / `tx` helpers as the Node version.
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { SCHEMA, migrate } from '../../server/schema.js';
import { clearAll, loadBytes, saveBytes } from './store.js';

const KEY = 'app.db';
const SQL = await initSqlJs({ locateFile: () => wasmUrl });
const saved = await loadBytes(KEY);
export let db = saved ? new SQL.Database(saved) : new SQL.Database();
db.exec('PRAGMA foreign_keys = ON;');
db.exec(SCHEMA);

const clean = (params) =>
  params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

function rows(sql, params, limit = Infinity) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(clean(params));
    const out = [];
    while (out.length < limit && stmt.step()) out.push(stmt.getAsObject());
    return out;
  } finally {
    stmt.free();
  }
}

// Async like the Postgres helpers. backend.js runs one request at a time, so nothing
// from another request can land inside a transaction.
export const q = {
  get: async (sql, ...p) => rows(sql, p, 1)[0],
  all: async (sql, ...p) => rows(sql, p),
  run: async (sql, ...p) => {
    db.run(sql, clean(p));
    const changes = db.getRowsModified();
    const id = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    return { changes, id: Number(id) };
  },
};

await migrate(q);

let depth = 0;
export async function tx(fn) {
  if (depth) return fn();
  depth++;
  db.exec('BEGIN');
  try {
    const r = await fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

// Each open window has its own copy of the database. When one saves, the others reload
// from IndexedDB before their next request, so a second window can't overwrite newer data.
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('saltybank-demo-db') : null;
let stale = false;
channel?.addEventListener('message', (e) => {
  if (e.data === 'saved') stale = true;
});

let timer = null;
/** Saves the database to IndexedDB shortly after a change. */
export function persistSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const bytes = db.export(); // export() resets pragmas, so turn foreign keys back on
    db.exec('PRAGMA foreign_keys = ON;');
    saveBytes(KEY, bytes)
      .then(() => channel?.postMessage('saved'))
      .catch((e) => console.warn('데모 데이터 저장 실패', e));
  }, 250);
}

/** Picks up changes another window saved. Called before each request. */
export async function syncFromOtherWindows() {
  if (!stale || timer) return; // with our own save pending, ours is the newest copy
  stale = false;
  const bytes = await loadBytes(KEY);
  if (!bytes) return;
  db.close();
  db = new SQL.Database(bytes);
  db.exec('PRAGMA foreign_keys = ON;');
}

export async function resetDemoData() {
  clearTimeout(timer);
  await clearAll();
}
