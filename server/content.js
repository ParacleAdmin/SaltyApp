import { Router } from 'express';
import { q } from './db.js';
import { canCheckMember, canSeePrayer, own, requireAdmin, requirePastor } from './access.js';
import { addDays, fail, isDate, localDate, localStamp, randomToken, required, saveImage, str } from './util.js';
import { talentToday } from './talent.js';
import { notifyOperators } from './operator.js';

/* Mounted under /api/c/:cid (community already loaded). */
export const contentRouter = Router({ mergeParams: true });

/* ---------- home dashboard ---------- */

/**
 * Whose 생일 the caller sees: everyone's for 관리자 and 교역자; otherwise their own and the 셀 they are in
 * or look after (a 셀장 or 칸 member sees the 셀 under them), nobody else's.
 */
function birthdayFilter(req) {
  if (req.isAdmin || req.isPastor) return () => true;
  const cells = new Set([req.myCellId, ...(req.leaderCellIds || [])].filter((id) => id != null));
  const me = req.myMember?.id;
  return (m) => m.id === me || (m.cell_id != null && cells.has(m.cell_id));
}

async function upcomingBirthdays(req, days) {
  const cid = req.c.id;
  const visible = birthdayFilter(req);
  const today = localDate();
  const window = new Map();
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    window.set(d.slice(5), d);
  }
  return (await q
    .all("SELECT id, name, birthday, cell_id FROM members WHERE community_id = ? AND archived = 0 AND birthday IS NOT NULL", cid))
    .filter((m) => window.has(m.birthday.slice(-5)) && visible(m))
    .map((m) => ({ id: m.id, name: m.name, date: window.get(m.birthday.slice(-5)) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** What the caller belongs to, as 'cell:1', 'group:2', 'unit:3', 'team:4' (for events shared with a chosen range). */
async function belongingsOf(req) {
  const set = new Set();
  const m = req.myMember;
  for (const id of req.leaderCellIds || []) set.add(`cell:${id}`);
  if (!m) return set;
  if (m.cell_id) {
    set.add(`cell:${m.cell_id}`);
    const cell = await q.get('SELECT group_id FROM cells WHERE id = ?', m.cell_id);
    if (cell?.group_id) set.add(`group:${cell.group_id}`);
  }
  // 겸 셀 (총무단 겸 3셀): shared with that 셀 and its 교구 too.
  if (m.also_cell_id) {
    set.add(`cell:${m.also_cell_id}`);
    const also = await q.get('SELECT group_id FROM cells WHERE id = ?', m.also_cell_id);
    if (also?.group_id) set.add(`group:${also.group_id}`);
  }
  for (const r of await q.all('SELECT unit_id FROM org_members WHERE member_id = ?', m.id)) set.add(`unit:${r.unit_id}`);
  for (const r of await q.all('SELECT team_id FROM member_teams WHERE member_id = ? AND pending = 0', m.id)) set.add(`team:${r.team_id}`);
  return set;
}

/** Events overlapping [from, to] that the caller may see (private ones only for their author). */
async function visibleEvents(req, from, to) {
  const rows = await q.all(
    `SELECT * FROM events
     WHERE community_id = ? AND start_date <= ? AND end_date >= ? AND (private = 0 OR created_by = ?)
     ORDER BY start_date, start_time IS NOT NULL, start_time, time`,
    req.c.id,
    to,
    from,
    req.user.id,
  );
  const audiences = new Map();
  if (rows.some((e) => e.ranged)) {
    for (const a of await q.all(
      'SELECT a.event_id, a.kind, a.ref_id FROM event_audience a JOIN events e ON e.id = a.event_id WHERE e.community_id = ? AND e.ranged = 1',
      req.c.id,
    )) {
      if (!audiences.has(a.event_id)) audiences.set(a.event_id, []);
      audiences.get(a.event_id).push({ kind: a.kind, id: a.ref_id });
    }
  }
  const mine = rows.some((e) => e.ranged) && !req.isAdmin ? await belongingsOf(req) : null;
  return rows
    .filter((e) => !e.leaders_only || req.isAdmin || req.isLeader)
    .filter((e) => !e.ranged || req.isAdmin || e.created_by === req.user.id || (audiences.get(e.id) || []).some((a) => mine?.has(`${a.kind}:${a.id}`)))
    .map((e) => (e.ranged ? { ...e, audience: audiences.get(e.id) || [] } : e));
}

/** What 홈's greeting knows about the caller: how long ago they attended, 생일, how new they are. */
async function greetingFacts(req, today) {
  const m = req.myMember;
  const joined = String(req.mem?.joined_at || '').slice(0, 10);
  const facts = {
    linked: !!m,
    joinedDays: isDate(joined) ? Math.round((Date.parse(today) - Date.parse(joined)) / 86400000) : null,
    birthdayToday: !!(m?.birthday && m.birthday.slice(-5) === today.slice(5)),
    lastAttended: null,
    attended28: 0,
  };
  if (m) {
    const last = await q.get(
      `SELECT MAX(s.date) AS d FROM attendance a JOIN services s ON s.id = a.service_id
       WHERE a.member_id = ? AND s.community_id = ? AND s.date <= ? AND a.status IN ('present','both','late','online')`,
      m.id,
      req.c.id,
      today,
    );
    facts.lastAttended = last?.d || null;
    const n = await q.get(
      `SELECT COUNT(*) AS n FROM attendance a JOIN services s ON s.id = a.service_id
       WHERE a.member_id = ? AND s.community_id = ? AND s.date > ? AND s.date <= ? AND a.status IN ('present','both','late','online')`,
      m.id,
      req.c.id,
      addDays(today, -28),
      today,
    );
    facts.attended28 = Number(n?.n) || 0;
  }
  return facts;
}

contentRouter.get('/home', async (req, res) => {
  const today = localDate();
  const qt = await q.get('SELECT id, date, title, passage, images FROM qts WHERE community_id = ? AND date = ?', req.c.id, today);
  const qtDone = qt ? !!await q.get('SELECT 1 FROM qt_notes WHERE qt_id = ? AND user_id = ?', qt.id, req.user.id) : false;
  const bulletin = await q.get(
    'SELECT id, title, date, slug FROM bulletins WHERE community_id = ? AND published = 1 ORDER BY date DESC, id DESC LIMIT 1',
    req.c.id,
  );
  // 주보 shows on 홈's board next to 나눔 posts: title only, the 주보 itself opens on click.
  const bulletins = await q.all(
    'SELECT id, title, date, slug, created_at FROM bulletins WHERE community_id = ? AND published = 1 ORDER BY date DESC, id DESC LIMIT 5',
    req.c.id,
  );
  let lastService = null;
  if (req.isAdmin || req.isLeader) {
    lastService = await q.get(
      `SELECT s.id, s.title, s.date,
         COUNT(CASE WHEN a.status IN ('present','both','late','online') THEN 1 END) AS attended, COUNT(a.member_id) AS checked,
         (SELECT COUNT(*) FROM guests g WHERE g.service_id = s.id) AS guests
       FROM services s LEFT JOIN attendance a ON a.service_id = s.id
       WHERE s.community_id = ? AND s.date <= ? GROUP BY s.id, s.title, s.date ORDER BY s.date DESC, s.id DESC LIMIT 1`,
      req.c.id,
      today,
    );
  }
  const notices = await q.all(
    'SELECT id, title, pinned, created_at FROM notices WHERE community_id = ? ORDER BY pinned DESC, created_at DESC, id DESC LIMIT 8',
    req.c.id,
  );
  const prayers = (await q
    .all("SELECT * FROM prayers WHERE community_id = ? AND scope = 'all' AND answered = 0 ORDER BY id DESC LIMIT 50", req.c.id))
    .filter((p) => canSeePrayer(req, p)).length;
  res.json({
    today,
    qt: qt ? { id: qt.id, date: qt.date, title: qt.title, passage: qt.passage, image: imagesOf(qt)[0] || null, done: qtDone } : null,
    bulletin,
    bulletins,
    lastService,
    events: (await visibleEvents(req, today, addDays(today, 30))).slice(0, 5),
    birthdays: await upcomingBirthdays(req, 7),
    notices,
    openPrayers: prayers,
    greeting: await greetingFacts(req, today),
  });
});

/* ---------- Q.T ---------- */

const MAX_QT_IMAGES = 10;

/** A 큐티's pictures (카드뉴스), in order. */
function imagesOf(qt) {
  try {
    const list = JSON.parse(qt.images || '[]');
    return Array.isArray(list) ? list.filter((u) => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

/** One picture for a 큐티, sent before the 큐티 is saved: { image: data URL } → { url }. */
contentRouter.post('/qts/images', requirePastor, async (req, res) => {
  if (!req.body.image) fail(400, '이미지를 골라 주세요.');
  res.json({ url: await saveImage(req.body.image) });
});

/** Who writes the 묵상 본문: 관리자 and 교역자. They see every day, everyone else up to today. */
const qtWriter = (req) => req.isAdmin || req.isPastor;
const qtOpen = (req, date) => qtWriter(req) || date <= localDate();

contentRouter.get('/qts', async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : localDate().slice(0, 7);
  res.json(
    await q.all(
      `SELECT t.id, t.date, t.title, t.passage,
         (SELECT COUNT(*) FROM qt_notes n WHERE n.qt_id = t.id) AS note_count,
         CASE WHEN EXISTS (SELECT 1 FROM qt_notes n WHERE n.qt_id = t.id AND n.user_id = ?) THEN 1 ELSE 0 END AS done
       FROM qts t WHERE t.community_id = ? AND substr(t.date, 1, 7) = ? ${qtWriter(req) ? '' : 'AND t.date <= ?'} ORDER BY t.date`,
      req.user.id,
      req.c.id,
      month,
      ...(qtWriter(req) ? [] : [localDate()]),
    ),
  );
});

contentRouter.get('/qts/date/:date', async (req, res) => {
  if (!isDate(req.params.date)) fail(400, '날짜 형식이 올바르지 않아요.');
  const qt = qtOpen(req, req.params.date) ? await q.get('SELECT * FROM qts WHERE community_id = ? AND date = ?', req.c.id, req.params.date) : null;
  if (!qt) return res.json({ qt: null, notes: [], mine: null });
  qt.images = imagesOf(qt);
  const notes = await q.all(
    `SELECT n.id, n.body, n.prayer, n.shared, n.updated_at, n.user_id, u.name AS author
     FROM qt_notes n JOIN users u ON u.id = n.user_id WHERE n.qt_id = ? ORDER BY n.updated_at`,
    qt.id,
  );
  res.json({
    qt,
    mine: notes.find((n) => n.user_id === req.user.id) || null,
    notes: notes.filter((n) => n.user_id !== req.user.id && n.shared && (n.body || n.prayer)),
    doneCount: notes.length,
  });
});

contentRouter.put('/qts/date/:date', requirePastor, async (req, res) => {
  if (!isDate(req.params.date)) fail(400, '날짜 형식이 올바르지 않아요.');
  const passage = required(req.body.passage, '본문', 100);
  const given = Array.isArray(req.body.images) ? req.body.images : [];
  if (given.length > MAX_QT_IMAGES) fail(400, `이미지는 ${MAX_QT_IMAGES}장까지 올릴 수 있어요.`);
  const images = [];
  for (const u of given) if (typeof u === 'string' && u) images.push(await saveImage(u));
  await q.run(
    `INSERT INTO qts (community_id, date, title, passage, body, question, images, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (community_id, date) DO UPDATE SET title = excluded.title, passage = excluded.passage,
       body = excluded.body, question = excluded.question, images = excluded.images`,
    req.c.id,
    req.params.date,
    str(req.body.title, 100),
    passage,
    str(req.body.body, 20000),
    str(req.body.question, 2000),
    images.length ? JSON.stringify(images) : null,
    req.user.id,
  );
  const saved = await q.get('SELECT * FROM qts WHERE community_id = ? AND date = ?', req.c.id, req.params.date);
  res.json({ ...saved, images: imagesOf(saved) });
});

contentRouter.delete('/qts/:id', requirePastor, async (req, res) => {
  const qt = await own(req, 'qts', req.params.id);
  await q.run('DELETE FROM qts WHERE id = ?', qt.id);
  res.json({ ok: true });
});

contentRouter.put('/qts/:id/note', async (req, res) => {
  const qt = await own(req, 'qts', req.params.id);
  if (!qtOpen(req, qt.date)) fail(404, '항목을 찾을 수 없어요.');
  await q.run(
    `INSERT INTO qt_notes (qt_id, user_id, body, prayer, shared, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (qt_id, user_id) DO UPDATE SET body = excluded.body, prayer = excluded.prayer, shared = excluded.shared,
       updated_at = excluded.updated_at`,
    qt.id,
    req.user.id,
    str(req.body.body, 5000) || '',
    str(req.body.prayer, 5000),
    req.body.shared === false ? 0 : 1,
    localStamp(),
  );
  if (str(req.body.body, 5000)) await talentToday(req.c, req.user.id, 'qt');
  res.json({ ok: true });
});

contentRouter.delete('/qts/:id/note', async (req, res) => {
  const qt = await own(req, 'qts', req.params.id);
  await q.run('DELETE FROM qt_notes WHERE qt_id = ? AND user_id = ?', qt.id, req.user.id);
  res.json({ ok: true });
});

/* ---------- board ---------- */

contentRouter.get('/posts', async (req, res) => {
  const before = Number(req.query.before) || 2147483647; // largest Postgres integer
  const posts = await q.all(
    `SELECT p.*, u.name AS author,
       (SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id) AS amen,
       CASE WHEN EXISTS (SELECT 1 FROM reactions r WHERE r.post_id = p.id AND r.user_id = ?) THEN 1 ELSE 0 END AS reacted
     FROM posts p JOIN users u ON u.id = p.user_id
     WHERE p.community_id = ? AND p.id < ? ORDER BY p.id DESC LIMIT 20`,
    req.user.id,
    req.c.id,
    before,
  );
  for (const p of posts) {
    p.comments = await q.all(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.name AS author FROM comments c
       JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.id`,
      p.id,
    );
    p.mine = p.user_id === req.user.id;
  }
  res.json(posts);
});

/* ---------- 문제 알리기: anyone tells the admins what went wrong ---------- */

const REPORT_STATUSES = ['new', 'seen', 'done'];

contentRouter.post('/reports', async (req, res) => {
  const body = required(req.body.body, '내용', 3000);
  const recent = await q.get(
    "SELECT COUNT(*) AS n FROM reports WHERE community_id = ? AND user_id = ? AND status = 'new'",
    req.c.id,
    req.user.id,
  );
  if (recent.n >= 20) fail(429, '아직 확인하지 않은 알림이 많아요. 관리자가 확인한 뒤에 다시 보내 주세요.');
  // Up to 6 pictures. One is kept as its address, several as a JSON list in the same column (no schema change).
  const given = (Array.isArray(req.body.images) ? req.body.images : [req.body.image]).filter((u) => typeof u === 'string' && u);
  if (given.length > 6) fail(400, '사진은 6장까지 보낼 수 있어요.');
  const saved = [];
  for (const u of given) saved.push(await saveImage(u));
  const image = saved.length > 1 ? JSON.stringify(saved) : saved[0] || null;
  const { id } = await q.run(
    'INSERT INTO reports (community_id, user_id, body, image, page, device) VALUES (?, ?, ?, ?, ?, ?)',
    req.c.id,
    req.user.id,
    body,
    image,
    str(req.body.page, 200),
    str(req.body.device, 300),
  );
  // The community's admins read it in 공동체 설정; the operator is told by e-mail and reads every community's in 운영자 현황.
  await notifyOperators(
    `[SaltyApp] 문제 알림 · ${req.c.name}`,
    `${req.c.name} · ${req.user.name} (${req.user.email})\n${str(req.body.page, 200) || ''}\n${str(req.body.device, 300) || ''}\n\n${body}${saved.length ? `\n\n사진 ${saved.length}장은 운영자 현황의 문제 알림에서 볼 수 있어요.` : ''}`,
  );
  res.status(201).json({ id });
});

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

contentRouter.get('/reports', requireAdmin, async (req, res) => {
  res.json(
    (
      await q.all(
      `SELECT r.id, r.body, r.image, r.page, r.device, r.status, r.created_at, u.name AS author, m.name AS member_name
       FROM reports r LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN memberships ms ON ms.community_id = r.community_id AND ms.user_id = r.user_id
       LEFT JOIN members m ON m.id = ms.member_id
       WHERE r.community_id = ? ORDER BY r.status = 'done', r.id DESC`,
      req.c.id,
      )
    ).map((r) => ({ ...r, images: reportImages(r.image) })),
  );
});

contentRouter.patch('/reports/:id', requireAdmin, async (req, res) => {
  const r = await own(req, 'reports', req.params.id);
  if (!REPORT_STATUSES.includes(req.body.status)) fail(400, '상태를 다시 골라 주세요.');
  await q.run('UPDATE reports SET status = ? WHERE id = ?', req.body.status, r.id);
  res.json({ ok: true });
});

contentRouter.delete('/reports/:id', requireAdmin, async (req, res) => {
  const r = await own(req, 'reports', req.params.id);
  await q.run('DELETE FROM reports WHERE id = ?', r.id);
  res.json({ ok: true });
});

contentRouter.post('/posts', async (req, res) => {
  const body = required(req.body.body, '내용', 5000);
  const image = await saveImage(req.body.image);
  const { id } = await q.run(
    'INSERT INTO posts (community_id, user_id, body, image) VALUES (?, ?, ?, ?)',
    req.c.id,
    req.user.id,
    body,
    image,
  );
  await talentToday(req.c, req.user.id, 'post');
  res.status(201).json({ id });
});

contentRouter.delete('/posts/:id', async (req, res) => {
  const p = await own(req, 'posts', req.params.id);
  if (p.user_id !== req.user.id && !req.isAdmin) fail(403, '작성자만 삭제할 수 있어요.');
  await q.run('DELETE FROM posts WHERE id = ?', p.id);
  res.json({ ok: true });
});

contentRouter.post('/posts/:id/react', async (req, res) => {
  const p = await own(req, 'posts', req.params.id);
  const had = await q.get('SELECT 1 FROM reactions WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
  if (had) await q.run('DELETE FROM reactions WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
  else {
    await q.run('INSERT INTO reactions (post_id, user_id) VALUES (?, ?)', p.id, req.user.id);
    await talentToday(req.c, req.user.id, 'amen');
  }
  res.json({ reacted: !had, amen: (await q.get('SELECT COUNT(*) n FROM reactions WHERE post_id = ?', p.id)).n });
});

contentRouter.post('/posts/:id/comments', async (req, res) => {
  const p = await own(req, 'posts', req.params.id);
  const { id } = await q.run(
    'INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, ?)',
    p.id,
    req.user.id,
    required(req.body.body, '댓글', 1000),
  );
  await talentToday(req.c, req.user.id, 'comment');
  res.status(201).json({ id });
});

contentRouter.delete('/comments/:id', async (req, res) => {
  const c = await q.get(
    'SELECT c.* FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ? AND p.community_id = ?',
    Number(req.params.id),
    req.c.id,
  );
  if (!c) fail(404, '댓글을 찾을 수 없어요.');
  if (c.user_id !== req.user.id && !req.isAdmin) fail(403, '작성자만 삭제할 수 있어요.');
  await q.run('DELETE FROM comments WHERE id = ?', c.id);
  res.json({ ok: true });
});

/* ---------- prayer requests ---------- */

/* 나눔's 기도제목 are the ones shared with everyone (scope 'all'); the ones written from 출석 for someone
   stay with their 셀 and are read per person with ?member_id=. */
contentRouter.get('/prayers', async (req, res) => {
  const memberId = Number(req.query.member_id) || null;
  const rows = await q.all(
    `SELECT p.*, u.name AS author, c.name AS cell_name, mm.name AS member_name,
       (SELECT COUNT(*) FROM prayer_marks k WHERE k.prayer_id = p.id) AS prayed,
       CASE WHEN EXISTS (SELECT 1 FROM prayer_marks k WHERE k.prayer_id = p.id AND k.user_id = ?) THEN 1 ELSE 0 END AS iprayed
     FROM prayers p JOIN users u ON u.id = p.user_id LEFT JOIN cells c ON c.id = p.cell_id LEFT JOIN members mm ON mm.id = p.member_id
     WHERE p.community_id = ? AND ${memberId ? 'p.member_id = ?' : "p.scope = 'all'"} ORDER BY p.answered, p.id DESC LIMIT 200`,
    req.user.id,
    req.c.id,
    ...(memberId ? [memberId] : []),
  );
  const out = [];
  for (const p of rows.filter((p) => canSeePrayer(req, p))) {
    const mine = p.user_id === req.user.id;
    out.push({
      ...p,
      mine,
      // 익명 shows as 익명 to everyone, the writer too; only a 관리자 sees who wrote someone else's.
      author: p.anonymous && !(req.isAdmin && !mine) ? '익명' : p.author,
      user_id: p.anonymous && !(req.isAdmin && !mine) ? null : p.user_id,
      prayers: mine
        ? (
            await q.all(
              'SELECT u.name FROM prayer_marks k JOIN users u ON u.id = k.user_id WHERE k.prayer_id = ? ORDER BY k.created_at',
              p.id,
            )
          ).map((r) => r.name)
        : undefined,
    });
  }
  res.json(out);
});

/** 출석's 근황·기도제목 of everyone, newest first, for the sheet in 출석: 관리자 and 교역자 only. */
contentRouter.get('/prayers/sheet', requirePastor, async (req, res) => {
  res.json(
    await q.all(
      `SELECT member_id, news, body, created_at FROM prayers
       WHERE community_id = ? AND member_id IS NOT NULL ORDER BY id DESC LIMIT 5000`,
      req.c.id,
    ),
  );
});

contentRouter.post('/prayers', async (req, res) => {
  // member_id: a 기도제목 the caller writes for someone on the 명부 (only those they may check in 출석).
  const member = req.body.member_id ? await own(req, 'members', req.body.member_id) : null;
  if (member && !(await canCheckMember(req, member))) fail(403, `담당 ${req.c.cell_label}의 구성원만 기도제목을 적을 수 있어요.`);
  // Written for someone from 출석: only their 셀 leaders and 교역자 see it (교역자 only when they have no 셀). Otherwise it is shared with everyone.
  const scope = !member ? 'all' : member.cell_id ? 'leader' : 'pastor';
  const cellId = member ? member.cell_id : req.myCellId;
  if ((scope === 'cell' || scope === 'leader') && !cellId)
    fail(400, `소속된 ${req.c.cell_label}이 없어서 이 공개 범위를 쓸 수 없어요.`);
  // From 출석 a 근황 may stand alone; a shared 기도제목 always needs its text.
  const news = member ? str(req.body.news, 2000) : null;
  const typed = str(req.body.body, 2000);
  if (member) {
    // One 근황·기도제목 a week (Sunday to Saturday) per person: saving again in the same week replaces it.
    const today = localDate();
    const sunday = addDays(today, -new Date(`${today}T00:00:00`).getDay());
    const cur = (await q.all('SELECT id, created_at FROM prayers WHERE community_id = ? AND member_id = ? ORDER BY id DESC', req.c.id, member.id)).find(
      (p) => String(p.created_at).slice(0, 10) >= sunday,
    );
    if (cur) {
      if (!news && !typed) {
        await q.run('DELETE FROM prayers WHERE id = ?', cur.id); // both emptied: this week's is removed
        return res.json({ id: cur.id, removed: true });
      }
      await q.run('UPDATE prayers SET news = ?, body = ?, user_id = ?, cell_id = ?, scope = ? WHERE id = ?', news || null, typed || '', req.user.id, cellId, scope, cur.id);
      return res.json({ id: cur.id, updated: true });
    }
  }
  const text = member && news && !typed ? '' : required(req.body.body, '기도제목', 2000);
  const { id } = await q.run(
    'INSERT INTO prayers (community_id, user_id, cell_id, body, scope, anonymous, member_id, news, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    req.c.id,
    req.user.id,
    cellId,
    text,
    scope,
    member ? 0 : req.body.anonymous ? 1 : 0,
    member?.id ?? null,
    news || null,
    localStamp(),
  );
  await talentToday(req.c, req.user.id, 'prayer');
  // 공동체 전체 waits for a 관리자 or 교역자 unless one of them wrote it.
  if (scope === 'all' && !req.isAdmin && !req.isPastor) await q.run('UPDATE prayers SET approved = 0 WHERE id = ?', id);
  res.status(201).json({ id, pending: scope === 'all' && !req.isAdmin && !req.isPastor });
});

contentRouter.patch('/prayers/:id', async (req, res) => {
  const p = await own(req, 'prayers', req.params.id);
  if (p.user_id !== req.user.id) fail(403, '작성자만 수정할 수 있어요.');
  await q.run(
    'UPDATE prayers SET body = ?, answered = ? WHERE id = ?',
    req.body.body !== undefined ? required(req.body.body, '기도제목', 2000) : p.body,
    req.body.answered !== undefined ? (req.body.answered ? 1 : 0) : p.answered,
    p.id,
  );
  res.json({ ok: true });
});

/** 관리자 or 교역자 lets a 공동체 전체 기도제목 be seen by everyone. */
contentRouter.post('/prayers/:id/approve', requirePastor, async (req, res) => {
  const p = await own(req, 'prayers', req.params.id);
  await q.run('UPDATE prayers SET approved = 1 WHERE id = ?', p.id);
  res.json({ ok: true });
});

contentRouter.delete('/prayers/:id', async (req, res) => {
  const p = await own(req, 'prayers', req.params.id);
  if (p.user_id !== req.user.id && !req.isAdmin) fail(403, '작성자만 삭제할 수 있어요.');
  await q.run('DELETE FROM prayers WHERE id = ?', p.id);
  res.json({ ok: true });
});

contentRouter.post('/prayers/:id/pray', async (req, res) => {
  const p = await own(req, 'prayers', req.params.id);
  if (!canSeePrayer(req, p)) fail(404, '항목을 찾을 수 없어요.');
  const had = await q.get('SELECT 1 FROM prayer_marks WHERE prayer_id = ? AND user_id = ?', p.id, req.user.id);
  if (had) await q.run('DELETE FROM prayer_marks WHERE prayer_id = ? AND user_id = ?', p.id, req.user.id);
  else {
    await q.run('INSERT INTO prayer_marks (prayer_id, user_id) VALUES (?, ?)', p.id, req.user.id);
    await talentToday(req.c, req.user.id, 'pray');
  }
  res.json({ iprayed: !had, prayed: (await q.get('SELECT COUNT(*) n FROM prayer_marks WHERE prayer_id = ?', p.id)).n });
});

/* ---------- 설교 ---------- */

/** A video link must be http(s); anything else is dropped rather than shown as a link. */
function videoUrl(v) {
  const s = str(v, 500);
  if (!s) return null;
  if (!/^https?:[/][/][^\s]+$/i.test(s)) fail(400, '영상 링크는 https://로 시작하는 주소로 적어 주세요.');
  return s;
}

/* The channel's 라이브 (the /streams tab, not its uploads): their ids come from that page, their exact dates
   from the channel's public RSS feed (the latest 15 videos); only those in both are 라이브. */
const liveCache = new Map(); // channel address -> { at, items: [{ id, title, date, url }] }, newest first
const LIVE_TTL = 2 * 60 * 1000; // short, so a 라이브 that has just begun shows up within a couple of minutes

async function ytText(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ko-KR,ko;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' },
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw new Error(`youtube ${r.status}`);
  return r.text();
}

/** The channel's /streams page address from a stored channel link (@handle or /channel/UC…), or null. */
function streamsUrl(channel) {
  try {
    const u = new URL(channel);
    if (!/^(www[.])?youtube[.]com$/i.test(u.hostname)) return null;
    const seg = u.pathname.split('/').filter(Boolean);
    if (seg[0]?.startsWith('@')) return `https://www.youtube.com/${seg[0]}/streams`;
    if (seg[0] === 'channel' && seg[1]) return `https://www.youtube.com/channel/${seg[1]}/streams`;
  } catch {
    /* not an address */
  }
  return null;
}

const kstDate = (iso) => new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString().slice(0, 10);
const xmlText = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function liveStreams(channel) {
  const page = streamsUrl(channel);
  if (!page) return [];
  const hit = liveCache.get(page);
  if (hit && Date.now() - hit.at < LIVE_TTL) return hit.items;
  try {
    const html = await ytText(page);
    // What the /streams page shows, newest first: id, title and whether it is on air right now
    // (a 라이브 in progress carries the LIVE badge; a finished one shows its length instead).
    const seen = new Map();
    const blocks = [
      ...html.matchAll(/"richItemRenderer":\{"content":\{"lockupViewModel":\{[^]*?"contentId":"([\w-]{11})"([^]*?)(?="richItemRenderer"|$)/g),
      ...html.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"([^]*?)(?="videoRenderer":\{"videoId"|$)/g),
    ];
    for (const m of blocks) {
      if (seen.has(m[1])) continue;
      const text = m[0];
      seen.set(m[1], {
        now: /THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE|BADGE_STYLE_TYPE_LIVE_NOW|"style":"LIVE"/.test(text),
        title: text.match(/"title":\{"content":"((?:[^"\\]|\\.)*)"/)?.[1] || text.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/)?.[1] || '',
      });
    }
    // The exact date of each comes from the channel's public RSS feed; a 라이브 that is on air but not in the feed yet is today's.
    const dates = new Map();
    const channelId = html.match(/channel_id=(UC[\w-]{22})/)?.[1] || html.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
    const titles = new Map();
    if (channelId) {
      try {
        const xml = await ytText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
        for (const m of xml.matchAll(/<entry>[^]*?<\/entry>/g)) {
          const id = m[0].match(/<yt:videoId>([\w-]{11})</)?.[1];
          const published = m[0].match(/<published>([^<]+)</)?.[1];
          if (id && published) {
            dates.set(id, kstDate(published));
            titles.set(id, xmlText(m[0].match(/<title>([^<]*)</)?.[1] || ''));
          }
        }
      } catch {
        /* no feed: only what is on air can be placed (today) */
      }
    }
    const todayKst = kstDate(new Date().toISOString());
    const unescape = (t) => {
      try {
        return JSON.parse(`"${t}"`);
      } catch {
        return t;
      }
    };
    const items = [...seen]
      .map(([id, v]) => ({
        id,
        title: titles.get(id) || unescape(v.title),
        date: dates.get(id) || (v.now ? todayKst : null),
        url: `https://www.youtube.com/watch?v=${id}`,
        now: v.now,
      }))
      .filter((v) => v.date)
      .sort((a, b) => b.date.localeCompare(a.date));
    liveCache.set(page, { at: Date.now(), items });
    return items;
  } catch {
    return hit?.items || []; // YouTube unreachable: what was known, else nothing
  }
}

/** Is the channel on air right now? (for the 홈 banner) */
contentRouter.get('/sermons/live-now', async (req, res) => {
  const now = (await liveStreams(req.c.sermon_channel)).find((v) => v.now) || null;
  res.json({ live: now ? { title: now.title, url: now.url } : null });
});

/** The week (Sunday to Saturday) a 설교 belongs to: one 설교 a week. */
contentRouter.post('/sermons/week', async (req, res) => {
  const start = req.body.start;
  if (!isDate(start) || new Date(`${start}T00:00:00`).getDay() !== 0) fail(400, '주의 시작은 일요일 날짜여야 해요.');
  const end = addDays(start, 6);
  // A week may hold more than one 설교 (added by hand): sermon_id picks one, else the newest.
  const inWeek = () => q.all('SELECT id, title FROM sermons WHERE community_id = ? AND date >= ? AND date <= ? ORDER BY id', req.c.id, start, end);
  let list = await inWeek();
  const pickId = list.find((s) => s.id === Number(req.body.sermon_id))?.id ?? list[list.length - 1]?.id;
  let sermon = pickId ? await q.get('SELECT * FROM sermons WHERE id = ?', pickId) : null;
  const live = (await liveStreams(req.c.sermon_channel)).find((v) => v.date >= start && v.date <= end) || null;
  // A 라이브 of that week with no 설교 yet becomes it, so a 말씀 요약 and 노트 can hang on it.
  if (!sermon && live) {
    const r = await q.run(
      'INSERT INTO sermons (community_id, date, title, video_url, created_by) VALUES (?, ?, ?, ?, ?)',
      req.c.id,
      start,
      str(live.title, 100) || sermonTitle(start),
      live.url,
      req.user.id,
    );
    sermon = await q.get('SELECT * FROM sermons WHERE id = ?', r.id);
    list = await inWeek();
  }
  // A 설교 made only so someone could write a 노트 picks up the 라이브 when it shows up.
  if (sermon && live && !sermon.video_url) {
    await q.run('UPDATE sermons SET video_url = ?, title = ? WHERE id = ?', live.url, sermon.title === sermonTitle(sermon.date) ? str(live.title, 100) || sermon.title : sermon.title, sermon.id);
    sermon = await q.get('SELECT * FROM sermons WHERE id = ?', sermon.id);
  }
  const mine = sermon ? await q.get('SELECT body, updated_at FROM sermon_notes WHERE sermon_id = ? AND user_id = ?', sermon.id, req.user.id) : null;
  res.json({ start, end, sermon: sermon || null, list, live, mine: mine || null });
});

/** 내 노트 of a week that has no 설교 yet (no 라이브 either): the 설교 is made with it, so the note has somewhere to live. */
contentRouter.put('/sermons/week/note', async (req, res) => {
  const start = req.body.start;
  if (!isDate(start) || new Date(`${start}T00:00:00`).getDay() !== 0) fail(400, '주의 시작은 일요일 날짜여야 해요.');
  let s = await q.get('SELECT * FROM sermons WHERE community_id = ? AND date >= ? AND date <= ? ORDER BY id DESC LIMIT 1', req.c.id, start, addDays(start, 6));
  if (!s) {
    const r = await q.run('INSERT INTO sermons (community_id, date, title, created_by) VALUES (?, ?, ?, ?)', req.c.id, start, sermonTitle(start), req.user.id);
    s = await q.get('SELECT * FROM sermons WHERE id = ?', r.id);
  }
  const body = str(req.body.body, 20000) || '';
  if (!body) {
    await q.run('DELETE FROM sermon_notes WHERE sermon_id = ? AND user_id = ?', s.id, req.user.id);
    return res.json({ ok: true, body: '' });
  }
  await q.run(
    `INSERT INTO sermon_notes (sermon_id, user_id, body, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (sermon_id, user_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    s.id,
    req.user.id,
    body,
    localStamp(),
  );
  await talentToday(req.c, req.user.id, 'sermon');
  res.json({ ok: true, body });
});

/** The title when none is typed: '12월 6일 설교'. */
const sermonTitle = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 설교`;

contentRouter.get('/sermons', async (req, res) => {
  res.json(
    await q.all(
      `SELECT s.id, s.date, s.title, s.passage, s.preacher, s.video_url,
         CASE WHEN EXISTS (SELECT 1 FROM sermon_notes n WHERE n.sermon_id = s.id AND n.user_id = ? AND n.body <> '') THEN 1 ELSE 0 END AS has_note
       FROM sermons s WHERE s.community_id = ? ORDER BY s.date DESC, s.id DESC LIMIT 200`,
      req.user.id,
      req.c.id,
    ),
  );
});

contentRouter.get('/sermons/:id', async (req, res) => {
  const sermon = await own(req, 'sermons', req.params.id);
  const mine = await q.get('SELECT body, updated_at FROM sermon_notes WHERE sermon_id = ? AND user_id = ?', sermon.id, req.user.id);
  res.json({ sermon, mine: mine || null });
});

contentRouter.post('/sermons', requirePastor, async (req, res) => {
  if (!isDate(req.body.date)) fail(400, '날짜 형식이 올바르지 않아요.');
  const r = await q.run(
    'INSERT INTO sermons (community_id, date, title, passage, preacher, video_url, summary, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    req.c.id,
    req.body.date,
    str(req.body.title, 100) || sermonTitle(req.body.date),
    str(req.body.passage, 100),
    str(req.body.preacher, 50),
    videoUrl(req.body.video_url),
    str(req.body.summary, 20000),
    req.user.id,
  );
  res.status(201).json(await q.get('SELECT * FROM sermons WHERE id = ?', r.id));
});

contentRouter.patch('/sermons/:id', requirePastor, async (req, res) => {
  const s = await own(req, 'sermons', req.params.id);
  if (req.body.date !== undefined && !isDate(req.body.date)) fail(400, '날짜 형식이 올바르지 않아요.');
  await q.run(
    'UPDATE sermons SET date = ?, title = ?, passage = ?, preacher = ?, video_url = ?, summary = ? WHERE id = ?',
    req.body.date ?? s.date,
    req.body.title !== undefined ? str(req.body.title, 100) || sermonTitle(req.body.date ?? s.date) : s.title,
    req.body.passage !== undefined ? str(req.body.passage, 100) : s.passage,
    req.body.preacher !== undefined ? str(req.body.preacher, 50) : s.preacher,
    req.body.video_url !== undefined ? videoUrl(req.body.video_url) : s.video_url,
    req.body.summary !== undefined ? str(req.body.summary, 20000) : s.summary,
    s.id,
  );
  res.json(await q.get('SELECT * FROM sermons WHERE id = ?', s.id));
});

contentRouter.delete('/sermons/:id', requirePastor, async (req, res) => {
  const s = await own(req, 'sermons', req.params.id);
  await q.run('DELETE FROM sermons WHERE id = ?', s.id);
  res.json({ ok: true });
});

/** My 설교 노트, newest sermon first (only mine, with the sermon's date and title). */
contentRouter.get('/sermon-notes', async (req, res) => {
  res.json(
    await q.all(
      `SELECT n.sermon_id, n.body, n.updated_at, s.date, s.title, s.passage
       FROM sermon_notes n JOIN sermons s ON s.id = n.sermon_id
       WHERE s.community_id = ? AND n.user_id = ? AND n.body <> '' ORDER BY s.date DESC, s.id DESC`,
      req.c.id,
      req.user.id,
    ),
  );
});

/** The notes members wrote on one 설교 (?sermon_id=), with their 셀: 관리자 and 교역자 only. */
contentRouter.get('/sermon-notes/all', requirePastor, async (req, res) => {
  const s = await own(req, 'sermons', req.query.sermon_id);
  const rows = await q.all(
    `SELECT u.name AS author, n.body, n.updated_at, c.id AS cell_id, c.name AS cell_name, g.name AS group_name, c.sort AS cell_sort
     FROM sermon_notes n JOIN users u ON u.id = n.user_id
     LEFT JOIN memberships ms ON ms.user_id = u.id AND ms.community_id = ?
     LEFT JOIN members m ON m.id = ms.member_id
     LEFT JOIN cells c ON c.id = m.cell_id AND c.archived = 0
     LEFT JOIN cell_groups g ON g.id = c.group_id
     WHERE n.sermon_id = ? AND n.user_id <> ? AND n.body <> ''
     ORDER BY CASE WHEN c.id IS NULL THEN 1 ELSE 0 END, c.sort, c.id, u.name`,
    req.c.id,
    s.id,
    req.user.id,
  );
  res.json(
    rows.map((r) => ({
      author: r.author,
      body: r.body,
      updated_at: r.updated_at,
      cell_id: r.cell_id,
      cell: r.cell_id ? (req.c.group_label && r.group_name ? `${r.group_name} ${r.cell_name}` : r.cell_name) : null,
    })),
  );
});

contentRouter.put('/sermons/:id/note', async (req, res) => {
  const s = await own(req, 'sermons', req.params.id);
  const body = str(req.body.body, 20000) || '';
  if (!body) {
    await q.run('DELETE FROM sermon_notes WHERE sermon_id = ? AND user_id = ?', s.id, req.user.id);
    return res.json({ ok: true, body: '' });
  }
  await q.run(
    `INSERT INTO sermon_notes (sermon_id, user_id, body, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (sermon_id, user_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    s.id,
    req.user.id,
    body,
    localStamp(),
  );
  await talentToday(req.c, req.user.id, 'sermon');
  res.json({ ok: true, body });
});

/* ---------- calendar ---------- */

contentRouter.get('/events', async (req, res) => {
  const from = isDate(req.query.from) ? req.query.from : localDate().slice(0, 8) + '01';
  const to = isDate(req.query.to) ? req.query.to : addDays(from, 41);
  const events = await visibleEvents(req, from, to);
  const birthdays = [];
  const members = await q.all(
    'SELECT id, name, birthday, cell_id FROM members WHERE community_id = ? AND archived = 0 AND birthday IS NOT NULL',
    req.c.id,
  );
  const visible = birthdayFilter(req);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const m of members) if (m.birthday.slice(-5) === d.slice(5) && visible(m)) birthdays.push({ id: m.id, name: m.name, date: d });
  }
  res.json({ events, birthdays });
});

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * Validated event columns, in the order the INSERT/UPDATE below use.
 * start_time applies to start_date and end_time to end_date; no start_time = all-day.
 * Admins write community events; everyone else can only keep private ("나만 보기") ones.
 */
function eventInput(req) {
  const body = req.body;
  const start = isDate(body.start_date) ? body.start_date : fail(400, '시작일을 입력해 주세요.');
  const end = isDate(body.end_date) && body.end_date >= start ? body.end_date : start;
  let startTime = null;
  let endTime = null;
  if (body.start_time) {
    if (!TIME_RE.test(body.start_time)) fail(400, '시작 시간을 확인해 주세요.');
    startTime = body.start_time;
    if (body.end_time) {
      if (!TIME_RE.test(body.end_time)) fail(400, '끝나는 시간을 확인해 주세요.');
      endTime = body.end_time;
    } else if (end === start) {
      endTime = fromMinutes(Math.min(toMinutes(startTime) + 60, 23 * 60 + 59));
    }
    if (end === start && toMinutes(endTime) <= toMinutes(startTime)) fail(400, '끝나는 시간이 시작 시간보다 늦어야 해요.');
  }
  const isPrivate = !req.isAdmin || !!body.private;
  const ranged = !isPrivate && !!body.ranged;
  const audience = ranged ? parseAudience(body.audience) : [];
  if (ranged && !audience.length) fail(400, '공유할 범위를 하나 이상 골라 주세요.');
  return {
    isPrivate,
    ranged,
    audience,
    values: [
      required(body.title, '일정 이름', 60),
      start,
      end,
      startTime ? null : str(body.time, 20), // the old free-text time only stays on all-day events
      startTime,
      endTime,
      str(body.location, 100),
      str(body.memo, 2000),
      !isPrivate && !ranged && body.leaders_only ? 1 : 0,
      isPrivate ? 1 : 0,
      str(body.color, 20),
    ],
  };
}

const AUDIENCE_KINDS = { group: 'cell_groups', cell: 'cells', unit: 'org_units', team: 'teams' };

/** The chosen range from the request: [{ kind, id }], no repeats, only known kinds. */
function parseAudience(list) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    const id = Number(a?.id);
    if (!AUDIENCE_KINDS[a?.kind] || !Number.isInteger(id) || seen.has(`${a.kind}:${id}`)) continue;
    seen.add(`${a.kind}:${id}`);
    out.push({ kind: a.kind, id });
  }
  return out.slice(0, 100);
}

/** The chosen range limited to ones that exist in this community; a shared event needs at least one. */
async function checkedAudience(req, ranged, audience) {
  if (!ranged) return [];
  const valid = [];
  for (const a of audience) {
    if (await q.get(`SELECT id FROM ${AUDIENCE_KINDS[a.kind]} WHERE id = ? AND community_id = ?`, a.id, req.c.id)) valid.push(a);
  }
  if (!valid.length) fail(400, '공유할 범위를 하나 이상 골라 주세요.');
  return valid;
}

/** Replaces who an event is shared with. */
async function saveAudience(eventId, audience) {
  await q.run('DELETE FROM event_audience WHERE event_id = ?', eventId);
  for (const a of audience) await q.run('INSERT INTO event_audience (event_id, kind, ref_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', eventId, a.kind, a.id);
}

/** What an admin may share an event with: 교구, 셀, 조직도 칸 (with the path above it) and 팀. */
contentRouter.get('/events/targets', requireAdmin, async (req, res) => {
  const cid = req.c.id;
  const units = await q.all('SELECT id, parent_id, name FROM org_units WHERE community_id = ? ORDER BY sort, id', cid);
  const byId = new Map(units.map((u) => [u.id, u]));
  const path = (u) => {
    const names = [];
    for (let cur = u, n = 0; cur && n < 10; cur = byId.get(cur.parent_id), n++) names.unshift(cur.name);
    return names.join(' › ');
  };
  res.json({
    groups: await q.all('SELECT id, name FROM cell_groups WHERE community_id = ? AND archived = 0 ORDER BY sort, id', cid),
    cells: await q.all('SELECT id, name, group_id FROM cells WHERE community_id = ? AND archived = 0 ORDER BY sort, id', cid),
    units: units.map((u) => ({ id: u.id, name: path(u) })),
    teams: await q.all('SELECT id, name FROM teams WHERE community_id = ? ORDER BY sort, id', cid),
  });
});

/** Private events belong to their author; community events to the admins. */
async function editableEvent(req) {
  const e = await own(req, 'events', req.params.id);
  if (e.private ? e.created_by !== req.user.id : !req.isAdmin) fail(403, '이 일정을 바꿀 권한이 없어요.');
  return e;
}

contentRouter.post('/events', async (req, res) => {
  const { values, ranged, audience: wanted } = eventInput(req);
  const audience = await checkedAudience(req, ranged, wanted);
  const { id } = await q.run(
    `INSERT INTO events (title, start_date, end_date, time, start_time, end_time, location, memo, leaders_only, private, color,
       community_id, created_by, ranged)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ...values,
    req.c.id,
    req.user.id,
    ranged ? 1 : 0,
  );
  if (ranged) await saveAudience(id, audience);
  res.status(201).json(await q.get('SELECT * FROM events WHERE id = ?', id));
});

contentRouter.patch('/events/:id', async (req, res) => {
  const e = await editableEvent(req);
  const { isPrivate, values, ranged, audience: wanted } = eventInput(req);
  const audience = await checkedAudience(req, ranged, wanted);
  await q.run(
    `UPDATE events SET title = ?, start_date = ?, end_date = ?, time = ?, start_time = ?, end_time = ?, location = ?, memo = ?,
       leaders_only = ?, private = ?, color = ?, ranged = ?
     WHERE id = ?`,
    ...values,
    ranged ? 1 : 0,
    e.id,
  );
  await saveAudience(e.id, audience);
  // An admin turning a community event into a private one becomes its owner, so it stays visible to them.
  if (isPrivate && !e.private) await q.run('UPDATE events SET created_by = ? WHERE id = ?', req.user.id, e.id);
  res.json(await q.get('SELECT * FROM events WHERE id = ?', e.id));
});

contentRouter.delete('/events/:id', async (req, res) => {
  const e = await editableEvent(req);
  await q.run('DELETE FROM events WHERE id = ?', e.id);
  res.json({ ok: true });
});

/* ---------- bulletins ---------- */

const BLOCK_TYPES = ['scripture', 'sermon', 'order', 'songs', 'notice', 'text', 'image'];

/** Validated bulletin blocks; image blocks are stored, so this is async. */
async function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return Promise.all(blocks.slice(0, 60).map(async (b) => {
    if (!BLOCK_TYPES.includes(b?.type)) fail(400, '알 수 없는 블록이에요.');
    const out = { id: str(b.id, 40) || randomToken(6), type: b.type, title: str(b.title, 100) };
    switch (b.type) {
      case 'scripture':
        return { ...out, reference: str(b.reference, 100), text: str(b.text, 5000) };
      case 'sermon':
        return { ...out, sermonTitle: str(b.sermonTitle, 100), preacher: str(b.preacher, 40), reference: str(b.reference, 100) };
      case 'order':
        return {
          ...out,
          items: (Array.isArray(b.items) ? b.items : []).slice(0, 40).map((i) => ({ label: str(i.label, 40), person: str(i.person, 60) })),
        };
      case 'songs':
        return {
          ...out,
          items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((i) => ({ title: str(i.title, 80), key: str(i.key, 10), note: str(i.note, 100) })),
        };
      case 'notice':
        return { ...out, items: (Array.isArray(b.items) ? b.items : []).slice(0, 40).map((i) => str(i, 1000)).filter(Boolean) };
      case 'text':
        return { ...out, body: str(b.body, 10000) };
      case 'image':
        return { ...out, url: await saveImage(b.url), caption: str(b.caption, 200) };
    }
  }));
}

const DEFAULT_BLOCKS = () => [
  { id: randomToken(6), type: 'sermon', title: '말씀', sermonTitle: '', preacher: '', reference: '' },
  { id: randomToken(6), type: 'scripture', title: '본문 말씀', reference: '', text: '' },
  {
    id: randomToken(6),
    type: 'order',
    title: '예배 순서',
    items: ['찬양', '대표기도', '성경봉독', '설교', '봉헌', '광고', '축도'].map((label) => ({ label, person: '' })),
  },
  { id: randomToken(6), type: 'songs', title: '찬양 콘티', items: [{ title: '', key: '', note: '' }] },
  { id: randomToken(6), type: 'notice', title: '광고', items: [''] },
];

contentRouter.get('/bulletins', async (req, res) => {
  res.json(
    (await q.all(
      `SELECT id, title, date, published, slug, updated_at, blocks FROM bulletins
       WHERE community_id = ? ${req.isAdmin ? '' : 'AND published = 1'} ORDER BY date DESC, id DESC`,
      req.c.id,
    )).map((b) => {
      const blocks = JSON.parse(b.blocks);
      const sermon = blocks.find((x) => x.type === 'sermon');
      const scripture = blocks.find((x) => x.type === 'scripture');
      return {
        ...b,
        blocks: undefined,
        sermonTitle: sermon?.sermonTitle || null,
        reference: sermon?.reference || scripture?.reference || null,
      };
    }),
  );
});

contentRouter.post('/bulletins', requireAdmin, async (req, res) => {
  let blocks = DEFAULT_BLOCKS();
  let title = str(req.body.title, 60) || '주일 예배';
  if (req.body.copy_from) {
    const src = await own(req, 'bulletins', req.body.copy_from);
    blocks = JSON.parse(src.blocks).map((b) => ({ ...b, id: randomToken(6) }));
    title = str(req.body.title, 60) || src.title;
  }
  const date = isDate(req.body.date) ? req.body.date : localDate();
  const { id } = await q.run(
    'INSERT INTO bulletins (community_id, title, date, blocks, slug, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    req.c.id,
    title,
    date,
    JSON.stringify(blocks),
    randomToken(9),
    req.user.id,
  );
  res.status(201).json({ id });
});

contentRouter.get('/bulletins/:id', async (req, res) => {
  const b = await own(req, 'bulletins', req.params.id);
  if (!b.published && !req.isAdmin) fail(404, '주보를 찾을 수 없어요.');
  res.json({ ...b, blocks: JSON.parse(b.blocks) });
});

contentRouter.put('/bulletins/:id', requireAdmin, async (req, res) => {
  const b = await own(req, 'bulletins', req.params.id);
  await q.run(
    'UPDATE bulletins SET title = ?, date = ?, blocks = ?, updated_at = ? WHERE id = ?',
    required(req.body.title, '예배 이름', 60),
    isDate(req.body.date) ? req.body.date : b.date,
    JSON.stringify(await cleanBlocks(req.body.blocks)),
    localStamp(),
    b.id,
  );
  const nb = await q.get('SELECT * FROM bulletins WHERE id = ?', b.id);
  res.json({ ...nb, blocks: JSON.parse(nb.blocks) });
});

contentRouter.post('/bulletins/:id/publish', requireAdmin, async (req, res) => {
  const b = await own(req, 'bulletins', req.params.id);
  await q.run('UPDATE bulletins SET published = ? WHERE id = ?', req.body.published === false ? 0 : 1, b.id);
  res.json({ ok: true, published: req.body.published !== false, slug: b.slug });
});

contentRouter.delete('/bulletins/:id', requireAdmin, async (req, res) => {
  const b = await own(req, 'bulletins', req.params.id);
  await q.run('DELETE FROM bulletins WHERE id = ?', b.id);
  res.json({ ok: true });
});

/* ---------- public bulletin (no login) ---------- */

export const publicBulletinRouter = Router();
publicBulletinRouter.get('/:slug', async (req, res) => {
  const b = await q.get('SELECT * FROM bulletins WHERE slug = ? AND published = 1', String(req.params.slug));
  if (!b) fail(404, '주보를 찾을 수 없어요.');
  const c = await q.get('SELECT name, church_name FROM communities WHERE id = ?', b.community_id);
  res.json({ title: b.title, date: b.date, updated_at: b.updated_at, blocks: JSON.parse(b.blocks), community: c });
});
