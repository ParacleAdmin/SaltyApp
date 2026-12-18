import { Router } from 'express';
import { q, tx } from './db.js';
import { requireAuth } from './auth.js';
import { attendanceScope, canCheckMember, own, requireAdmin, requireStaff } from './access.js';
import { addDays, fail, isDate, localDate, localStamp, randomToken, required, str, weekdayOf } from './util.js';
import { makeDueServices, nextDate, repeatInput } from './repeats.js';
import { qrTiming, talentAttendance, talentQr } from './talent.js';

// 출석 (예배만), 출석+셀 (예배와 셀 모임), 셀 모임만, 결석. 지각·온라인 are no longer picked, but old records keep them.
const STATUSES = ['present', 'both', 'cell', 'absent'];
const ATTENDED = new Set(['present', 'both', 'late', 'online']);

/* Mounted under /api/c/:cid (community already loaded). */
export const attendanceRouter = Router({ mergeParams: true });

async function serviceWithCounts(cid, memberIds, where = '', ...params) {
  // Counts cover only the people the caller may see (memberIds), or everyone when it is null.
  const only = memberIds ? ` AND a.member_id IN (${memberIds.length ? memberIds.map(Number).join(',') : 'NULL'})` : '';
  const rows = await q.all(
    `SELECT s.id, s.title, s.date, s.time, s.memo, s.checkin_open,
       COUNT(CASE WHEN a.status = 'present' THEN 1 END) AS present,
       COUNT(CASE WHEN a.status = 'both' THEN 1 END) AS "both",
       COUNT(CASE WHEN a.status = 'late' THEN 1 END) AS late,
       COUNT(CASE WHEN a.status = 'online' THEN 1 END) AS online,
       COUNT(CASE WHEN a.status = 'cell' THEN 1 END) AS cell,
       COUNT(CASE WHEN a.status = 'absent' THEN 1 END) AS absent,
       (SELECT COUNT(*) FROM guests g WHERE g.service_id = s.id) AS guests
     FROM services s LEFT JOIN attendance a ON a.service_id = s.id${only}
     WHERE s.community_id = ? ${where}
     GROUP BY s.id, s.title, s.date, s.time, s.memo, s.checkin_open
     ORDER BY s.date DESC, s.time DESC, s.id DESC`,
    cid,
    ...params,
  );
  return rows.map((r) => ({ ...r, roster: memberIds ? memberIds.length : null }));
}

/** The members the caller may see, or null for all of them (관리자). */
async function visibleMemberIds(req) {
  const sc = await attendanceScope(req);
  if (sc.myUnits === 'all') return null;
  const all = await q.all('SELECT id, cell_id FROM members WHERE community_id = ? AND archived = 0', req.c.id);
  return all.filter(sc.sees).map((m) => m.id);
}

attendanceRouter.get('/services', requireStaff, async (req, res) => {
  const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 30, 1), 200);
  res.json(
    await serviceWithCounts(req.c.id, await visibleMemberIds(req), `AND s.id IN (SELECT id FROM services WHERE community_id = ? ORDER BY date DESC, id DESC LIMIT ${limit})`, req.c.id),
  );
});

attendanceRouter.get('/services/templates', requireStaff, async (req, res) => {
  res.json(
    await q.all(
      `SELECT title, time, COUNT(*) n FROM services WHERE community_id = ?
       GROUP BY title, time ORDER BY MAX(date) DESC LIMIT 6`,
      req.c.id,
    ),
  );
});

