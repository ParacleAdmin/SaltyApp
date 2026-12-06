/**
 * The service operator's overview (/api/operator): which communities use the app, how big they
 * are, who runs them and when anything last happened in them, so the operator can tell which
 * churches are active. Deliberately nothing from inside a community: no member lists,
 * attendance, posts, prayers or finances. To help inside one, its admin invites the operator.
 *
 * Operators are the accounts whose e-mail is in the OPERATOR_EMAILS setting (comma-separated):
 * an environment variable for the Node server, a function secret on Supabase. Nobody can make
 * themselves one from inside the app.
 */
import { Router } from 'express';
import { q } from './db.js';
import { operatorEmails } from './platform.js';
import { addDays, fail, localDate } from './util.js';

export function isOperator(user) {
  const email = user?.email?.toLowerCase();
  if (!email) return false;
  return String(operatorEmails() || '')
    .split(/[\s,]+/)
    .some((e) => e.toLowerCase() === email);
}

/** The user as the API returns it, marked when it is an operator (the app then links the overview). */
export const withOperator = (user) => (user && isOperator(user) ? { ...user, operator: true } : user);

/** When anything was last added or changed in each community. Timestamps only, never content. */
const LAST_ACTIVITY = `
  SELECT community_id, MAX(ts) AS last_at FROM (
    SELECT id AS community_id, created_at AS ts FROM communities
    UNION ALL SELECT community_id, joined_at FROM memberships
    UNION ALL SELECT community_id, created_at FROM members
    UNION ALL SELECT community_id, created_at FROM services
    UNION ALL SELECT s.community_id, a.checked_at FROM attendance a JOIN services s ON s.id = a.service_id
    UNION ALL SELECT community_id, updated_at FROM bulletins
    UNION ALL SELECT community_id, created_at FROM qts
    UNION ALL SELECT community_id, created_at FROM posts
    UNION ALL SELECT community_id, created_at FROM prayers
    UNION ALL SELECT community_id, created_at FROM events
    UNION ALL SELECT community_id, created_at FROM finance
  ) t GROUP BY community_id`;

/** Whole days from one YYYY-MM-DD date to another. */
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

export const operatorRouter = Router();

operatorRouter.use((req, _res, next) => {
  if (!req.user) fail(401, '로그인이 필요해요.');
  if (!req.user.operator) fail(403, '운영자만 볼 수 있어요.');
  next();
});

operatorRouter.get('/overview', async (_req, res) => {
  const today = localDate();
  const communities = await q.all(
    `SELECT c.id, c.name, c.church_name, c.kind, c.created_at,
       (SELECT COUNT(*) FROM memberships ms WHERE ms.community_id = c.id) AS accounts,
       (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id AND m.archived = 0) AS members
     FROM communities c`,
  );
  const admins = await q.all(
    `SELECT ms.community_id, u.name, u.email FROM memberships ms JOIN users u ON u.id = ms.user_id
     WHERE ms.role = 'admin' ORDER BY ms.joined_at`,
  );
  const lastAt = new Map((await q.all(LAST_ACTIVITY)).map((r) => [Number(r.community_id), r.last_at]));
  const users = (await q.get('SELECT COUNT(*) AS n FROM users')).n;
  const newUsers = (await q.get('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', addDays(today, -30))).n;

  const list = communities
    .map((c) => {
      const last = lastAt.get(Number(c.id)) || c.created_at;
      return {
        ...c,
        admins: admins.filter((a) => Number(a.community_id) === Number(c.id)).map(({ name, email }) => ({ name, email })),
        last_active_at: last,
        idle_days: Math.max(0, daysBetween(last.slice(0, 10), today)),
      };
    })
    .sort((a, b) => b.last_active_at.localeCompare(a.last_active_at));

  res.json({
    today,
    totals: {
      communities: list.length,
      active_30d: list.filter((c) => c.idle_days <= 30).length,
      users,
      new_users_30d: newUsers,
    },
    communities: list,
  });
});
