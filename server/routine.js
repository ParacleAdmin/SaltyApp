import { Router } from 'express';
import { q } from './db.js';
import { requireAdmin } from './access.js';
import { fail, isDate, localDate, localStamp, required, str } from './util.js';
import { talentToday } from './talent.js';

/*
 * 루틴: what each person does regularly, and the days they checked it off. Everyone's own to change;
 * a 관리자 may also read anyone's in the community, never change them. Mounted under /api/c/:cid
 * (community already loaded).
 */
export const routineRouter = Router({ mergeParams: true });

const COLORS = ['#4c6ef5', '#12b886', '#f59f00', '#e8590c', '#d6336c', '#7048e8'];
const MAX_ROUTINES = 30;
const BACK_DAYS = 60; // a day may be checked off this far back
const STREAK_DAYS = 365;

const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const dayAdd = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const daysOf = (r) =>
  String(r.days || '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);

/** The weekdays from the request as '0,1,…' (sorted, no repeats); fails when none is given. */
function parseDays(v) {
  const list = [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  if (!list.length) fail(400, '반복할 요일을 하나 이상 골라 주세요.');
  return list.join(',');
}

const parseTime = (v) => {
  const t = str(v, 5);
  if (!t) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail(400, '시간 형식을 확인해 주세요.');
  return t;
};

const stampMs = (stamp) => Date.parse(`${String(stamp).replace(' ', 'T')}Z`);
const stampPlus = (stamp, seconds) => new Date(stampMs(stamp) + seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
const MAX_SESSION_SECONDS = 24 * 3600;

const pick = (v) => (COLORS.includes(v) ? v : COLORS[0]);

async function mine(req, id) {
  const r = await q.get('SELECT * FROM routines WHERE id = ? AND community_id = ? AND user_id = ?', Number(id), req.c.id, req.user.id);
  if (!r) fail(404, '루틴을 찾을 수 없어요.');
  return r;
}

/** How many of its weekdays in a row, back from today, the routine was done (today may still be open). */
function streakOf(days, done, today) {
  let n = 0;
  for (let i = 0; i < STREAK_DAYS; i++) {
    const d = dayAdd(today, -i);
    if (!days.includes(weekdayOf(d))) continue;
    if (done.has(d)) n++;
    else if (i === 0) continue; // today may still be done
    else break;
  }
  return n;
}

/** A person's routines; with `from`/`to` the days done inside that range, and each one's streak. */
async function routinesOf(req, userId) {
  const today = localDate();
  const from = isDate(req.query.from) ? req.query.from : dayAdd(today, -6);
  const to = isDate(req.query.to) ? req.query.to : today;
  const rows = await q.all(`SELECT * FROM routines WHERE community_id = ? AND user_id = ? AND archived = 0 ORDER BY CASE WHEN time IS NULL OR time = '' THEN 1 ELSE 0 END, time, sort, id`, req.c.id, userId);
  const logs = rows.length
    ? await q.all(
        `SELECT l.routine_id, l.date FROM routine_logs l JOIN routines r ON r.id = l.routine_id
         WHERE r.community_id = ? AND r.user_id = ? AND l.date >= ?`,
        req.c.id,
        userId,
        dayAdd(today, -STREAK_DAYS),
      )
    : [];
  const byRoutine = new Map();
  for (const l of logs) {
    if (!byRoutine.has(l.routine_id)) byRoutine.set(l.routine_id, new Set());
    byRoutine.get(l.routine_id).add(l.date);
  }
  const sessions = await q.all(
    `SELECT s.id, s.routine_id, s.date, s.started_at, s.ended_at, s.seconds FROM routine_sessions s JOIN routines r ON r.id = s.routine_id
     WHERE r.community_id = ? AND s.user_id = ? AND r.archived = 0 AND s.ended_at IS NOT NULL AND s.date >= ? AND s.date <= ? ORDER BY s.started_at`,
    req.c.id,
    userId,
    from,
    to,
  );
  const running = await q.get(
    `SELECT s.id, s.routine_id, s.started_at FROM routine_sessions s JOIN routines r ON r.id = s.routine_id
     WHERE r.community_id = ? AND s.user_id = ? AND s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1`,
    req.c.id,
    userId,
  );
  return {
    today,
    running: running
      ? { id: running.id, routine_id: running.routine_id, seconds: Math.max(0, Math.round((stampMs(localStamp()) - stampMs(running.started_at)) / 1000)) }
      : null,
    sessions,
    routines: rows.map((r) => {
      const done = byRoutine.get(r.id) || new Set();
      const days = daysOf(r);
      return {
        id: r.id,
        name: r.name,
        days,
        time: r.time,
        color: r.color || COLORS[0],
        note: r.note,
        timed: true, // every routine is measured by time
        created_at: r.created_at,
        done: [...done].filter((d) => d >= from && d <= to).sort(),
        streak: streakOf(days, done, today),
      };
    }),
  };
}

routineRouter.get('/routines', async (req, res) => {
  res.json(await routinesOf(req, req.user.id));
});

/** 관리자: everyone in the community with how many routines they keep and how this week went. */
routineRouter.get('/routines/people', requireAdmin, async (req, res) => {
  const today = localDate();
  const start = dayAdd(today, -weekdayOf(today)); // this week's Sunday
  const people = await q.all(
    `SELECT u.id, u.name FROM memberships ms JOIN users u ON u.id = ms.user_id WHERE ms.community_id = ? ORDER BY u.name`,
    req.c.id,
  );
  const rows = await q.all('SELECT id, user_id, days FROM routines WHERE community_id = ? AND archived = 0', req.c.id);
  const logs = await q.all(
    `SELECT l.routine_id, l.date FROM routine_logs l JOIN routines r ON r.id = l.routine_id
     WHERE r.community_id = ? AND l.date >= ? AND l.date <= ?`,
    req.c.id,
    start,
    today,
  );
  const doneOn = new Set(logs.map((l) => `${l.routine_id}|${l.date}`));
  const stats = new Map();
  for (const r of rows) {
    const s = stats.get(r.user_id) || { routines: 0, planned: 0, done: 0 };
    s.routines++;
    for (let d = start; d <= today; d = dayAdd(d, 1)) {
      if (!daysOf(r).includes(weekdayOf(d))) continue;
      s.planned++;
      if (doneOn.has(`${r.id}|${d}`)) s.done++;
    }
    stats.set(r.user_id, s);
  }
  res.json(
    people
      .map((p) => ({ id: p.id, name: p.name, ...(stats.get(p.id) || { routines: 0, planned: 0, done: 0 }) }))
      .sort((a, b) => (b.routines > 0) - (a.routines > 0) || a.name.localeCompare(b.name, 'ko')),
  );
});

/** 관리자: one person's routines, to read only. */
routineRouter.get('/routines/user/:uid', requireAdmin, async (req, res) => {
  const uid = Number(req.params.uid);
  const person = await q.get(
    'SELECT u.id, u.name FROM memberships ms JOIN users u ON u.id = ms.user_id WHERE ms.community_id = ? AND u.id = ?',
    req.c.id,
    uid,
  );
  if (!person) fail(404, '구성원을 찾을 수 없어요.');
  res.json({ person, ...(await routinesOf(req, uid)) });
});

routineRouter.post('/routines', async (req, res) => {
  const { n } = await q.get('SELECT COUNT(*) AS n FROM routines WHERE community_id = ? AND user_id = ? AND archived = 0', req.c.id, req.user.id);
  if (Number(n) >= MAX_ROUTINES) fail(400, `루틴은 ${MAX_ROUTINES}개까지 만들 수 있어요.`);
  const { id } = await q.run(
    'INSERT INTO routines (community_id, user_id, name, days, time, color, note, sort, timed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    req.c.id,
    req.user.id,
    required(req.body.name, '루틴 이름', 40),
    parseDays(req.body.days),
    parseTime(req.body.time),
    pick(req.body.color),
    str(req.body.note, 200),
    Number(n),
    1,
  );
  res.status(201).json({ id });
});

routineRouter.patch('/routines/:id', async (req, res) => {
  const r = await mine(req, req.params.id);
  await q.run(
    'UPDATE routines SET name = ?, days = ?, time = ?, color = ?, note = ? WHERE id = ?',
    req.body.name !== undefined ? required(req.body.name, '루틴 이름', 40) : r.name,
    req.body.days !== undefined ? parseDays(req.body.days) : r.days,
    req.body.time !== undefined ? parseTime(req.body.time) : r.time,
    req.body.color !== undefined ? pick(req.body.color) : r.color,
    req.body.note !== undefined ? str(req.body.note, 200) : r.note,
    r.id,
  );
  res.json({ ok: true });
});

routineRouter.delete('/routines/:id', async (req, res) => {
  const r = await mine(req, req.params.id);
  await q.run('DELETE FROM routines WHERE id = ?', r.id); // its checked days go with it
  res.json({ ok: true });
});

/** Checks a day off (done: true) or takes the check back. Not tomorrow, and not more than 60 days back. */
routineRouter.put('/routines/:id/check', async (req, res) => {
  const r = await mine(req, req.params.id);
  const date = req.body.date;
  const today = localDate();
  if (!isDate(date)) fail(400, '날짜를 확인해 주세요.');
  if (date > today) fail(400, '아직 오지 않은 날은 체크할 수 없어요.');
  if (date < dayAdd(today, -BACK_DAYS)) fail(400, `${BACK_DAYS}일보다 오래된 날은 바꿀 수 없어요.`);
  if (req.body.done === false) await q.run('DELETE FROM routine_logs WHERE routine_id = ? AND date = ?', r.id, date);
  else {
    await q.run('INSERT INTO routine_logs (routine_id, date) VALUES (?, ?) ON CONFLICT DO NOTHING', r.id, date);
    if (date === today) await talentToday(req.c, req.user.id, 'routine'); // today only: not for filling in past days
  }
  res.json({ ok: true });
});

/* ---------- 시간 측정: start and stop a timed routine, and fix a recorded time ---------- */

/** The session this person has running in this community (any routine), if any. */
const runningOf = (req) =>
  q.get(
    `SELECT s.* FROM routine_sessions s JOIN routines r ON r.id = s.routine_id
     WHERE r.community_id = ? AND s.user_id = ? AND s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1`,
    req.c.id,
    req.user.id,
  );

routineRouter.post('/routines/:id/timer/start', async (req, res) => {
  const r = await mine(req, req.params.id);
  const running = await runningOf(req);
  if (running) fail(400, running.routine_id === r.id ? '이미 측정 중이에요.' : '다른 루틴을 측정 중이에요. 먼저 끝내 주세요.');
  const now = new Date();
  const { id } = await q.run(
    'INSERT INTO routine_sessions (routine_id, user_id, date, started_at) VALUES (?, ?, ?, ?)',
    r.id,
    req.user.id,
    localDate(now),
    localStamp(now),
  );
  res.status(201).json({ id });
});

routineRouter.post('/routines/:id/timer/stop', async (req, res) => {
  const r = await mine(req, req.params.id);
  const s = await q.get('SELECT * FROM routine_sessions WHERE routine_id = ? AND user_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', r.id, req.user.id);
  if (!s) fail(404, '측정 중이 아니에요.');
  const stamp = localStamp();
  const seconds = Math.min(MAX_SESSION_SECONDS, Math.max(0, Math.round((stampMs(stamp) - stampMs(s.started_at)) / 1000)));
  await q.run('UPDATE routine_sessions SET ended_at = ?, seconds = ? WHERE id = ?', stampPlus(s.started_at, seconds), seconds, s.id);
  await q.run('INSERT INTO routine_logs (routine_id, date) VALUES (?, ?) ON CONFLICT DO NOTHING', r.id, s.date); // a measured run counts as done
  if (s.date === localDate()) await talentToday(req.c, req.user.id, 'routine');
  res.json({ seconds });
});

async function finishedSession(req) {
  const r = await mine(req, req.params.id);
  const s = await q.get('SELECT * FROM routine_sessions WHERE id = ? AND routine_id = ? AND ended_at IS NOT NULL', Number(req.params.sid), r.id);
  if (!s) fail(404, '기록을 찾을 수 없어요.');
  return { r, s };
}

/** Fixes a recorded time: { minutes } (1 to 1440). */
routineRouter.patch('/routines/:id/sessions/:sid', async (req, res) => {
  const { s } = await finishedSession(req);
  const minutes = Math.trunc(Number(req.body.minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) fail(400, '시간은 1분에서 24시간 사이로 적어 주세요.');
  await q.run('UPDATE routine_sessions SET seconds = ?, ended_at = ? WHERE id = ?', minutes * 60, stampPlus(s.started_at, minutes * 60), s.id);
  res.json({ ok: true });
});

routineRouter.delete('/routines/:id/sessions/:sid', async (req, res) => {
  const { r, s } = await finishedSession(req);
  await q.run('DELETE FROM routine_sessions WHERE id = ?', s.id);
  const left = await q.get('SELECT COUNT(*) AS n FROM routine_sessions WHERE routine_id = ? AND date = ? AND ended_at IS NOT NULL', r.id, s.date);
  if (!Number(left?.n)) await q.run('DELETE FROM routine_logs WHERE routine_id = ? AND date = ?', r.id, s.date); // no run left that day
  res.json({ ok: true });
});