attendanceRouter.post('/services', requireAdmin, async (req, res) => {
  const title = required(req.body.title, '예배 이름', 40);
  const date = isDate(req.body.date) ? req.body.date : localDate();
  // 반복: save a weekly rule starting on `date`; the services come from it (today's at once).
  if (req.body.weekdays !== undefined) {
    const r = repeatInput(req.body);
    const { id: repeatId } = await q.run(
      'INSERT INTO service_repeats (community_id, title, weekdays, time, memo, start_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      req.c.id,
      r.title,
      r.weekdays,
      r.time,
      r.memo,
      date,
      req.user.id,
    );
    await makeDueServices(req.c.id);
    const repeat = await q.get('SELECT * FROM service_repeats WHERE id = ?', repeatId);
    const service = await q.get('SELECT * FROM services WHERE repeat_id = ? AND date = ?', repeatId, localDate());
    return res.status(201).json({ repeat: { ...repeat, next_date: nextDate(repeat) }, service: service || null });
  }
  const { id } = await q.run(
    'INSERT INTO services (community_id, title, date, time, memo, checkin_token, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req.c.id,
    title,
    date,
    str(req.body.time, 5),
    str(req.body.memo, 500),
    randomToken(12),
    req.user.id,
  );
  res.status(201).json(await q.get('SELECT * FROM services WHERE id = ?', id));
});

/* ---------- 반복 예배 ---------- */

attendanceRouter.get('/service-repeats', requireAdmin, async (req, res) => {
  const rows = await q.all('SELECT * FROM service_repeats WHERE community_id = ? ORDER BY weekdays, time, id', req.c.id);
  res.json(rows.map((r) => ({ ...r, next_date: nextDate(r) })));
});

/** Changes apply to services made from now on; ones already made stay as they are. */
attendanceRouter.patch('/service-repeats/:id', requireAdmin, async (req, res) => {
  const cur = await own(req, 'service_repeats', req.params.id);
  const r = repeatInput(req.body, cur);
  await q.run('UPDATE service_repeats SET title = ?, weekdays = ?, time = ?, memo = ? WHERE id = ?', r.title, r.weekdays, r.time, r.memo, cur.id);
  // Today just became one of its days: make today's service now rather than next week.
  const today = localDate();
  const dow = String(weekdayOf(today));
  if (cur.last_date === today && r.weekdays.includes(dow) && !cur.weekdays.includes(dow)) {
    await q.run('UPDATE service_repeats SET last_date = ? WHERE id = ?', addDays(today, -1), cur.id);
    await makeDueServices(req.c.id);
  }
  const row = await q.get('SELECT * FROM service_repeats WHERE id = ?', cur.id);
  res.json({ ...row, next_date: nextDate(row) });
});

/** Stops repeating; the services already made (and their attendance) stay. */
attendanceRouter.delete('/service-repeats/:id', requireAdmin, async (req, res) => {
  const cur = await own(req, 'service_repeats', req.params.id);
  await q.run('UPDATE services SET repeat_id = NULL WHERE repeat_id = ?', cur.id);
  await q.run('DELETE FROM service_repeats WHERE id = ?', cur.id);
  res.json({ ok: true });
});

attendanceRouter.patch('/services/:sid', requireAdmin, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  await q.run(
    'UPDATE services SET title = ?, date = ?, time = ?, memo = ? WHERE id = ?',
    required(req.body.title ?? s.title, '예배 이름', 40),
    isDate(req.body.date) ? req.body.date : s.date,
    req.body.time !== undefined ? str(req.body.time, 5) : s.time,
    req.body.memo !== undefined ? str(req.body.memo, 500) : s.memo,
    s.id,
  );
  res.json(await q.get('SELECT * FROM services WHERE id = ?', s.id));
});

attendanceRouter.delete('/services/:sid', requireAdmin, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  await q.run('DELETE FROM services WHERE id = ?', s.id);
  res.json({ ok: true });
});

