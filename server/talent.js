import { Router } from 'express';
import { q, tx } from './db.js';
import { requireAdmin } from './access.js';
import { fail, josa, localDate, localStamp, str } from './util.js';

/*
 * 달란트: points each person collects in a community, like a bankbook. Every change is a row of
 * talent_tx (amount + or −), so the balance is their sum and the history is the rows themselves.
 * Points come from rules the 관리자 sets (출석, 셀 모임, 묵상 …), from a 관리자 giving or taking them,
 * and from one person sending to another. The 관리자 also names them (달란트, 포인트, 씨앗 …).
 * Mounted under /api/c/:cid (community already loaded).
 */
export const talentRouter = Router({ mergeParams: true });

/**
 * What the app can give points for, in the order the settings suggest them. The 관리자 adds the
 * ones they want (talentOf keeps only those with points); ref keeps one award per thing.
 */
export const TALENT_RULES = {
  attend: '예배 출석',
  cell: '셀 모임 출석',
  qr: 'QR로 직접 출석 (예배마다)',
  qt: '묵상 나눔 쓰기 (하루 한 번)',
  prayer: '기도제목 쓰기 (하루 한 번)',
  pray: '기도제목에 함께 기도했어요 (하루 한 번)',
  post: '나눔 글 쓰기 (하루 한 번)',
  comment: '댓글 쓰기 (하루 한 번)',
  amen: '나눔에 아멘 누르기 (하루 한 번)',
  sermon: '설교 노트 쓰기 (하루 한 번)',
  routine: '루틴 체크 (하루 한 번)',
};
const DEFAULT_NAME = '달란트';
const MAX_AMOUNT = 100000;

/** The community's 달란트 settings, checked and filled in: { name, rules: { attend: n, … }, transfer, fee }. */
export function talentOf(c) {
  let raw = null;
  try {
    raw = JSON.parse(c.talent || 'null');
  } catch {
    raw = null;
  }
  const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 10) : DEFAULT_NAME;
  // Only the ones the 관리자 turned on (1 or more); a community that never saved starts with 예배 출석.
  const rules = {};
  for (const k of Object.keys(TALENT_RULES)) {
    const n = Number(raw ? raw.rules?.[k] : k === 'attend' ? 1 : 0);
    if (Number.isInteger(n) && n >= 1 && n <= 1000) rules[k] = n;
  }
  // transfer: whether people may send to each other; fee: the percent kept out of what is sent.
  const fee = Number(raw?.fee);
  return { name, rules, transfer: raw?.transfer !== false, fee: Number.isInteger(fee) && fee >= 0 && fee <= 100 ? fee : 0, qr: qrOf(raw?.qr) };
}

const wholeOr = (v, min, max, none) => (v === null || v === undefined || v === '' ? none : Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : none);

/**
 * QR 출석 timing, in minutes from the 예배's start: before / after limit when it can be done (null:
 * no limit), late what one who comes after the start earns
 * (null: the same as on time). A late one is still 출석, only its points differ.
 */
function qrOf(v) {
  return {
    before: wholeOr(v?.before, 0, 1440, null),
    after: wholeOr(v?.after, 0, 1440, null),
    late: wholeOr(v?.late, 0, 1000, null),
  };
}

/** Where now stands against a 예배's time: { state: 'ok' | 'early' | 'closed', late, message }. */
export function qrTiming(c, s, now = new Date()) {
  const { before, after } = talentOf(c).qr;
  if (!/^\d{2}:\d{2}$/.test(s.time || '')) return { state: 'ok', late: false }; // no time set: nothing to compare
  const start = Date.parse(`${s.date}T${s.time}:00Z`);
  const here = Date.parse(`${localStamp(now).replace(' ', 'T')}Z`);
  const diff = Math.floor((here - start) / 60000);
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  if (before !== null && diff < -before) return { state: 'early', late: false, message: `${hhmm(start - before * 60000)}부터 출석할 수 있어요. (예배 ${s.time})` };
  if (after !== null && diff > after) return { state: 'closed', late: true, message: `출석 시간이 지났어요. (예배 ${s.time}, 시작 ${after}분 뒤까지)` };
  return { state: 'ok', late: diff > 0 }; // on time until the start's minute is over
}

/** The QR 출석 points: the full amount on time, the late amount (or the same) after the start. */
export async function talentQr(c, userId, serviceId, late) {
  const t = talentOf(c);
  const full = t.rules.qr;
  if (!userId || !full) return;
  const amount = late && t.qr.late !== null ? t.qr.late : full;
  await talentAward(c, userId, 'qr', serviceId, amount);
}

/** What the one sent to receives: the amount less the fee (rounded up in the fee's favour). */
const afterFee = (amount, fee) => amount - Math.ceil((amount * fee) / 100);

