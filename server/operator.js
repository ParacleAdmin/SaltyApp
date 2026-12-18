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
import { mailKey, operatorEmails } from './platform.js';
import { addDays, fail, localDate } from './util.js';

function isOperator(user) {
  const email = user?.email?.toLowerCase();
  if (!email) return false;
  return String(operatorEmails() || '')
    .split(/[\s,]+/)
    .some((e) => e.toLowerCase() === email);
}

/** The user as the API returns it, marked when it is an operator (the app then links the overview). */
/** The operators' e-mail addresses. */
const operatorList = () =>
  String(operatorEmails() || '')
    .split(/[\s,]+/)
    .filter(Boolean);

/**
 * Tells the operators by e-mail (through Resend, when RESEND_API_KEY is set). It never fails the request that
 * caused it: whatever goes wrong here is only logged. Resend's test sender can mail only the owner of the Resend account.
 */
export async function sendOperatorMail(subject, text) {
  const key = mailKey();
  const to = operatorList();
  if (!key) return { ok: false, error: '메일 서비스 키(RESEND_API_KEY)가 설정되어 있지 않아요.' };
  if (!to.length) return { ok: false, error: '받는 사람(OPERATOR_EMAILS)이 설정되어 있지 않아요.' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'SaltyApp <onboarding@resend.dev>', to, subject, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return { ok: true, to };
    const detail = await r.text().catch(() => '');
    console.warn('operator mail failed', r.status, detail);
    let message = '';
    try {
      message = JSON.parse(detail).message || '';
    } catch {
      /* not JSON */
    }
    return { ok: false, error: `메일 서비스가 거절했어요 (${r.status}) ${message}`.trim() };
  } catch (e) {
    console.warn('operator mail failed', e?.message);
    return { ok: false, error: `메일을 보내지 못했어요: ${e?.message || e}` };
  }
}

export async function notifyOperators(subject, text) {
  await sendOperatorMail(subject, text);
}

/* ---------- platform settings (table platform_settings; before it exists the defaults hold) ---------- */

const SETTING_DEFAULTS = { signup_open: '1', signup_approval: '1' };

export async function platformSetting(key) {
  try {
    const row = await q.get('SELECT value FROM platform_settings WHERE key = ?', key);
    return row ? row.value : SETTING_DEFAULTS[key];
  } catch {
    return SETTING_DEFAULTS[key];
  }
}

/** Does communities.status exist yet (the migration may not have run)? Only asked once it is true. */
let statusColumn = false;
export async function hasCommunityStatus() {
  if (statusColumn) return true;
  try {
    await q.get('SELECT status FROM communities LIMIT 1');
    statusColumn = true;
  } catch {
    /* not migrated yet */
  }
  return statusColumn;
}

/** A report's pictures: its address, or the JSON list kept when there are several. */
const reportImages = (image) => {
  if (!image) return [];
  if (!image.startsWith('[')) return [image];
  try {
    return JSON.parse(image).filter((u) => typeof u === 'string');
  } catch {
    return [];
  }
};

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
    `SELECT c.id, c.name, c.church_name, c.kind, c.created_at, ${(await hasCommunityStatus()) ? 'c.status' : "'active' AS status"},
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
    settings: await settingsOf(),
    mail: mailState(),
    pending: list.filter((c) => c.status === 'pending').length,
    reports_new: await newReports(),
  });
});

/** Can mails go out at all (the keys are set)? Never the keys themselves. */
const mailState = () => ({ key: !!mailKey(), to: operatorList().length });

operatorRouter.post('/test-mail', async (_req, res) => {
  res.json(await sendOperatorMail('[SaltyApp] 테스트 메일', '이 메일이 보이면 문제 알림과 승인 요청 메일을 받을 수 있어요.'));
});

const settingsOf = async () => ({
  signup_open: (await platformSetting('signup_open')) === '1',
  signup_approval: (await platformSetting('signup_approval')) === '1',
});

const newReports = async () => (await q.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'new'")).n;

/** For the badge on 내 정보: what waits for the operator. */
operatorRouter.get('/counts', async (_req, res) => {
  const pending = (await hasCommunityStatus()) ? (await q.get("SELECT COUNT(*) AS n FROM communities WHERE status = 'pending'")).n : 0;
  res.json({ pending, reports: await newReports() });
});

operatorRouter.put('/settings', async (req, res) => {
  for (const key of ['signup_open', 'signup_approval']) {
    if (typeof req.body[key] !== 'boolean') continue;
    try {
      await q.run(
        'INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key,
        req.body[key] ? '1' : '0',
      );
    } catch {
      fail(409, '설정을 저장할 수 없어요. 먼저 데이터베이스 설정(platform_settings)을 적용해 주세요.');
    }
  }
  res.json(await settingsOf());
});

operatorRouter.post('/communities/:id/approve', async (req, res) => {
  if (!(await hasCommunityStatus())) fail(409, '데이터베이스 설정(communities.status)을 먼저 적용해 주세요.');
  const r = await q.run("UPDATE communities SET status = 'active' WHERE id = ?", Number(req.params.id));
  if (!r.changes && r.changes !== undefined) fail(404, '공동체를 찾을 수 없어요.');
  res.json({ ok: true });
});

/** Turning a waiting community down removes it (only a waiting one: nothing has been put in it). */
operatorRouter.delete('/communities/:id', async (req, res) => {
  const c = await q.get('SELECT id, status FROM communities WHERE id = ?', Number(req.params.id));
  if (!c) fail(404, '공동체를 찾을 수 없어요.');
  if (c.status !== 'pending') fail(400, '승인 대기 중인 공동체만 거절할 수 있어요.');
  await q.run('DELETE FROM communities WHERE id = ?', c.id);
  res.json({ ok: true });
});

/**
 * Deleting a community, whatever its state: everything in it goes with it (members, attendance, posts, money …;
 * the accounts stay). The operator types its name to confirm, which the server checks again.
 */
operatorRouter.post('/communities/:id/delete', async (req, res) => {
  const c = await q.get('SELECT id, name FROM communities WHERE id = ?', Number(req.params.id));
  if (!c) fail(404, '공동체를 찾을 수 없어요.');
  if (String(req.body.name || '').trim() !== c.name) fail(400, '공동체 이름이 맞지 않아요. 이름을 그대로 입력해 주세요.');
  await q.run('DELETE FROM communities WHERE id = ?', c.id);
  res.json({ ok: true });
});

/* ---------- 문제 알림: every community's, to the operator ---------- */

operatorRouter.get('/reports', async (_req, res) => {
  const rows = await q.all(
    `SELECT r.id, r.body, r.image, r.page, r.device, r.status, r.created_at, u.name AS author, u.email AS author_email, c.name AS community
     FROM reports r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN communities c ON c.id = r.community_id
     ORDER BY r.status = 'done', r.id DESC LIMIT 300`,
  );
  res.json(rows.map((r) => ({ ...r, images: reportImages(r.image) })));
});

operatorRouter.patch('/reports/:id', async (req, res) => {
  if (!['new', 'seen', 'done'].includes(req.body.status)) fail(400, '상태를 다시 골라 주세요.');
  await q.run('UPDATE reports SET status = ? WHERE id = ?', req.body.status, Number(req.params.id));
  res.json({ ok: true });
});

operatorRouter.delete('/reports/:id', async (req, res) => {
  await q.run('DELETE FROM reports WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});