attendanceRouter.get('/services/:sid', requireStaff, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  let members = await q.all(
    `SELECT m.id, m.name, m.position, m.cell_id, m.user_id, m.gender
     FROM members m WHERE m.community_id = ? AND m.archived = 0
       AND (substr(m.created_at, 1, 10) <= ? OR m.id IN (SELECT member_id FROM attendance WHERE service_id = ?))
     ORDER BY m.name`,
    req.c.id,
    s.date > localDate() ? s.date : localDate(),
    s.id,
  );
  // 셀장·총무단 and other leaders see only the 칸 and 셀 they manage; 관리자 and 교역자 see everyone.
  const sc = await attendanceScope(req);
  members = await withRoles(req, withUnits(sc, members.filter(sc.sees)));
  const records = {};
  for (const r of await q.all('SELECT member_id, status, method, checked_at FROM attendance WHERE service_id = ?', s.id)) records[r.member_id] = r;
  res.json({
    service: req.isAdmin ? s : { ...s, checkin_token: undefined },
    members,
    records,
    guests: await q.all('SELECT * FROM guests WHERE service_id = ? ORDER BY id', s.id),
    myCellIds: await ledCellIds(req),
    ...editable(req, sc),
  });
});

/** The 셀 the caller leads (셀장, 부셀장), shown first. */
async function ledCellIds(req) {
  const me = req.myMember;
  const ids = me ? (await q.all('SELECT id FROM cells WHERE community_id = ? AND leader_member_id = ? AND archived = 0', req.c.id, me.id)).map((r) => r.id) : [];
  if (me?.deputy_cell_id != null && (me.deputy_cell_id === me.cell_id || me.deputy_cell_id === me.also_cell_id) && !ids.includes(me.deputy_cell_id)) ids.push(me.deputy_cell_id);
  return ids;
}

/** Each member's 칸 (unit_id, null for none), for grouping. */
const withUnits = (sc, members) => members.map((m) => ({ ...m, unit_id: sc.unitOf.get(m.id) ?? null }));

/** Each member's place in their 셀: 'leader' (셀장), 'deputy' (부셀장) or null, so the sheet can list them first. */
async function withRoles(req, members) {
  const leads = new Map((await q.all('SELECT id, leader_member_id FROM cells WHERE community_id = ? AND archived = 0', req.c.id)).map((c) => [c.id, c.leader_member_id]));
  const deputies = new Map((await q.all('SELECT id, deputy_cell_id FROM members WHERE community_id = ? AND archived = 0', req.c.id)).map((m) => [m.id, m.deputy_cell_id]));
  return members.map((m) => ({
    ...m,
    role: m.cell_id != null && leads.get(m.cell_id) === m.id ? 'leader' : m.cell_id != null && deputies.get(m.id) === m.cell_id ? 'deputy' : null,
  }));
}

/** Which people the caller may mark, by 셀 and by 칸, with the 칸 they may see (in the 조직도's order). */
function editable(req, sc) {
  return {
    editableCellIds: req.isAdmin ? 'all' : req.leaderCellIds,
    editableUnitIds: sc.checkUnits === 'all' ? 'all' : [...sc.checkUnits],
    units: sc.units,
  };
}

async function setStatus(req, s, memberId, status) {
  const m = await own(req, 'members', memberId);
  if (!(await canCheckMember(req, m))) fail(403, '담당하는 사람만 체크할 수 있어요.');
  if (status === null) {
    await q.run('DELETE FROM attendance WHERE service_id = ? AND member_id = ?', s.id, m.id);
  } else {
    if (!STATUSES.includes(status)) fail(400, '알 수 없는 출석 상태예요.');
    await q.run(
      `INSERT INTO attendance (service_id, member_id, status, method, checked_by, checked_at) VALUES (?, ?, ?, 'manual', ?, ?)
       ON CONFLICT (service_id, member_id) DO UPDATE SET status = excluded.status, method = 'manual',
         checked_by = excluded.checked_by, checked_at = excluded.checked_at`,
      s.id,
      m.id,
      status,
      req.user.id,
      localStamp(),
    );
  }
  await talentAttendance(req.c, m.id, s.id, status);
}

attendanceRouter.put('/services/:sid/attendance/:mid', requireStaff, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  await setStatus(req, s, req.params.mid, req.body.status ?? null);
  res.json({ ok: true });
});

