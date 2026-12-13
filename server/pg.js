/**
 * Lets the route code written for SQLite (`?` placeholders, `q.run(...).id`) run on Postgres.
 * Shared by the Supabase Edge Function (server/edge/db.js) and the local Postgres tests.
 */

/** Tables whose primary key is not an `id` column. */
const NO_ID = new Set(['memberships', 'attendance', 'reactions', 'prayer_marks', 'sessions', 'member_teams', 'member_units', 'org_members', 'member_tags', 'chat_reads', 'routine_logs', 'event_audience', 'platform_settings']);

/** `?` → `$1, $2, …`, leaving question marks inside '…' strings alone. */
export function toPg(sql) {
  let n = 0;
  let quoted = false;
  let out = '';
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${++n}` : ch;
  }
  return out;
}

/** INSERTs report the new row's id like SQLite's lastInsertRowid. */
export function withReturningId(sql) {
  const m = /^\s*INSERT\s+INTO\s+(\w+)/i.exec(sql);
  if (!m || NO_ID.has(m[1].toLowerCase()) || /\bRETURNING\b/i.test(sql)) return sql;
  return `${sql.trimEnd()} RETURNING id`;
}

/** Same value rules as the SQLite helpers; numbers Postgres can't take as an id become NULL (no match). */
export const cleanParams = (params) =>
  params.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number' && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))) return null;
    return v;
  });

/**
 * Builds the q helpers from `exec(text, params) → { rows, count }`.
 * Integer results (COUNT, SUM, bigint ids) must already come back as numbers.
 */
export function makeQ(exec) {
  return {
    get: async (sql, ...p) => (await exec(toPg(sql), cleanParams(p))).rows[0],
    all: async (sql, ...p) => (await exec(toPg(sql), cleanParams(p))).rows,
    run: async (sql, ...p) => {
      const r = await exec(toPg(withReturningId(sql)), cleanParams(p));
      return { changes: r.count, id: r.rows[0]?.id ?? 0 };
    },
  };
}