/** Gives a rule's points once per (person, rule, ref); does nothing when the rule is off. */
export async function talentAward(c, userId, rule, ref, amountOverride) {
  if (!userId) return;
  const amount = amountOverride ?? talentOf(c).rules[rule];
  if (!amount) return;
  await q.run(
    `INSERT INTO talent_tx (community_id, user_id, amount, kind, rule, ref, created_at) VALUES (?, ?, ?, 'rule', ?, ?, ?)
     ON CONFLICT DO NOTHING`,
    c.id,
    userId,
    amount,
    rule,
    String(ref),
    localStamp(),
  );
}

/** Takes back what talentAward gave (an attendance unchecked). */
export async function talentRevoke(c, userId, rule, ref) {
  if (!userId) return;
  await q.run("DELETE FROM talent_tx WHERE community_id = ? AND user_id = ? AND kind = 'rule' AND rule = ? AND ref = ?", c.id, userId, rule, String(ref));
}

const WORSHIP = new Set(['present', 'both', 'late', 'online']);
const MEETING = new Set(['both', 'cell']);

/** After a 명부 person's attendance changed: their account gets or loses 출석 and 셀 모임 points. */
export async function talentAttendance(c, memberId, serviceId, status) {
  const ms = await q.get('SELECT user_id FROM memberships WHERE community_id = ? AND member_id = ?', c.id, memberId);
  if (!ms) return; // no app account: nowhere to put points
  for (const [rule, on] of [
    ['attend', WORSHIP.has(status)],
    ['cell', MEETING.has(status)],
  ]) {
    if (on) await talentAward(c, ms.user_id, rule, serviceId);
    else await talentRevoke(c, ms.user_id, rule, serviceId);
  }
}

/** Once a day: 묵상, 기도제목, 나눔, 루틴. */
export const talentToday = (c, userId, rule) => talentAward(c, userId, rule, localDate());

const balanceOf = async (cid, userId) =>
  Number((await q.get('SELECT COALESCE(SUM(amount), 0) AS n FROM talent_tx WHERE community_id = ? AND user_id = ?', cid, userId)).n) || 0;

/** The people of the community: account holders, with their 셀 to tell apart the same names. */
async function peopleOf(req) {
  return q.all(
    `SELECT u.id, COALESCE(m.name, u.name) AS name, c.name AS cell_name
     FROM memberships ms JOIN users u ON u.id = ms.user_id
       LEFT JOIN members m ON m.id = ms.member_id LEFT JOIN cells c ON c.id = m.cell_id
     WHERE ms.community_id = ? ORDER BY 2`,
    req.c.id,
  );
}

const amountOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > MAX_AMOUNT) fail(400, `1부터 ${MAX_AMOUNT.toLocaleString()} 사이의 정수를 적어 주세요.`);
  return n;
};

/** My bankbook: balance, history (newest first) and who I can send to. */
talentRouter.get('/talent', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const history = await q.all(
    `SELECT t.id, t.amount, t.kind, t.rule, t.ref, t.memo, t.created_at, o.name AS other_name
     FROM talent_tx t LEFT JOIN users o ON o.id = t.other_user_id
     WHERE t.community_id = ? AND t.user_id = ? ORDER BY t.id DESC LIMIT ?`,
    req.c.id,
    req.user.id,
    limit,
  );
  res.json({
    settings: talentOf(req.c),
    labels: TALENT_RULES,
    balance: await balanceOf(req.c.id, req.user.id),
    history,
    me: req.user.id, // what my QR carries: the one who scans it sends to me
  });
});

/** Who a scanned QR is for (name and 셀), so the sender sees who gets it before sending. */
talentRouter.get('/talent/person/:id', async (req, res) => {
  const p = (await peopleOf(req)).find((x) => x.id === Number(req.params.id));
  if (!p) fail(404, '받을 사람을 찾을 수 없어요.');
  res.json(p);
});