attendanceRouter.put('/services/:sid/attendance', requireStaff, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  const ids = Array.isArray(req.body.member_ids) ? req.body.member_ids : [];
  await tx(async () => {
    for (const id of ids) await setStatus(req, s, id, req.body.status ?? null);
  });
  res.json({ ok: true });
});

attendanceRouter.post('/services/:sid/guests', requireStaff, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  const { id } = await q.run(
    'INSERT INTO guests (service_id, name, note) VALUES (?, ?, ?)',
    s.id,
    required(req.body.name, '이름', 40),
    str(req.body.note, 200),
  );
  res.status(201).json(await q.get('SELECT * FROM guests WHERE id = ?', id));
});

attendanceRouter.delete('/services/:sid/guests/:gid', requireStaff, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  await q.run('DELETE FROM guests WHERE id = ? AND service_id = ?', Number(req.params.gid), s.id);
  res.json({ ok: true });
});

attendanceRouter.post('/services/:sid/checkin', requireAdmin, async (req, res) => {
  const s = await own(req, 'services', req.params.sid);
  if (req.body.regenerate) await q.run('UPDATE services SET checkin_token = ? WHERE id = ?', randomToken(12), s.id);
  if (req.body.open !== undefined) await q.run('UPDATE services SET checkin_open = ? WHERE id = ?', req.body.open ? 1 : 0, s.id);
  res.json(await q.get('SELECT * FROM services WHERE id = ?', s.id));
});

/** The caller's own attendance history. */
attendanceRouter.get('/my-attendance', async (req, res) => {
  if (!req.myMember) return res.json({ linked: false, items: [] });
  const items = await q.all(
    `SELECT s.id, s.title, s.date, a.status FROM services s
     LEFT JOIN attendance a ON a.service_id = s.id AND a.member_id = ?
     WHERE s.community_id = ? AND s.date <= ? AND s.date >= substr(?, 1, 10)
     ORDER BY s.date DESC, s.id DESC LIMIT 20`,
    req.myMember.id,
    req.c.id,
    localDate(),
    req.myMember.created_at,
  );
  res.json({ linked: true, items });
});

/* ---------- statistics ---------- */

async function loadRange(req, weeks) {
  const to = localDate();
  const from = addDays(to, -weeks * 7 + 1);
  const cellFilter = req.query.cell_id ? Number(req.query.cell_id) : null;
  let members = await q.all(
    `SELECT m.id, m.name, m.cell_id, m.position, substr(m.created_at, 1, 10) AS since
     FROM members m WHERE m.community_id = ? AND m.archived = 0 ORDER BY m.name`,
    req.c.id,
  );
  const sc = await attendanceScope(req);
  // 관리자 see everyone; others the 칸 and 셀 they manage. cell_id=u12 is the 칸 12.
  members = await withRoles(
    req,
    withUnits(sc, req.isAdmin ? members.filter(sc.sees) : members.filter((m) => (sc.unitOf.has(m.id) ? sc.sees(m) : sc.sees(m) && req.leaderCellIds.includes(m.cell_id)))),
  );
  const unitFilter = /^u\d+$/.test(String(req.query.cell_id || '')) ? Number(String(req.query.cell_id).slice(1)) : null;
  if (unitFilter) members = members.filter((m) => m.unit_id === unitFilter);
  else if (cellFilter) members = members.filter((m) => m.cell_id === cellFilter && m.unit_id == null);
  const services = await q.all(
    'SELECT id, title, date, time FROM services WHERE community_id = ? AND date BETWEEN ? AND ? ORDER BY date, time, id',
    req.c.id,
    from,
    to,
  );
  const recs = new Map();
  if (services.length) {
    const rows = await q.all(
      `SELECT service_id, member_id, status FROM attendance WHERE service_id IN (${services.map(() => '?').join(',')})`,
      ...services.map((s) => s.id),
    );
    for (const r of rows) recs.set(`${r.service_id}:${r.member_id}`, r.status);
  }
  return { from, to, members, services, recs, sc };
}

attendanceRouter.get('/attendance/stats', requireStaff, async (req, res) => {
  const weeks = Math.min(Math.max(Number(req.query.weeks) || 12, 1), 52);
  const { from, to, members, services, recs, sc } = await loadRange(req, weeks);
  const checked = new Set(); // services that have at least one record (were actually checked)
  for (const key of recs.keys()) checked.add(Number(key.split(':')[0]));

  const perService = services.map((s) => {
    const eligible = members.filter((m) => m.since <= s.date);
    const counts = { present: 0, both: 0, late: 0, online: 0, cell: 0, absent: 0, unchecked: 0 };
    for (const m of eligible) {
      const st = recs.get(`${s.id}:${m.id}`);
      if (st) counts[st]++;
      else counts.unchecked++;
    }
    const attended = counts.present + counts.both + counts.late + counts.online;
    return { ...s, ...counts, attended, eligible: eligible.length, rate: eligible.length ? attended / eligible.length : 0 };
  });
  // Today's service may still be in progress: count it only once at least half is checked.
  const today = localDate();
  const counted = perService.filter((s) => checked.has(s.id) && (s.date < today || s.unchecked <= s.eligible / 2));

  const perMember = members.map((m) => {
    let attended = 0;
    let eligible = 0;
    let last = null;
    let streak = 0;
    let streakOpen = true;
    for (const s of [...services].reverse()) {
      if (!checked.has(s.id) || m.since > s.date) continue;
      const st = recs.get(`${s.id}:${m.id}`);
      if (!st && s.date >= today) continue; // not checked yet today: not an absence
      eligible++;
      const came = ATTENDED.has(st);
      if (came) {
        attended++;
        if (!last) last = s.date;
      }
      if (streakOpen) {
        if (came || st === 'cell') streakOpen = false;
        else streak++;
      }
    }
    return { ...m, attended, eligible, rate: eligible ? attended / eligible : null, absentStreak: streak, lastAttended: last };
  });

  // 셀 named with their 교구 (1교구 사랑셀), 교구 by 교구, when the community has 교구.
  const cells = (
    await q.all(
      'SELECT c.id, c.name, g.name AS group_name FROM cells c LEFT JOIN cell_groups g ON g.id = c.group_id AND g.archived = 0 WHERE c.community_id = ? AND c.archived = 0 ORDER BY c.sort, c.id',
      req.c.id,
    )
  )
    .map((c) => ({ ...c, name: req.c.group_label && c.group_name ? `${c.group_name} ${c.name}` : c.name }))
    .sort((a, b) => (req.c.group_label ? (a.group_name || '힣').localeCompare(b.group_name || '힣', 'ko', { numeric: true }) : 0));
  // 칸 first (회장단, 총무단 …), then the 셀; someone in a 칸 counts only there.
  const rateOf = (ms) => {
    const att = ms.reduce((a, m) => a + m.attended, 0);
    const el = ms.reduce((a, m) => a + m.eligible, 0);
    return el ? att / el : null;
  };
  const byUnit = sc.units
    .map((u) => {
      const ms = perMember.filter((m) => m.unit_id === u.id && m.eligible);
      return { id: `u${u.id}`, name: u.name, members: ms.length, rate: rateOf(ms) };
    })
    .filter((u) => u.members > 0);
  const byCell = cells
    .map((c) => {
      const ms = perMember.filter((m) => m.cell_id === c.id && m.unit_id == null && m.eligible);
      const att = ms.reduce((a, m) => a + m.attended, 0);
      const el = ms.reduce((a, m) => a + m.eligible, 0);
      return { id: c.id, name: c.name, members: ms.length, rate: el ? att / el : null };
    })
    .filter((c) => c.members > 0);

  res.json({
    from,
    to,
    weeks,
    serviceCount: counted.length,
    memberCount: members.length,
    avgRate: counted.length ? counted.reduce((a, s) => a + s.rate, 0) / counted.length : null,
    avgAttended: counted.length ? counted.reduce((a, s) => a + s.attended, 0) / counted.length : null,
    services: perService,
    longAbsent: perMember.filter((m) => m.absentStreak >= 3).sort((a, b) => b.absentStreak - a.absentStreak || a.name.localeCompare(b.name, 'ko')),
    regulars: perMember
      .filter((m) => m.attended > 0)
      .sort((a, b) => b.attended - a.attended || b.rate - a.rate)
      .slice(0, 10),
    byCell: [...byUnit, ...byCell],
    units: sc.units,
  });
});