/** Sends some of mine to someone else in the community (the app asks for it only after scanning their QR). */
talentRouter.post('/talent/send', async (req, res) => {
  const { name, transfer, fee } = talentOf(req.c);
  if (!transfer) fail(403, `지금은 ${josa(name, '을/를')} 서로 주고받을 수 없어요.`);
  const to = Number(req.body.to);
  const amount = amountOf(req.body.amount);
  if (amount < 0) fail(400, '보낼 개수를 적어 주세요.');
  if (to === req.user.id) fail(400, '나에게는 보낼 수 없어요.');
  const target = await q.get(
    'SELECT u.id, u.name FROM memberships ms JOIN users u ON u.id = ms.user_id WHERE ms.community_id = ? AND ms.user_id = ?',
    req.c.id,
    to,
  );
  if (!target) fail(404, '받을 사람을 찾을 수 없어요.');
  const memo = str(req.body.memo, 60);
  const got = afterFee(amount, fee);
  if (got < 1) fail(400, `수수료를 빼면 받는 ${josa(name, '이/가')} 없어요. 더 많이 보내 주세요.`);
  await tx(async () => {
    if ((await balanceOf(req.c.id, req.user.id)) < amount) fail(400, `${josa(name, '이/가')} 모자라요.`);
    const at = localStamp();
    // The sender's row keeps the fee percent in `rule` (unused for sends) so the history can say what was kept.
    await q.run(
      "INSERT INTO talent_tx (community_id, user_id, amount, kind, rule, other_user_id, memo, created_at) VALUES (?, ?, ?, 'send', ?, ?, ?, ?)",
      req.c.id,
      req.user.id,
      -amount,
      String(amount - got),
      target.id,
      memo,
      at,
    );
    await q.run(
      "INSERT INTO talent_tx (community_id, user_id, amount, kind, other_user_id, memo, created_at) VALUES (?, ?, ?, 'receive', ?, ?, ?)",
      req.c.id,
      target.id,
      got,
      req.user.id,
      memo,
      at,
    );
  });
  res.json({ balance: await balanceOf(req.c.id, req.user.id), received: got });
});

/* ---------- 관리자 ---------- */

/** Everyone's balance, and the settings. */
talentRouter.get('/talent/admin', requireAdmin, async (req, res) => {
  const sums = new Map(
    (await q.all('SELECT user_id, SUM(amount) AS n FROM talent_tx WHERE community_id = ? GROUP BY user_id', req.c.id)).map((r) => [r.user_id, Number(r.n) || 0]),
  );
  const people = (await peopleOf(req)).map((p) => ({ ...p, balance: sums.get(p.id) || 0 }));
  // The 예배 set up in 출석 (today and later, with a time), so the QR 출석 times can be shown for them.
  const services = await q.all(
    "SELECT id, title, date, time FROM services WHERE community_id = ? AND date >= ? AND time IS NOT NULL AND time <> '' ORDER BY date, time LIMIT 12",
    req.c.id,
    localDate(),
  );
  res.json({ settings: talentOf(req.c), labels: TALENT_RULES, people, services });
});

/** Name and rules. */
talentRouter.put('/talent/settings', requireAdmin, async (req, res) => {
  const name = str(req.body.name, 10);
  if (!name) fail(400, '이름을 적어 주세요.');
  const rules = {};
  for (const k of Object.keys(TALENT_RULES)) {
    if (req.body.rules?.[k] === undefined || req.body.rules[k] === null) continue; // not added
    const n = Number(req.body.rules[k]);
    if (!Number.isInteger(n) || n < 1 || n > 1000) fail(400, `${TALENT_RULES[k]}: 1부터 1000 사이의 정수를 적어 주세요.`);
    rules[k] = n;
  }
  const fee = Number(req.body.fee ?? 0);
  if (!Number.isInteger(fee) || fee < 0 || fee > 100) fail(400, '수수료는 0부터 100 사이의 정수(%)로 적어 주세요.');
  const b = req.body.qr || {};
  for (const [k, max, label] of [['before', 1440, '몇 분 전부터'], ['after', 1440, '몇 분 후까지'], ['late', 1000, '늦게 찍으면 지급']]) {
    const v = b[k];
    if (v === undefined || v === null || v === '') continue;
    if (!Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > max) fail(400, `QR 출석 ${label}: 0부터 ${max} 사이의 정수를 적어 주세요.`);
  }
  const talent = JSON.stringify({ name, rules, transfer: req.body.transfer !== false, fee, qr: qrOf(b) });
  await q.run('UPDATE communities SET talent = ? WHERE id = ?', talent, req.c.id);
  res.json(talentOf({ talent }));
});

/** Gives (or, with a minus amount, takes) points to the chosen people. */
talentRouter.post('/talent/grant', requireAdmin, async (req, res) => {
  const amount = amountOf(req.body.amount);
  const ids = [...new Set((Array.isArray(req.body.user_ids) ? req.body.user_ids : []).map(Number))].slice(0, 1000);
  if (!ids.length) fail(400, '받을 사람을 골라 주세요.');
  const known = new Set((await q.all('SELECT user_id FROM memberships WHERE community_id = ?', req.c.id)).map((r) => r.user_id));
  const memo = str(req.body.memo, 60);
  const at = localStamp();
  let n = 0;
  await tx(async () => {
    for (const id of ids) {
      if (!known.has(id)) continue;
      await q.run(
        "INSERT INTO talent_tx (community_id, user_id, amount, kind, other_user_id, memo, created_at) VALUES (?, ?, ?, 'grant', ?, ?, ?)",
        req.c.id,
        id,
        amount,
        req.user.id,
        memo,
        at,
      );
      n++;
    }
  });
  res.json({ count: n });
});