attendanceRouter.get('/attendance/sheet', requireStaff, async (req, res) => {
  const weeks = Math.min(Math.max(Number(req.query.weeks) || 8, 1), 52);
  const { from, to, members, services, recs, sc } = await loadRange(req, weeks);
  const matrix = {};
  for (const [k, v] of recs) matrix[k] = v;
  const myCellIds = await ledCellIds(req); // 내 셀: shown first on the sheet
  res.json({ from, to, members, services, matrix, myCellIds, ...editable(req, sc) });
});

/* ---------- QR check-in (mounted under /api/checkin) ---------- */

export const checkinRouter = Router();
checkinRouter.use(requireAuth);

async function lookupCheckin(req) {
  const s = await q.get('SELECT * FROM services WHERE checkin_token = ?', String(req.params.token));
  if (!s) fail(404, 'QR 코드가 만료되었거나 올바르지 않아요.');
  const c = await q.get('SELECT id, name, church_name FROM communities WHERE id = ?', s.community_id);
  const ms = await q.get('SELECT * FROM memberships WHERE community_id = ? AND user_id = ?', c.id, req.user.id);
  return { s, c, ms };
}

checkinRouter.get('/:token', async (req, res) => {
  const { s, c, ms } = await lookupCheckin(req);
  const rec = ms?.member_id ? await q.get('SELECT status, checked_at FROM attendance WHERE service_id = ? AND member_id = ?', s.id, ms.member_id) : null;
  res.json({
    service: { id: s.id, title: s.title, date: s.date, time: s.time },
    community: c,
    isMember: !!ms,
    linked: !!ms?.member_id,
    open: !!s.checkin_open,
    isToday: s.date === localDate(),
    timing: qrTiming(await q.get('SELECT * FROM communities WHERE id = ?', c.id), s), // too early / too late for this 예배
    record: rec,
  });
});

checkinRouter.post('/:token', async (req, res) => {
  const { s, c, ms } = await lookupCheckin(req);
  if (!ms) fail(403, `'${c.name}' 공동체에 먼저 가입해 주세요.`);
  if (!ms.member_id) fail(400, '명부와 계정이 연결되어 있지 않아요. 관리자에게 문의해 주세요.');
  if (!s.checkin_open) fail(400, '지금은 QR 출석을 받지 않아요.');
  if (s.date !== localDate()) fail(400, '오늘 예배의 QR 코드가 아니에요.');
  const comm = await q.get('SELECT * FROM communities WHERE id = ?', c.id);
  const timing = qrTiming(comm, s);
  if (timing.state !== 'ok') fail(400, timing.message);
  const existing = await q.get('SELECT status FROM attendance WHERE service_id = ? AND member_id = ?', s.id, ms.member_id);
  if (existing && existing.status !== 'absent') return res.json({ status: existing.status, already: true });
  const status = 'present';
  await q.run(
    `INSERT INTO attendance (service_id, member_id, status, method, checked_by, checked_at) VALUES (?, ?, ?, 'qr', ?, ?)
     ON CONFLICT (service_id, member_id) DO UPDATE SET status = excluded.status, method = 'qr',
       checked_by = excluded.checked_by, checked_at = excluded.checked_at`,
    s.id,
    ms.member_id,
    status,
    req.user.id,
    localStamp(),
  );
  await talentAttendance(comm, ms.member_id, s.id, status);
  await talentQr(comm, req.user.id, s.id, timing.late);
  res.json({ status, already: false });
});
