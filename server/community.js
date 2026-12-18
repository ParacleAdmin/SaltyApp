import { Router } from 'express';
import { autoRoles } from './roles.js';
import { q, tx } from './db.js';
import { requireAuth } from './auth.js';
import { accessOf, attendanceScope, isPlain, MENUS, myAccess, orgTree, own, requireAdmin, requireCan, requireStaff } from './access.js';
import { importOrgUnits, orgByMember, setMemberOrg } from './org.js';
import { talentOf } from './talent.js';
import { hasCommunityStatus, notifyOperators, platformSetting } from './operator.js';
import { fail, int, josa, localStamp, randomCode, required, str } from './util.js';

const KINDS = ['교육부', '중고등부', '청년부', '장년부', '찬양팀', '기타'];

async function uniqueInviteCode() {
  for (;;) {
    const code = randomCode(6);
    if (!(await q.get('SELECT 1 FROM communities WHERE invite_code = ?', code))) return code;
  }
}

const JOIN_PICKS = ['none', 'group', 'cell'];

/**
 * What a joiner picks for this community: { pick: 'none' | 'group' | 'cell', groupLabel,
 * cellLabel, groups: [{ id, name }], cells: [{ id, name, leader_name, group_id }], units }. Only the
 * 교구 and 셀 the admin opened are listed; with nothing to pick, pick is 'none'. units are the
 * 조직도 칸 linked to a 교구 (its 총무단), offered above that 교구's 셀: [{ id, name, group_id }].
 * topUnits are the 칸 at the top of the 조직도 not tied to a 교구 (회장단), offered on their own.
 * Anyone may also ask to join as 교역자 (see joinChoice).
 */
async function joinOptions(c) {
  const groupLabel = c.group_label || null;
  let pick = JOIN_PICKS.includes(c.join_pick) ? c.join_pick : 'none';
  if (pick === 'group' && !groupLabel) pick = 'none';
  const out = { pick, groupLabel, cellLabel: c.cell_label || '셀', groups: [], cells: [], units: [], topUnits: [] };
  const pastorUnit = accessOf(c).layout.pastors;
  out.topUnits = (await orgTree(c.id)).filter((u) => u.depth === 1 && !u.group_id && u.id !== pastorUnit).map(({ id, name }) => ({ id, name }));
  if (pick === 'none') return out;
  const groups = groupLabel ? await q.all('SELECT id, name FROM cell_groups WHERE community_id = ? AND archived = 0 ORDER BY sort, id', c.id) : [];
  if (pick === 'group') {
    out.groups = groups;
    // A 관리자 셀 tied to no 교구 (회장단) is offered next to the 교구 even then.
    out.cells = await q.all(
      `SELECT c.id, c.name, c.group_id, c.dual, NULL AS leader_name FROM cells c
       WHERE c.community_id = ? AND c.archived = 0 AND c.join_open = 1 AND c.dual = 1 AND c.group_id IS NULL ORDER BY c.sort, c.id`,
      c.id,
    );
  } else {
    const cells = await q.all(
      `SELECT c.id, c.name, c.group_id, c.dual, l.name AS leader_name
       FROM cells c LEFT JOIN members l ON l.id = c.leader_member_id
       WHERE c.community_id = ? AND c.archived = 0 AND c.join_open = 1 ORDER BY c.sort, c.id`,
      c.id,
    );
    const known = new Set(groups.map((g) => g.id));
    out.cells = cells.map((x) => ({ ...x, group_id: groupLabel && known.has(x.group_id) ? x.group_id : null }));
    if (groupLabel)
      out.units = (await q.all('SELECT id, name, group_id FROM org_units WHERE community_id = ? AND group_id IS NOT NULL ORDER BY sort, id', c.id)).filter(
        (u) => known.has(u.group_id),
      );
    out.groups = groups.filter((g) => out.cells.some((x) => x.group_id === g.id) || out.units.some((u) => u.group_id === g.id));
  }
  if (!out.groups.length && !out.cells.length) out.pick = 'none';
  return out;
}

/**
 * The 교구/셀 a joiner chose, checked against joinOptions → { groupId, cellId, unitId, pastor }
 * (nulls when none): as: 'pastor' asks to be 교역자, unit_id to join a 교구's 총무단.
 */
function joinChoice(opts, body) {
  if (body.as === 'pastor') return { groupId: null, cellId: null, unitId: null, pastor: true };
  if (body.unit_id) {
    const unit = opts.units.find((u) => u.id === Number(body.unit_id)) || opts.topUnits.find((u) => u.id === Number(body.unit_id));
    if (!unit) fail(400, '고른 곳에는 지금 참여할 수 없어요. 다시 골라 주세요.');
    return { groupId: unit.group_id ?? null, cellId: null, unitId: unit.id };
  }
  const cellId = body.cell_id ? Number(body.cell_id) : null;
  const groupId = body.group_id ? Number(body.group_id) : null;
  if (opts.pick !== 'none' && cellId) {
    const cell = opts.cells.find((x) => x.id === cellId);
    if (!cell) fail(400, `고른 ${opts.cellLabel}에는 지금 참여할 수 없어요. 다시 골라 주세요.`);
    return { groupId: cell.group_id, cellId };
  }
  if (opts.pick !== 'none' && groupId) {
    if (!opts.groups.some((g) => g.id === groupId)) fail(400, `고른 ${josa(opts.groupLabel, '을/를')} 찾을 수 없어요. 다시 골라 주세요.`);
    return { groupId, cellId: null };
  }
  return { groupId: null, cellId: null };
}

const digits = (s) => String(s || '').replace(/\D/g, '');

function normBirthday(v) {
  const s = str(v, 20);
  if (!s) return null;
  let m = /^(\d{4})[-./ ]?(\d{1,2})[-./ ]?(\d{1,2})\.?$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[-./ ](\d{1,2})\.?$/.exec(s);
  if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}
/** The roster's 생일 unless it lacks the year and the file has the same day with one. */
function fullBirthday(cur, file) {
  if (!cur) return file;
  return cur.length === 5 && file?.length === 10 && file.slice(5) === cur ? file : cur;
}
function normGender(v) {
  const s = String(v || '')
    .trim()
    .toUpperCase();
  if (['남', '남자', 'M', 'MALE', '男'].includes(s)) return '남';
  if (['여', '여자', 'F', 'FEMALE', '女'].includes(s)) return '여';
  return null;
}

export const publicCommunityRouter = Router();

/* ---------- create / join ---------- */

/** Is signing up a new community open, and does it wait for the operator's approval? (Shown before the form.) */
publicCommunityRouter.get('/signup-status', async (_req, res) => {
  res.json({ open: (await platformSetting('signup_open')) === '1', approval: (await platformSetting('signup_approval')) === '1' });
});

publicCommunityRouter.post('/communities', requireAuth, async (req, res) => {
  if (!req.user.operator && (await platformSetting('signup_open')) !== '1') fail(403, '지금은 새 공동체를 받고 있지 않아요. 나중에 다시 시도해 주세요.');
  const pending = !req.user.operator && (await platformSetting('signup_approval')) === '1' && (await hasCommunityStatus());
  const name = required(req.body.name, '공동체 이름', 40);
  const church = str(req.body.church_name, 60);
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : '기타';
  const cellLabel = str(req.body.cell_label, 12) || (['교육부', '중고등부'].includes(kind) ? '반' : '셀');
  const myPosition = str(req.body.position, 20) || '교역자';
  const id = await tx(async () => {
    const { id: cid } = await q.run(
      `INSERT INTO communities (name, church_name, kind, cell_label, invite_code, created_by${pending ? ', status' : ''}) VALUES (?, ?, ?, ?, ?, ?${pending ? ", 'pending'" : ''})`,
      name,
      church,
      kind,
      cellLabel,
      await uniqueInviteCode(),
      req.user.id,
    );
    const { id: mid } = await q.run(
      'INSERT INTO members (community_id, name, phone, birthday, gender, position, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      cid,
      req.user.name,
      req.user.phone,
      req.user.birthday,
      req.user.gender,
      myPosition,
      req.user.id,
    );
    await q.run("INSERT INTO memberships (community_id, user_id, role, member_id) VALUES (?, ?, 'admin', ?)", cid, req.user.id, mid);
    return cid;
  });
  if (pending) await notifyOperators(`[SaltyApp] 새 공동체 승인 요청 · ${name}`, `${name}${church ? ` (${church})` : ''}\n만든 사람: ${req.user.name} (${req.user.email})\n\n운영자 현황에서 승인해 주세요.`);
  res.status(201).json(await q.get('SELECT * FROM communities WHERE id = ?', id));
});

publicCommunityRouter.get('/invite/:code', async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE invite_code = ?', String(req.params.code).toUpperCase());
  if (!row) fail(404, '초대 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.');
  const c = { id: row.id, name: row.name, church_name: row.church_name, kind: row.kind };
  const memberCount = (await q.get('SELECT COUNT(*) n FROM memberships WHERE community_id = ?', c.id)).n;
  const joined = req.user ? !!(await q.get('SELECT 1 FROM memberships WHERE community_id = ? AND user_id = ?', c.id, req.user.id)) : false;
  // The 교구/셀 list (with leaders' names) only for signed-in people about to join.
  const join = req.user && !joined ? await joinOptions(row) : null;
  res.json({ community: c, memberCount, joined, join });
});

publicCommunityRouter.post('/invite/:code/join', requireAuth, async (req, res) => {
  const c = await q.get('SELECT * FROM communities WHERE invite_code = ?', String(req.params.code).toUpperCase());
  if (!c) fail(404, '초대 코드를 찾을 수 없어요.');
  if (c.status === 'pending') fail(403, '아직 운영자의 승인을 기다리는 공동체예요. 승인된 뒤에 다시 시도해 주세요.');
  if (await q.get('SELECT 1 FROM memberships WHERE community_id = ? AND user_id = ?', c.id, req.user.id)) return res.json({ community: c, already: true });
  const choice = joinChoice(await joinOptions(c), req.body || {});
  let pending = false;
  await tx(async () => {
    // Link to an existing roster entry when it is clearly the same person.
    const candidates = await q.all('SELECT * FROM members WHERE community_id = ? AND user_id IS NULL AND archived = 0 AND name = ?', c.id, req.user.name);
    const myPhone = digits(req.user.phone);
    let member =
      (myPhone && candidates.find((m) => digits(m.phone) === myPhone)) ||
      (candidates.length === 1 && (!candidates[0].phone || !myPhone) ? candidates[0] : null);
    let memberId;
    if (member) {
      memberId = member.id;
      await q.run(
        'UPDATE members SET user_id = ?, phone = COALESCE(phone, ?), birthday = COALESCE(birthday, ?), gender = COALESCE(gender, ?) WHERE id = ?',
        req.user.id,
        req.user.phone,
        req.user.birthday,
        req.user.gender,
        memberId,
      );
    } else {
      memberId = (
        await q.run(
          'INSERT INTO members (community_id, name, phone, birthday, gender, user_id) VALUES (?, ?, ?, ?, ?, ?)',
          c.id,
          req.user.name,
          req.user.phone,
          req.user.birthday,
          req.user.gender,
          req.user.id,
        )
      ).id;
    }
    await q.run("INSERT INTO memberships (community_id, user_id, role, member_id) VALUES (?, ?, 'member', ?)", c.id, req.user.id, memberId);
    // 교역자 waits for an admin; the chosen 셀 or 총무단 for a leader or admin; a roster entry that
    // already has a 셀 keeps it. Until approved, a 교역자 or 총무단 request looks to the joiner like
    // 그냥 참여하기 (pending stays false, and the community shows no request).
    if (choice.pastor) {
      await q.run('UPDATE members SET req_pastor = 1, requested_at = ? WHERE id = ?', localStamp(), memberId);
    } else if ((choice.groupId || choice.cellId || choice.unitId) && !member?.cell_id) {
      await q.run(
        'UPDATE members SET req_group_id = ?, req_cell_id = ?, req_unit_id = ?, requested_at = ? WHERE id = ?',
        choice.groupId,
        choice.cellId,
        choice.unitId || null,
        localStamp(),
        memberId,
      );
      pending = !choice.unitId;
    }
  });
  res.status(201).json({ community: c, already: false, pending });
});

/* ---------- community scoped ---------- */

export const communityRouter = Router({ mergeParams: true });
// requireAuth + loadCommunity are applied in index.js before this router.

communityRouter.get('/', async (req, res) => {
  const counts = await q.get(
    `SELECT
       (SELECT COUNT(*) FROM members WHERE community_id = ? AND archived = 0) AS members,
       (SELECT COUNT(*) FROM cells WHERE community_id = ? AND archived = 0) AS cells,
       (SELECT COUNT(*) FROM memberships WHERE community_id = ?) AS users,
       (SELECT COUNT(*) FROM reports WHERE community_id = ? AND status = 'new') AS reports,
       (SELECT COUNT(*) FROM prayers WHERE community_id = ? AND approved = 0) AS prayers_pending`,
    req.c.id,
    req.c.id,
    req.c.id,
    req.c.id,
    req.c.id,
  );
  if (!req.isAdmin) delete counts.reports; // 문제 알림 are for admins
  if (!req.isAdmin && !req.isPastor) delete counts.prayers_pending; // 기도제목 승인 for 관리자·교역자
  const c = { ...req.c, talent: talentOf(req.c), positions: positionsOf(req.c), auto_roles: autoRoles(req.c), tags: namesOf(req.c, 'tags') };
  // The 조직도 칸 in tree order: units (names) for 소속, org_units for pickers.
  c.org_units = (await orgTree(req.c.id)).map(({ id, name, depth, group_id }) => ({ id, name, depth, group_id: group_id ?? null }));
  c.units = c.org_units.map((u) => u.name);
  if (req.isAdmin) c.access = accessOf(req.c);
  else delete c.access;
  // The 교구/셀 I asked for when joining, until a leader or admin approves it. A 교역자 or 총무단
  // request is not shown: until approved it looks like 그냥 참여하기.
  const m = req.myMember;
  const request =
    m && !m.req_pastor && !m.req_unit_id && (m.req_group_id || m.req_cell_id)
      ? await q.get(
          `SELECT g.name AS group_name, c.name AS cell_name, l.name AS leader_name
           FROM members m LEFT JOIN cell_groups g ON g.id = m.req_group_id
           LEFT JOIN cells c ON c.id = m.req_cell_id LEFT JOIN members l ON l.id = c.leader_member_id
           WHERE m.id = ?`,
          m.id,
        )
      : null;
  // 준회원: joined without a 셀, 교구, 조직도 칸 or 사역팀 and leads nothing. Home shows them a waiting page only.
  const plain = await isPlain(req);
  // The invite code goes to the 관리자 and to everyone placed in the community; 그냥 참여하기 people don't get it.
  if (!req.isAdmin && plain) delete c.invite_code;
  res.json({
    community: c,
    me: {
      plain,
      role: req.mem.role,
      isAdmin: req.isAdmin,
      realAdmin: req.realAdmin,
      viewAs: req.viewAs || null,
      isPastor: req.isPastor,
      isLeader: req.isLeader,
      member: req.myMember,
      cellId: req.myCellId,
      leaderCellIds: req.leaderCellIds,
      request,
      can: await myAccess(req),
    },
    counts,
  });
});

communityRouter.patch('/', requireAdmin, async (req, res) => {
  const name = required(req.body.name, '공동체 이름', 40);
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : req.c.kind;
  // group_label: '' or null turns the 교구 level off.
  const groupLabel = req.body.group_label !== undefined ? str(req.body.group_label, 12) || null : req.c.group_label;
  let joinPick = JOIN_PICKS.includes(req.body.join_pick) ? req.body.join_pick : req.c.join_pick;
  if (joinPick === 'group' && !groupLabel) joinPick = 'none';
  // 설교 영상 채널 (the YouTube page of the 라이브): only an http(s) address, '' clears it; left alone when not sent.
  let sermonChannel = req.c.sermon_channel ?? null;
  if (req.body.sermon_channel !== undefined) {
    sermonChannel = str(req.body.sermon_channel, 300) || null;
    if (sermonChannel && !/^https?:[/][/][^\s]+$/i.test(sermonChannel)) fail(400, '채널 주소는 https://로 시작하는 주소로 적어 주세요.');
  }
  await q.run(
    'UPDATE communities SET name = ?, church_name = ?, kind = ?, cell_label = ?, group_label = ?, join_pick = ?, sermon_channel = ? WHERE id = ?',
    name,
    str(req.body.church_name, 60),
    kind,
    str(req.body.cell_label, 12) || req.c.cell_label,
    groupLabel,
    joinPick,
    sermonChannel,
    req.c.id,
  );
  res.json(await q.get('SELECT * FROM communities WHERE id = ?', req.c.id));
});

/* ---------- 역할: the roles members get on 명부 (교역자, 교사 …) ---------- */

const DEFAULT_POSITIONS = ['교역자', '교사', '임원', '리더', '청년', '학생', '어린이', '새가족'];

/** The community's 역할 list. */
function positionsOf(c) {
  try {
    const list = JSON.parse(c.positions || 'null');
    if (Array.isArray(list)) return list;
  } catch {
    // a broken value falls back to the default list
  }
  return [...DEFAULT_POSITIONS];
}

/** 권한 (see accessOf): { menus: { members: { view, edit }, … } }. The 조직도 layout is kept. */
communityRouter.put('/access', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const cur = accessOf(req.c);
  const menus = {};
  for (const [menu, actions] of Object.entries(MENUS)) {
    menus[menu] = {};
    for (const action of actions) menus[menu][action] = body.menus?.[menu]?.[action];
  }
  const access = JSON.stringify(accessOf({ access: JSON.stringify({ menus, layout: cur.layout }) }));
  await q.run('UPDATE communities SET access = ? WHERE id = ?', access, req.c.id);
  res.json(JSON.parse(access));
});

/*
 * ---------- 태그 (회장, 총무, 군입대 …) ----------
 * A list of names an admin keeps in 공동체 설정 (communities.tags, a JSON array). A member can have
 * several (member_tags). (단 became the 조직도: see org.js. A 조직도 직책 also shows as a tag.)
 * (셀리더 and 팀장 are not 태그 here: the app shows them from who leads a 셀 or a 사역팀.)
 */

const NAME_LISTS = {
  tags: { column: 'tags', table: 'member_tags', label: '태그', obj: '태그를', subj: '태그가', topic: '태그는', max: 50 },
};

/** The community's 단 or 태그 list. */
function namesOf(c, kind) {
  try {
    const list = JSON.parse(c[NAME_LISTS[kind].column] || '[]');
    if (Array.isArray(list)) return list.filter((n) => typeof n === 'string');
  } catch {
    // a broken value counts as an empty list
  }
  return [];
}

async function nameList(req, kind) {
  const { table } = NAME_LISTS[kind];
  const counts = await q.all(
    `SELECT t.name, COUNT(*) AS n FROM ${table} t JOIN members m ON m.id = t.member_id
     WHERE m.community_id = ? AND m.archived = 0 GROUP BY t.name`,
    req.c.id,
  );
  const n = new Map(counts.map((r) => [r.name, r.n]));
  return namesOf(req.c, kind).map((name) => ({ name, count: n.get(name) || 0 }));
}

async function saveNames(req, kind, list) {
  const { column } = NAME_LISTS[kind];
  await q.run(`UPDATE communities SET ${column} = ? WHERE id = ?`, JSON.stringify(list), req.c.id);
  req.c[column] = JSON.stringify(list);
}

/** member id → [name, …], in the order of the community's list. */
async function namesByMember(req, kind) {
  const order = new Map(namesOf(req.c, kind).map((n, i) => [n, i]));
  const rows = await q.all(
    `SELECT t.member_id, t.name FROM ${NAME_LISTS[kind].table} t JOIN members m ON m.id = t.member_id WHERE m.community_id = ?`,
    req.c.id,
  );
  const byMember = new Map();
  for (const r of rows) {
    if (!order.has(r.name)) continue;
    if (!byMember.has(r.member_id)) byMember.set(r.member_id, []);
    byMember.get(r.member_id).push(r.name);
  }
  for (const list of byMember.values()) list.sort((a, b) => order.get(a) - order.get(b));
  return byMember;
}

/** Gives the member exactly these 단 or 태그 (names not on the list are left out). */
async function setMemberNames(req, kind, memberId, names) {
  const { table, obj, single } = NAME_LISTS[kind];
  if (!Array.isArray(names)) fail(400, `${obj} 다시 골라 주세요.`);
  const valid = new Set(namesOf(req.c, kind));
  const keep = [...new Set(names.map(String))].filter((n) => valid.has(n)).slice(0, single ? 1 : undefined);
  await tx(async () => {
    await q.run(`DELETE FROM ${table} WHERE member_id = ?`, memberId);
    for (const name of keep) await q.run(`INSERT INTO ${table} (member_id, name) VALUES (?, ?)`, memberId, name);
  });
}

for (const kind of Object.keys(NAME_LISTS)) {
  const { table, label, obj, subj, topic, max } = NAME_LISTS[kind];
  const ofCommunity = `member_id IN (SELECT id FROM members WHERE community_id = ?)`;

  communityRouter.get(`/${kind}`, async (req, res) => {
    res.json(await nameList(req, kind));
  });

  communityRouter.post(`/${kind}`, requireAdmin, async (req, res) => {
    const name = required(req.body.name, `${label} 이름`, 20);
    const list = namesOf(req.c, kind);
    if (list.includes(name)) fail(400, `같은 이름의 ${subj} 있어요.`);
    if (list.length >= max) fail(400, `${topic} ${max}개까지 만들 수 있어요.`);
    await saveNames(req, kind, [...list, name]);
    res.status(201).json(await nameList(req, kind));
  });

  /** Renames one; members who had it keep it under the new name. */
  communityRouter.patch(`/${kind}`, requireAdmin, async (req, res) => {
    const from = str(req.body.from, 20);
    const to = required(req.body.to, `${label} 이름`, 20);
    const list = namesOf(req.c, kind);
    if (!list.includes(from)) fail(404, `${obj} 찾을 수 없어요.`);
    if (to !== from && list.includes(to)) fail(400, `같은 이름의 ${subj} 있어요.`);
    await tx(async () => {
      await saveNames(
        req,
        kind,
        list.map((n) => (n === from ? to : n)),
      );
      await q.run(`UPDATE ${table} SET name = ? WHERE name = ? AND ${ofCommunity}`, to, from, req.c.id);
    });
    res.json(await nameList(req, kind));
  });

  /** Deletes one; members who had it lose it. */
  communityRouter.delete(`/${kind}/:name`, requireAdmin, async (req, res) => {
    const name = req.params.name;
    const list = namesOf(req.c, kind);
    if (!list.includes(name)) fail(404, `${obj} 찾을 수 없어요.`);
    await tx(async () => {
      await saveNames(
        req,
        kind,
        list.filter((n) => n !== name),
      );
      await q.run(`DELETE FROM ${table} WHERE name = ? AND ${ofCommunity}`, name, req.c.id);
    });
    res.json(await nameList(req, kind));
  });
}

communityRouter.post('/invite-code', requireAdmin, async (req, res) => {
  const code = await uniqueInviteCode();
  await q.run('UPDATE communities SET invite_code = ? WHERE id = ?', code, req.c.id);
  res.json({ invite_code: code });
});

communityRouter.post('/leave', async (req, res) => {
  if (req.isAdmin) {
    const admins = (await q.get("SELECT COUNT(*) n FROM memberships WHERE community_id = ? AND role = 'admin'", req.c.id)).n;
    if (admins <= 1) fail(400, '마지막 관리자는 나갈 수 없어요. 다른 사람을 관리자로 지정해 주세요.');
  }
  await dropTeamRequests(req.myMember?.id);
  await q.run('UPDATE members SET user_id = NULL WHERE community_id = ? AND user_id = ?', req.c.id, req.user.id);
  await q.run('DELETE FROM memberships WHERE community_id = ? AND user_id = ?', req.c.id, req.user.id);
  res.json({ ok: true });
});

/* ---------- app users & roles ---------- */

/** The 명부 people whose app account has 권한 교역자. */
async function pastorMembers(cid) {
  const rows = await q.all("SELECT member_id FROM memberships WHERE community_id = ? AND role = 'pastor' AND member_id IS NOT NULL", cid);
  return new Set(rows.map((r) => r.member_id));
}

communityRouter.get('/users', requireAdmin, async (req, res) => {
  res.json(
    await q.all(
      `SELECT u.id, u.name, u.email, u.phone, ms.role, ms.member_id, ms.joined_at, m.name AS member_name
       FROM memberships ms JOIN users u ON u.id = ms.user_id
       LEFT JOIN members m ON m.id = ms.member_id
       WHERE ms.community_id = ? ORDER BY ms.role = 'admin' DESC, ms.role = 'pastor' DESC, u.name`,
      req.c.id,
    ),
  );
});

communityRouter.patch('/users/:uid', requireAdmin, async (req, res) => {
  const uid = Number(req.params.uid);
  const ms = await q.get('SELECT * FROM memberships WHERE community_id = ? AND user_id = ?', req.c.id, uid);
  if (!ms) fail(404, '구성원을 찾을 수 없어요.');
  if (req.body.role !== undefined) {
    const role = ['admin', 'pastor'].includes(req.body.role) ? req.body.role : 'member';
    if (ms.role === 'admin' && role !== 'admin') {
      const admins = (await q.get("SELECT COUNT(*) n FROM memberships WHERE community_id = ? AND role = 'admin'", req.c.id)).n;
      if (admins <= 1) fail(400, '관리자가 최소 한 명은 있어야 해요.');
    }
    await q.run('UPDATE memberships SET role = ? WHERE community_id = ? AND user_id = ?', role, req.c.id, uid);
  }
  if (req.body.member_id !== undefined) {
    const mid = req.body.member_id ? Number(req.body.member_id) : null;
    await tx(async () => {
      await q.run('UPDATE members SET user_id = NULL WHERE community_id = ? AND user_id = ?', req.c.id, uid);
      if (mid) {
        const m = await own(req, 'members', mid);
        if (m.user_id && m.user_id !== uid) fail(400, '이미 다른 계정과 연결된 명부예요.');
        await q.run('UPDATE members SET user_id = ?, name = (SELECT name FROM users WHERE id = ?) WHERE id = ?', uid, uid, mid);
      }
      await q.run('UPDATE memberships SET member_id = ? WHERE community_id = ? AND user_id = ?', mid, req.c.id, uid);
    });
  }
  res.json({ ok: true });
});

communityRouter.delete('/users/:uid', requireAdmin, async (req, res) => {
  const uid = Number(req.params.uid);
  if (uid === req.user.id) fail(400, '본인은 내보낼 수 없어요. 공동체 나가기를 이용해 주세요.');
  const ms = await q.get('SELECT member_id FROM memberships WHERE community_id = ? AND user_id = ?', req.c.id, uid);
  await dropTeamRequests(ms?.member_id);
  await q.run('UPDATE members SET user_id = NULL WHERE community_id = ? AND user_id = ?', req.c.id, uid);
  await q.run('DELETE FROM memberships WHERE community_id = ? AND user_id = ?', req.c.id, uid);
  res.json({ ok: true });
});

/* ---------- roster (members) ---------- */

/**
 * A member's 교구 is the 셀's when they have a 셀; without one it is members.group_id, so
 * someone in a 교구 but not yet in a 셀 keeps their 교구. With a 셀, group_id is kept equal to
 * the 셀's, so the 교구 stays if the 셀 is later taken away.
 */
async function memberInput(req, body) {
  let cellId = body.cell_id ? Number(body.cell_id) : null;
  const cell = cellId ? await own(req, 'cells', cellId) : null;
  const groupId = cell ? cell.group_id : body.group_id ? (await own(req, 'cell_groups', body.group_id)).id : null;
  // 겸 셀: only beside a 셀 that allows it (총무단), and not that 셀 itself.
  let alsoCellId = null;
  if (cell?.dual && body.also_cell_id && Number(body.also_cell_id) !== cell.id) {
    const also = await own(req, 'cells', body.also_cell_id);
    if (also.dual) fail(400, `함께 속한 ${req.c.cell_label || '셀'}은 일반 ${req.c.cell_label || '셀'}에서 골라 주세요.`);
    alsoCellId = also.id;
  }
  return {
    group_id: groupId,
    also_cell_id: alsoCellId,
    name: required(body.name, '이름', 40),
    phone: str(body.phone, 30),
    birthday: normBirthday(body.birthday),
    gender: normGender(body.gender),
    position: str(body.position, 20),
    cell_id: cellId,
    memo: str(body.memo, 1000),
  };
}

/** 역할 보기: the members a 관리자 can look at the app as, with the roles each has (셀장, 총무단 …). */
communityRouter.get('/view-as/members', async (req, res) => {
  if (!req.realAdmin) fail(403, '관리자만 할 수 있어요.');
  const members = await q.all(
    `SELECT m.id, m.name, m.cell_id, m.deputy_cell_id, c.name AS cell_name, c.leader_member_id,
            (SELECT role FROM memberships ms WHERE ms.member_id = m.id AND ms.community_id = m.community_id) AS role
     FROM members m LEFT JOIN cells c ON c.id = m.cell_id
     WHERE m.community_id = ? AND m.archived = 0 ORDER BY m.name`,
    req.c.id,
  );
  const units = new Map();
  for (const r of await q.all('SELECT om.member_id, u.name FROM org_members om JOIN org_units u ON u.id = om.unit_id WHERE u.community_id = ?', req.c.id)) {
    if (!units.has(r.member_id)) units.set(r.member_id, []);
    units.get(r.member_id).push(r.name);
  }
  const leads = new Map((await q.all('SELECT id, leader_member_id FROM cells WHERE community_id = ? AND archived = 0', req.c.id)).map((r) => [r.id, r.leader_member_id]));
  res.json(
    members.map((m) => ({
      id: m.id,
      name: m.name,
      cell: m.cell_name || null,
      leader: m.cell_id != null && leads.get(m.cell_id) === m.id,
      deputy: m.cell_id != null && m.deputy_cell_id === m.cell_id,
      units: units.get(m.id) || [],
      role: m.role === 'admin' || m.role === 'pastor' ? m.role : null,
    })),
  );
});

communityRouter.get('/members', async (req, res) => {
  // 명부, 구성원, 조직도 and 셀 관리 show this list; whoever may open none of them gets nothing.
  const may = await myAccess(req);
  if (!may.members.view && !may.people.view && !may.org.view && !may.cells.view) fail(403, '볼 권한이 없어요.');
  const archived = req.isAdmin && req.query.archived === '1' ? 1 : 0;
  const allRows = (
    await q.all(
      `SELECT m.*, c.name AS cell_name, c.group_id AS cell_group_id, g.name AS group_name,
              u.email AS login_email, u.login_provider
       FROM members m LEFT JOIN cells c ON c.id = m.cell_id
       LEFT JOIN cell_groups g ON g.id = CASE WHEN m.cell_id IS NULL THEN m.group_id ELSE c.group_id END
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.community_id = ? AND m.archived = ? ORDER BY m.name`,
      req.c.id,
      archived,
    )
  ).map(({ cell_group_id, ...m }) => ({ ...m, group_id: m.cell_id ? cell_group_id : m.group_id })); // the 교구: the 셀's, else their own
  const teams = await teamsByMember(req.c.id);
  const org = await orgByMember(req.c.id);
  const tags = await namesByMember(req, 'tags');
  const pastors = await pastorMembers(req.c.id);
  const pastorUnit = accessOf(req.c).layout.pastors;
  // units: the 조직도 칸 they are in (shown as 소속); org also has each 직책.
  const extra = (m) => {
    const mine = org.get(m.id) || [];
    return {
      team_ids: teams.ids.get(m.id) || [],
      team_titles: teams.titles.get(m.id) || [], // 직책 in a 사역팀: [{ team_id, title }]
      units: mine.map((x) => x.name),
      org: mine,
      tags: tags.get(m.id) || [],
      // 부셀장 of their 셀, or of the 셀 they belong to as well (deputy_cell: which one)
      deputy: m.deputy_cell_id != null && (m.deputy_cell_id === m.cell_id || m.deputy_cell_id === m.also_cell_id) ? 1 : 0,
      deputy_cell: m.deputy_cell_id != null && (m.deputy_cell_id === m.cell_id || m.deputy_cell_id === m.also_cell_id) ? m.deputy_cell_id : null,
      cell_title: m.cell_title || null, // 직책 in their 관리자 셀
      cell_sort: m.cell_sort ?? null, // their place in it
      pastor: pastors.has(m.id) ? 1 : 0, // 권한 교역자: in no 교구 or 셀
      pastor_title: pastors.has(m.id) ? mine.find((x) => x.unit_id === pastorUnit)?.title || null : null, // 직책 in the 교역자 칸 (담임목사 …)
    };
  };
  // ?mine=1 (구성원, 셀 관리): leaders and 총무단 see only the people they look after (their 칸, 셀 and 교구) and themselves.
  let rows = allRows;
  if (onlyMine(req)) {
    const sc = await attendanceScope(req);
    rows = allRows.filter((m) => m.id === req.myMember?.id || sc.sees(m) || (m.also_cell_id != null && !sc.unitOf.has(m.id) && req.leaderCellIds.includes(m.also_cell_id)));
  }
  // 메모 stays with those who may edit the 명부.
  // 로그인 방식 and its e-mail go to 관리자 and 교역자 only.
  const seeLogin = req.isAdmin || req.isPastor;
  if (may.members.full)
    return res.json(
      rows.map((m) => ({
        ...m,
        ...extra(m),
        memo: may.members.edit ? m.memo : null,
        login_email: seeLogin ? m.login_email : null,
        login_provider: seeLogin ? m.login_provider : null,
      })),
    );
  // Everyone else sees a limited directory; leaders also see contact info of their own cells.
  res.json(
    rows.map((m) => {
      const mine = (m.cell_id != null && req.leaderCellIds.includes(m.cell_id)) || (m.also_cell_id != null && req.leaderCellIds.includes(m.also_cell_id));
      return {
        id: m.id,
        name: m.name,
        position: m.position,
        cell_id: m.cell_id,
        also_cell_id: m.also_cell_id,
        cell_name: m.cell_name,
        group_id: m.group_id,
        group_name: m.group_name,
        birthday: m.birthday ? m.birthday.slice(-5) : null,
        user_id: m.user_id ? 1 : null,
        phone: mine ? m.phone : null,
        ...extra(m),
        created_at: m.created_at,
      };
    }),
  );
});

/** 사역팀 · 팀장 · 단 · 태그 sent with a member's info. */
async function setMemberLists(req, id) {
  if (req.body.team_ids !== undefined) await setMemberTeams(req.c.id, id, req.body.team_ids);
  if (req.body.leader_team_ids !== undefined) await setMemberLeads(req.c.id, id, req.body.leader_team_ids);
  if (req.body.org !== undefined) await setMemberOrg(req, id, req.body.org);
  if (req.body.tags !== undefined) await setMemberNames(req, 'tags', id, req.body.tags);
}

communityRouter.post('/members', requireCan('members', 'edit'), async (req, res) => {
  const m = await memberInput(req, req.body);
  // One transaction: a bad list leaves no half-saved member behind.
  const id = await tx(async () => {
    const { id } = await q.run(
      'INSERT INTO members (community_id, name, phone, birthday, gender, position, cell_id, group_id, also_cell_id, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      req.c.id,
      m.name,
      m.phone,
      m.birthday,
      m.gender,
      m.position,
      m.cell_id,
      m.group_id,
      m.also_cell_id,
      m.memo,
    );
    await setMemberLists(req, id);
    return id;
  });
  res.status(201).json(await q.get('SELECT * FROM members WHERE id = ?', id));
});

/**
 * The 셀 of an imported row (r.cell, and r.group: the sheet it came from), made when missing.
 * → async (row) => cell id | null, counting what it made in .created and .createdGroups.
 *
 * With the 교구 level on, the sheet is the 교구 and the 셀 is looked up inside it. Without it,
 * when sheets share a 셀 name ('1셀' in both 1교구 and 2교구), the cells of those sheets get
 * the sheet name in front ('1교구 1셀') so different cells don't merge.
 */
async function importCells(req, rows) {
  const useGroups = !!req.c.group_label;
  const sheetsOf = new Map();
  for (const r of rows) {
    const cell = str(r.cell, 30);
    if (!cell) continue;
    if (!sheetsOf.has(cell)) sheetsOf.set(cell, new Set());
    sheetsOf.get(cell).add(str(r.group, 30) || '');
  }
  // Sheets sharing a 셀 name with another sheet: all their cells get the sheet name, so the
  // names stay alike ('1교구 1셀' … '1교구 9셀', not '1교구 7셀' next to '8셀').
  const clashing = new Set(
    [...sheetsOf.values()]
      .filter((s) => s.size > 1)
      .flatMap((s) => [...s])
      .filter(Boolean),
  );
  const groups = new Map((await q.all('SELECT id, name FROM cell_groups WHERE community_id = ? AND archived = 0', req.c.id)).map((g) => [g.name, g.id]));
  const allCells = await q.all('SELECT id, name, group_id FROM cells WHERE community_id = ? AND archived = 0', req.c.id);
  const cells = new Map(allCells.map((c) => [`${useGroups ? (c.group_id ?? '') : ''}|${c.name}`, c.id]));
  const groupOfCell = new Map(allCells.map((c) => [c.id, c.group_id ?? null]));
  const nextSort = async (table) => ((await q.get(`SELECT MAX(sort) s FROM ${table} WHERE community_id = ?`, req.c.id)).s ?? 0) + 1;

  /** The row's 교구 id (made when missing), or null when the 교구 level is off or the row has none. */
  const groupOf = async (r) => {
    const sheet = str(r.group, 30);
    if (!useGroups || !sheet) return null;
    if (!groups.has(sheet)) {
      const { id } = await q.run('INSERT INTO cell_groups (community_id, name, sort) VALUES (?, ?, ?)', req.c.id, sheet, await nextSort('cell_groups'));
      groups.set(sheet, id);
      cellOf.createdGroups++;
    }
    return groups.get(sheet);
  };

  const cellOf = async (r) => {
    let name = str(r.cell, 30);
    if (!name) return null;
    const sheet = str(r.group, 30);
    let groupId = null;
    if (useGroups && sheet) {
      groupId = await groupOf(r);
    } else if (sheet && clashing.has(sheet)) {
      name = `${sheet} ${name}`.slice(0, 30);
    }
    const k = `${useGroups ? (groupId ?? '') : ''}|${name}`;
    if (!cells.has(k)) {
      const { id } = await q.run(
        'INSERT INTO cells (community_id, name, group_id, sort) VALUES (?, ?, ?, ?)',
        req.c.id,
        name,
        groupId,
        await nextSort('cells'),
      );
      cells.set(k, id);
      groupOfCell.set(id, groupId);
      cellOf.created++;
    }
    return cells.get(k);
  };
  cellOf.created = 0;
  cellOf.createdGroups = 0;
  cellOf.groupOf = groupOf;
  cellOf.groupOfCell = (id) => groupOfCell.get(id) ?? null;
  return cellOf;
}

/** A row's list of names (단, 사역팀, 태그): strings, trimmed, no repeats. */
const namesOfRow = (v, max = 20) => [...new Set((Array.isArray(v) ? v : []).map((n) => str(n, max)).filter(Boolean))];

/**
 * Adds the names the rows use that the community's 단 / 태그 list lacks. → the names added.
 */
async function addMissingNames(req, kind, rows) {
  const list = namesOf(req.c, kind);
  const added = [...new Set(rows.flatMap((r) => namesOfRow(r[kind])))].filter((n) => !list.includes(n));
  if (!added.length) return [];
  const { topic, max } = NAME_LISTS[kind];
  if (list.length + added.length > max) fail(400, `${topic} ${max}개까지 만들 수 있어요. 파일에 새로운 ${NAME_LISTS[kind].label} ${added.length}개가 있어요.`);
  await saveNames(req, kind, [...list, ...added]);
  return added;
}

/** The 사역팀 the rows use, made when missing. → { idOf: name → id, added: [name] } */
async function importTeams(req, rows) {
  const idOf = new Map((await q.all('SELECT id, name FROM teams WHERE community_id = ?', req.c.id)).map((t) => [t.name, t.id]));
  const added = [];
  let sort = (await q.get('SELECT MAX(sort) s FROM teams WHERE community_id = ?', req.c.id)).s ?? 0;
  for (const name of new Set(rows.flatMap((r) => namesOfRow(r.teams, 30)))) {
    if (idOf.has(name)) continue;
    const { id } = await q.run('INSERT INTO teams (community_id, name, sort) VALUES (?, ?, ?)', req.c.id, name, ++sort);
    idOf.set(name, id);
    added.push(name);
  }
  return { idOf, added };
}

/** Thrown inside the transaction of a preview so that nothing it did is kept. */
class Preview extends Error {
  constructor(result) {
    super('preview');
    this.result = result;
  }
}

communityRouter.post('/members/import', requireCan('members', 'edit'), async (req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!rows.length) fail(400, '가져올 명단이 없어요.');
  if (rows.length > 1000) fail(400, '한 번에 1,000명까지 가져올 수 있어요.');
  // 이름, 연락처, 생일, 성별, 셀 (in its 교구), 단, 사역팀 and 태그; 역할 is set in the app.
  // Someone already in the roster is not added again: same name and phone, or, when the row
  // or the roster has no phone, the same name. Their info is merged: the file's 셀 replaces
  // theirs, 단 · 사역팀 · 태그 are added, and 연락처 · 생일 · 성별 are only filled when empty,
  // so what the roster already has (birthdays …) stays. Two rows of one file with the same
  // name and no phone can be two people: both are added when the roster has no one of that
  // name, and both are left out (listed in `unclear`) when it has. So is a name that more
  // than one person in the roster has. preview: true reports all this and keeps nothing.
  const run = async () => {
    const key = (name, phone) => (digits(phone) ? `${name}|${digits(phone)}` : null);
    // Archived people are not matched: someone back in this year's file is added again.
    const roster = await q.all('SELECT id, name, phone, birthday, gender, cell_id, group_id FROM members WHERE community_id = ? AND archived = 0', req.c.id);
    const known = new Map(roster.map((m) => [key(m.name, m.phone), m]).filter(([k]) => k));
    const byName = new Map();
    for (const m of roster) byName.set(m.name, byName.has(m.name) ? null : m); // null: more than one
    const noPhoneRows = new Map();
    for (const r of rows) {
      const name = str(r.name, 40);
      if (name && !digits(r.phone)) noPhoneRows.set(name, (noPhoneRows.get(name) || 0) + 1);
    }
    const cellOf = await importCells(req, rows);
    const units = await importOrgUnits(
      req,
      rows.flatMap((r) => namesOfRow(r.units)),
    );
    const newUnits = units.added;
    const newTags = await addMissingNames(req, 'tags', rows);
    const teams = await importTeams(req, rows);
    const out = { created: 0, updated: 0, unchanged: 0, skipped: 0, cellsChanged: 0, birthdaysFilled: 0, noCell: 0, unclear: [] };
    const seen = new Set(); // roster people already merged from an earlier row

    const addNames = async (memberId, r) => {
      let n = 0;
      // 단(소속): the person is put in those 조직도 칸 (the 칸 they are already in stay).
      for (const name of namesOfRow(r.units))
        n += (
          await q.run(
            'INSERT INTO org_members (unit_id, member_id, sort) SELECT ?, ?, COALESCE(MAX(sort), -1) + 1 FROM org_members WHERE unit_id = ? ON CONFLICT DO NOTHING',
            units.idOf.get(name),
            memberId,
            units.idOf.get(name),
          )
        ).changes;
      for (const name of namesOfRow(r.tags))
        n += (await q.run('INSERT INTO member_tags (member_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING', memberId, name)).changes;
      for (const name of namesOfRow(r.teams, 30)) {
        n += (
          await q.run(
            `INSERT INTO member_teams (member_id, team_id, pending) VALUES (?, ?, 0)
             ON CONFLICT (member_id, team_id) DO UPDATE SET pending = 0, requested_at = NULL WHERE member_teams.pending = 1`,
            memberId,
            teams.idOf.get(name),
          )
        ).changes;
      }
      return n;
    };

    for (const r of rows) {
      const name = str(r.name, 40);
      if (!name) {
        out.skipped++;
        continue;
      }
      const phone = str(r.phone, 30);
      const k = key(name, phone);
      const cellId = await cellOf(r);
      // The 교구: the file's 셀's, else the file's 교구 column (for someone without a 셀).
      const groupId = cellId ? cellOf.groupOfCell(cellId) : await cellOf.groupOf(r);
      let m = k && known.get(k);
      if (!m && byName.has(name)) {
        const same = byName.get(name);
        if (!same || (!k && noPhoneRows.get(name) > 1)) {
          // More than one person of that name, in the roster or in the file: left for the admin.
          if (!out.unclear.includes(name)) out.unclear.push(name);
          continue;
        }
        if (!k || !digits(same.phone)) m = same; // a phone on only one side still matches by name
      }
      if (m) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        const cur = {
          phone: m.phone || null,
          birthday: m.birthday || null,
          gender: m.gender || null,
          cell_id: m.cell_id || null,
          group_id: m.group_id || null,
        };
        const fill = {
          phone: cur.phone || phone,
          // A 생일 kept without its year takes the file's full date of the same day.
          birthday: fullBirthday(cur.birthday, normBirthday(r.birthday)),
          gender: cur.gender || normGender(r.gender),
          cell_id: cellId || cur.cell_id,
          // The file's 셀 brings its 교구; without one, the file's 교구 is taken when they have no 셀 either.
          group_id: cellId || !cur.cell_id ? groupId || cur.group_id : cur.group_id,
        };
        let changed = Object.keys(fill).some((f) => fill[f] !== cur[f]);
        if (changed) {
          await q.run(
            'UPDATE members SET phone = ?, birthday = ?, gender = ?, cell_id = ?, group_id = ? WHERE id = ?',
            fill.phone,
            fill.birthday,
            fill.gender,
            fill.cell_id,
            fill.group_id,
            m.id,
          );
          if (fill.cell_id !== cur.cell_id) {
            out.cellsChanged++;
            await settleRequest(m.id);
          }
          if (fill.birthday !== cur.birthday) out.birthdaysFilled++;
        }
        if ((await addNames(m.id, r)) > 0) changed = true;
        changed ? out.updated++ : out.unchanged++;
        continue;
      }
      const { id } = await q.run(
        'INSERT INTO members (community_id, name, phone, birthday, gender, cell_id, group_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        req.c.id,
        name,
        phone,
        normBirthday(r.birthday),
        normGender(r.gender),
        cellId,
        groupId,
      );
      await addNames(id, r);
      if (k) known.set(k, { id, name, phone, cell_id: cellId });
      out.created++;
      if (!cellId) out.noCell++;
    }
    // A 셀 changed by the file: a 직책 stays only in a 관리자 셀.
    await q.run(
      'UPDATE members SET cell_title = NULL WHERE community_id = ? AND cell_title IS NOT NULL AND (cell_id IS NULL OR cell_id NOT IN (SELECT id FROM cells WHERE dual = 1))',
      req.c.id,
    );
    // A 셀 changed by the file: a 겸 셀 stays only beside a 셀 that allows it.
    await q.run(
      'UPDATE members SET also_cell_id = NULL WHERE community_id = ? AND also_cell_id IS NOT NULL AND (cell_id IS NULL OR cell_id = also_cell_id OR cell_id NOT IN (SELECT id FROM cells WHERE dual = 1))',
      req.c.id,
    );
    return { ...out, newCells: cellOf.created, newGroups: cellOf.createdGroups, newUnits, newTags, newTeams: teams.added };
  };
  if (!req.body.preview) return res.status(201).json(await tx(run));
  try {
    await tx(async () => {
      throw new Preview(await run());
    });
  } catch (e) {
    if (e instanceof Preview) return res.json(e.result);
    throw e;
  }
});

/** A 교역자's 직책 in the 교역자 칸 (made by settlePastorUnit; nothing to do while there is none). */
async function setPastorTitle(req, memberId, title) {
  const unit = accessOf(req.c).layout.pastors;
  if (!unit || !(await q.get('SELECT 1 AS x FROM org_units WHERE id = ? AND community_id = ?', unit, req.c.id))) return;
  const row = await q.get('SELECT 1 AS x FROM org_members WHERE unit_id = ? AND member_id = ?', unit, memberId);
  if (row) await q.run('UPDATE org_members SET title = ? WHERE unit_id = ? AND member_id = ?', title, unit, memberId);
  else {
    const n = await q.get('SELECT COUNT(*) AS n FROM org_members WHERE unit_id = ?', unit);
    await q.run('INSERT INTO org_members (unit_id, member_id, title, sort) VALUES (?, ?, ?, ?)', unit, memberId, title, Number(n?.n) || 0);
  }
}

communityRouter.patch('/members/:id', requireCan('members', 'edit'), async (req, res) => {
  const cur = await own(req, 'members', req.params.id);
  if (req.body.archived !== undefined && Object.keys(req.body).length === 1) {
    await q.run('UPDATE members SET archived = ? WHERE id = ?', req.body.archived ? 1 : 0, cur.id);
    return res.json(await q.get('SELECT * FROM members WHERE id = ?', cur.id));
  }
  const m = await memberInput(req, req.body);
  // 교역자 are in no 교구 or 셀 (see roles.js).
  const isPastor = (await pastorMembers(req.c.id)).has(cur.id);
  if (isPastor) {
    m.cell_id = null;
    m.group_id = null;
  }
  // Someone linked to an app account keeps the account's name: they change it themselves in 내 정보.
  if (cur.user_id) m.name = (await q.get('SELECT name FROM users WHERE id = ?', cur.user_id))?.name || cur.name;
  // One transaction: a bad list leaves the member as it was.
  await tx(async () => {
    await q.run(
      'UPDATE members SET name = ?, phone = ?, birthday = ?, gender = ?, position = ?, cell_id = ?, group_id = ?, also_cell_id = ?, memo = ? WHERE id = ?',
      m.name,
      m.phone,
      m.birthday,
      m.gender,
      m.position,
      m.cell_id,
      m.group_id,
      m.cell_id ? m.also_cell_id : null,
      m.memo,
      cur.id,
    );
    if (m.cell_id !== cur.cell_id) await q.run('UPDATE members SET cell_title = NULL WHERE id = ?', cur.id);
    if (m.cell_id) await settleRequest(cur.id);
    await setMemberLists(req, cur.id);
    // 교역자: their 직책 (담임목사, 전도사 …) in the 교역자 칸, set from the 명부 too.
    if (isPastor && req.body.pastor_title !== undefined) await setPastorTitle(req, cur.id, str(req.body.pastor_title, 20));
  });
  res.json(await q.get('SELECT * FROM members WHERE id = ?', cur.id));
});

communityRouter.delete('/members/:id', requireCan('members', 'edit'), async (req, res) => {
  const cur = await own(req, 'members', req.params.id);
  if (cur.user_id) fail(400, '앱 계정과 연결된 명부는 삭제할 수 없어요. 보관 처리해 주세요.');
  await q.run('DELETE FROM members WHERE id = ?', cur.id);
  res.json({ ok: true });
});

/* ---------- cells ---------- */

/** ?mine=1 from a leader's page: only what they look after. 관리자 and 교역자 always see everything. */
const onlyMine = (req) => req.query.mine === '1' && !req.isAdmin && !req.isPastor;

communityRouter.get('/cells', async (req, res) => {
  const archived = req.query.archived === '1' ? 1 : 0;
  const cells = (
    await q.all(
      `SELECT c.*, l.name AS leader_name, g.name AS group_name,
         (SELECT COUNT(*) FROM members m WHERE m.cell_id = c.id AND m.archived = 0) AS member_count
       FROM cells c LEFT JOIN members l ON l.id = c.leader_member_id
       LEFT JOIN cell_groups g ON g.id = c.group_id
       WHERE c.community_id = ? AND c.archived = ? ORDER BY c.sort, c.id`,
      req.c.id,
      archived,
    )
  );
  res.json(onlyMine(req) ? cells.filter((c) => req.leaderCellIds.includes(c.id)) : cells);
});

communityRouter.post('/cells', requireCan('cells', 'edit'), async (req, res) => {
  const name = required(req.body.name, '이름', 30);
  const leader = req.body.leader_member_id ? (await own(req, 'members', req.body.leader_member_id)).id : null;
  const sort = ((await q.get('SELECT MAX(sort) s FROM cells WHERE community_id = ?', req.c.id)).s ?? 0) + 1;
  const groupId = req.body.group_id ? (await own(req, 'cell_groups', req.body.group_id)).id : null;
  const { id } = await q.run(
    'INSERT INTO cells (community_id, name, leader_member_id, group_id, join_open, dual, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req.c.id,
    name,
    leader,
    groupId,
    req.body.join_open === false ? 0 : 1,
    req.body.dual ? 1 : 0,
    sort,
  );
  res.status(201).json(await q.get('SELECT * FROM cells WHERE id = ?', id));
});

communityRouter.patch('/cells/:id', requireCan('cells', 'edit'), async (req, res) => {
  const cell = await own(req, 'cells', req.params.id);
  const name = req.body.name !== undefined ? required(req.body.name, '이름', 30) : cell.name;
  const leader =
    req.body.leader_member_id !== undefined
      ? req.body.leader_member_id
        ? (await own(req, 'members', req.body.leader_member_id)).id
        : null
      : cell.leader_member_id;
  const archived = req.body.archived !== undefined ? (req.body.archived ? 1 : 0) : cell.archived;
  const sort = req.body.sort !== undefined ? (int(req.body.sort) ?? cell.sort) : cell.sort;
  const groupId = req.body.group_id !== undefined ? (req.body.group_id ? (await own(req, 'cell_groups', req.body.group_id)).id : null) : cell.group_id;
  const joinOpen = req.body.join_open !== undefined ? (req.body.join_open ? 1 : 0) : cell.join_open;
  const dual = req.body.dual !== undefined ? (req.body.dual ? 1 : 0) : cell.dual;
  // 겸 셀 turned off: its people let their 겸 셀 go; turned on: nobody may keep it as a 겸 셀.
  if (cell.dual && !dual) await q.run('UPDATE members SET also_cell_id = NULL, cell_title = NULL WHERE cell_id = ?', cell.id);
  if (!cell.dual && dual) await q.run('UPDATE members SET also_cell_id = NULL WHERE also_cell_id = ?', cell.id);
  await q.run(
    'UPDATE cells SET name = ?, leader_member_id = ?, group_id = ?, join_open = ?, dual = ?, archived = ?, sort = ? WHERE id = ?',
    name,
    leader,
    groupId,
    joinOpen,
    dual,
    archived,
    sort,
    cell.id,
  );
  res.json(await q.get('SELECT * FROM cells WHERE id = ?', cell.id));
});

communityRouter.put('/cells/:id/members', requireCan('cells', 'edit'), async (req, res) => {
  const cell = await own(req, 'cells', req.params.id);
  const ids = (Array.isArray(req.body.member_ids) ? req.body.member_ids : []).map(Number);
  // deputy_ids: the 부셀장, from among member_ids (left as they were when not sent).
  // 부셀장 come from its 셀원, or from those of a 관리자 셀 who belong to it as well.
  const alsoIds = (await q.all('SELECT id FROM members WHERE also_cell_id = ? AND community_id = ?', cell.id, req.c.id)).map((r) => r.id);
  const deputies = Array.isArray(req.body.deputy_ids)
    ? new Set(req.body.deputy_ids.map(Number).filter((id) => ids.includes(id) || alsoIds.includes(id)))
    : null;
  // 관리자 셀: { member id: 직책 } (left as they were when not sent); other 셀 have none.
  const titles = req.body.titles && typeof req.body.titles === 'object' && !Array.isArray(req.body.titles) ? req.body.titles : null;
  // 관리자 셀: the order its people show in (member ids), when sent.
  const order = Array.isArray(req.body.order) ? req.body.order.map(Number).filter((id) => ids.includes(id)) : null;
  await tx(async () => {
    await q.run('UPDATE members SET cell_id = NULL WHERE cell_id = ?', cell.id);
    if (deputies) {
      await q.run('UPDATE members SET deputy_cell_id = NULL WHERE deputy_cell_id = ?', cell.id);
      for (const id of deputies) await q.run('UPDATE members SET deputy_cell_id = ? WHERE id = ? AND community_id = ?', cell.id, id, req.c.id);
    }
    for (const id of ids) {
      await q.run(
        'UPDATE members SET cell_id = ?, group_id = ?, req_group_id = NULL, req_cell_id = NULL, req_unit_id = NULL, requested_at = NULL WHERE id = ? AND community_id = ?',
        cell.id,
        cell.group_id,
        id,
        req.c.id,
      );
    }
    if (!cell.dual) await q.run('UPDATE members SET cell_title = NULL WHERE cell_id = ?', cell.id);
    else if (titles) for (const id of ids) await q.run('UPDATE members SET cell_title = ? WHERE id = ? AND cell_id = ?', str(titles[id], 20), id, cell.id);
    if (cell.dual && order) for (const [i, id] of order.entries()) await q.run('UPDATE members SET cell_sort = ? WHERE id = ? AND cell_id = ?', i, id, cell.id);
    await q.run('UPDATE members SET cell_title = NULL WHERE cell_id IS NULL AND community_id = ?', req.c.id);
    // 겸 셀: only in a 셀 that allows it, and never the 셀 itself.
    await q.run(
      cell.dual ? 'UPDATE members SET also_cell_id = NULL WHERE cell_id = ? AND also_cell_id = cell_id' : 'UPDATE members SET also_cell_id = NULL WHERE cell_id = ?',
      cell.id,
    );
    await q.run('UPDATE members SET also_cell_id = NULL WHERE cell_id IS NULL AND community_id = ?', req.c.id);
  });
  res.json({ ok: true });
});

communityRouter.delete('/cells/:id', requireCan('cells', 'edit'), async (req, res) => {
  const cell = await own(req, 'cells', req.params.id);
  await q.run('UPDATE members SET also_cell_id = NULL WHERE also_cell_id = ?', cell.id);
  await q.run('DELETE FROM cells WHERE id = ?', cell.id);
  res.json({ ok: true });
});

/* ---------- 교구 (the optional level above cells) ---------- */

communityRouter.get('/groups', async (req, res) => {
  const archived = req.query.archived === '1' ? 1 : 0;
  const groups = (
    await q.all(
      `SELECT g.*, (SELECT COUNT(*) FROM cells c WHERE c.group_id = g.id AND c.archived = 0) AS cell_count
       FROM cell_groups g WHERE g.community_id = ? AND g.archived = ? ORDER BY g.sort, g.id`,
      req.c.id,
      archived,
    )
  );
  if (!onlyMine(req)) return res.json(groups);
  // Only the 교구 their 셀 are in.
  const rows = await q.all('SELECT group_id FROM cells WHERE community_id = ? AND archived = 0 AND id IN (' + (req.leaderCellIds.map(Number).join(',') || 'NULL') + ')', req.c.id);
  const ids = new Set(rows.map((r) => r.group_id));
  res.json(groups.filter((g) => ids.has(g.id)));
});

communityRouter.post('/groups', requireCan('cells', 'edit'), async (req, res) => {
  const name = required(req.body.name, '이름', 30);
  const sort = ((await q.get('SELECT MAX(sort) s FROM cell_groups WHERE community_id = ?', req.c.id)).s ?? 0) + 1;
  const { id } = await q.run('INSERT INTO cell_groups (community_id, name, sort) VALUES (?, ?, ?)', req.c.id, name, sort);
  res.status(201).json(await q.get('SELECT * FROM cell_groups WHERE id = ?', id));
});

communityRouter.patch('/groups/:id', requireCan('cells', 'edit'), async (req, res) => {
  const g = await own(req, 'cell_groups', req.params.id);
  const name = req.body.name !== undefined ? required(req.body.name, '이름', 30) : g.name;
  const archived = req.body.archived !== undefined ? (req.body.archived ? 1 : 0) : g.archived;
  const sort = req.body.sort !== undefined ? (int(req.body.sort) ?? g.sort) : g.sort;
  await q.run('UPDATE cell_groups SET name = ?, archived = ?, sort = ? WHERE id = ?', name, archived, sort, g.id);
  res.json(await q.get('SELECT * FROM cell_groups WHERE id = ?', g.id));
});

communityRouter.delete('/groups/:id', requireCan('cells', 'edit'), async (req, res) => {
  const g = await own(req, 'cell_groups', req.params.id);
  await q.run('DELETE FROM cell_groups WHERE id = ?', g.id);
  res.json({ ok: true });
});

/**
 * The people in a 교구 without a 셀 are exactly these. Someone picked from a 셀 leaves it and
 * joins the 교구 directly; someone left out is no longer in the 교구.
 */
communityRouter.put('/groups/:id/members', requireCan('cells', 'edit'), async (req, res) => {
  const g = await own(req, 'cell_groups', req.params.id);
  const ids = (Array.isArray(req.body.member_ids) ? req.body.member_ids : []).map(Number);
  await tx(async () => {
    await q.run('UPDATE members SET group_id = NULL WHERE community_id = ? AND group_id = ? AND cell_id IS NULL', req.c.id, g.id);
    for (const id of ids) {
      await q.run(
        'UPDATE members SET cell_id = NULL, group_id = ?, req_group_id = NULL, req_cell_id = NULL, req_unit_id = NULL, requested_at = NULL WHERE id = ? AND community_id = ?',
        g.id,
        id,
        req.c.id,
      );
    }
  });
  res.json({ ok: true });
});

/* ---------- 사역팀: made by admins. Admins put members in them on 명부; a member asks to join in
   내 정보 and the team's 팀장 (or an admin) approves. ---------- */

/** Someone who leaves the community (or is removed) no longer waits for a 팀장's answer. */
async function dropTeamRequests(memberId) {
  if (memberId) await q.run('DELETE FROM member_teams WHERE member_id = ? AND pending = 1', memberId);
}

/**
 * The teams each member is in (approved), in team order: ids, member id → [team id, …], and
 * titles, member id → [{ team_id, title }] for those with a 직책 in the team.
 */
async function teamsByMember(communityId) {
  const rows = await q.all(
    `SELECT mt.member_id, mt.team_id, mt.title FROM member_teams mt JOIN teams t ON t.id = mt.team_id
     WHERE t.community_id = ? AND mt.pending = 0 ORDER BY t.sort, t.id`,
    communityId,
  );
  const ids = new Map();
  const titles = new Map();
  for (const r of rows) {
    if (!ids.has(r.member_id)) ids.set(r.member_id, []);
    ids.get(r.member_id).push(r.team_id);
    if (r.title) {
      if (!titles.has(r.member_id)) titles.set(r.member_id, []);
      titles.get(r.member_id).push({ team_id: r.team_id, title: r.title });
    }
  }
  return { ids, titles };
}

/** An admin puts the member in exactly these teams; their waiting requests for other teams stay. */
async function setMemberTeams(communityId, memberId, ids) {
  if (!Array.isArray(ids)) fail(400, '사역팀을 다시 골라 주세요.');
  const valid = new Set((await q.all('SELECT id FROM teams WHERE community_id = ?', communityId)).map((t) => t.id));
  const keep = [...new Set(ids.map(Number))].filter((id) => valid.has(id));
  await tx(async () => {
    const old = await q.all('SELECT team_id FROM member_teams WHERE member_id = ? AND pending = 0', memberId);
    for (const r of old) if (!keep.includes(r.team_id)) await q.run('DELETE FROM member_teams WHERE member_id = ? AND team_id = ?', memberId, r.team_id);
    for (const id of keep) {
      await q.run(
        `INSERT INTO member_teams (member_id, team_id, pending) VALUES (?, ?, 0)
         ON CONFLICT (member_id, team_id) DO UPDATE SET pending = 0, requested_at = NULL`,
        memberId,
        id,
      );
    }
    await dropLeadsOutsideTeams(communityId, memberId);
  });
}

/** A member who is no longer in a team stops being its 팀장. */
async function dropLeadsOutsideTeams(communityId, memberId) {
  await q.run(
    `UPDATE teams SET leader_member_id = NULL WHERE community_id = ? AND leader_member_id = ?
       AND id NOT IN (SELECT team_id FROM member_teams WHERE member_id = ? AND pending = 0)`,
    communityId,
    memberId,
    memberId,
  );
}

/**
 * An admin makes the member 팀장 of exactly these teams (from 구성원 정보). Only teams the member
 * is in count; another 팀장 of such a team is replaced.
 */
async function setMemberLeads(communityId, memberId, ids) {
  if (!Array.isArray(ids)) fail(400, '팀장을 맡을 사역팀을 다시 골라 주세요.');
  const inTeams = new Set((await q.all('SELECT team_id FROM member_teams WHERE member_id = ? AND pending = 0', memberId)).map((r) => r.team_id));
  const leads = [...new Set(ids.map(Number))].filter((id) => inTeams.has(id));
  await tx(async () => {
    await q.run('UPDATE teams SET leader_member_id = NULL WHERE community_id = ? AND leader_member_id = ?', communityId, memberId);
    for (const id of leads) await q.run('UPDATE teams SET leader_member_id = ? WHERE id = ? AND community_id = ?', memberId, id, communityId);
  });
}

async function teamName(req, name, exceptId = 0) {
  const n = required(name, '사역팀 이름', 30);
  if (await q.get('SELECT id FROM teams WHERE community_id = ? AND name = ? AND id <> ?', req.c.id, n, exceptId)) fail(400, '같은 이름의 사역팀이 있어요.');
  return n;
}

async function teamLeader(req, v) {
  if (v === undefined) return undefined;
  if (!v) return null;
  const m = await own(req, 'members', v);
  if (m.archived) fail(400, '보관된 구성원은 팀장이 될 수 없어요.');
  return m.id;
}

/** Whether the caller can approve requests for this team: admins, and the team's 팀장. */
const leadsTeam = (req, team) => req.isAdmin || (!!req.myMember && !req.myMember.archived && team.leader_member_id === req.myMember.id);

communityRouter.get('/teams', async (req, res) => {
  res.json(
    await q.all(
      `SELECT t.*, l.name AS leader_name,
         (SELECT COUNT(*) FROM member_teams mt JOIN members m ON m.id = mt.member_id
           WHERE mt.team_id = t.id AND mt.pending = 0 AND m.archived = 0) AS member_count
       FROM teams t LEFT JOIN members l ON l.id = t.leader_member_id
       WHERE t.community_id = ? ORDER BY t.sort, t.id`,
      req.c.id,
    ),
  );
});

communityRouter.post('/teams', requireAdmin, async (req, res) => {
  const name = await teamName(req, req.body.name);
  const leader = (await teamLeader(req, req.body.leader_member_id)) ?? null;
  const sort = ((await q.get('SELECT MAX(sort) s FROM teams WHERE community_id = ?', req.c.id)).s ?? 0) + 1;
  const { id } = await q.run('INSERT INTO teams (community_id, name, leader_member_id, sort) VALUES (?, ?, ?, ?)', req.c.id, name, leader, sort);
  if (leader) await setLeaderInTeam(leader, id);
  res.status(201).json(await q.get('SELECT * FROM teams WHERE id = ?', id));
});

communityRouter.patch('/teams/:id', requireAdmin, async (req, res) => {
  const t = await own(req, 'teams', req.params.id);
  const name = req.body.name !== undefined ? await teamName(req, req.body.name, t.id) : t.name;
  const given = await teamLeader(req, req.body.leader_member_id);
  const leader = given === undefined ? t.leader_member_id : given;
  await q.run('UPDATE teams SET name = ?, leader_member_id = ? WHERE id = ?', name, leader, t.id);
  if (leader) await setLeaderInTeam(leader, t.id);
  res.json(await q.get('SELECT * FROM teams WHERE id = ?', t.id));
});

/**
 * The people in a 사역팀: { member_ids, titles? } with titles { member id: 직책 } (the 팀장 always stays in;
 * asks to join from others are left as they are). Without titles each keeps the 직책 they had.
 */
communityRouter.put('/teams/:id/members', requireAdmin, async (req, res) => {
  const t = await own(req, 'teams', req.params.id);
  if (!Array.isArray(req.body.member_ids)) fail(400, '사람을 다시 골라 주세요.');
  const valid = new Set((await q.all('SELECT id FROM members WHERE community_id = ? AND archived = 0', req.c.id)).map((m) => m.id));
  const keep = [...new Set(req.body.member_ids.map(Number))].filter((id) => valid.has(id));
  const titles = req.body.titles && typeof req.body.titles === 'object' ? req.body.titles : null;
  await tx(async () => {
    const old = await q.all('SELECT member_id FROM member_teams WHERE team_id = ? AND pending = 0', t.id);
    for (const r of old)
      if (!keep.includes(r.member_id) && r.member_id !== t.leader_member_id)
        await q.run('DELETE FROM member_teams WHERE member_id = ? AND team_id = ?', r.member_id, t.id);
    for (const id of keep) await setLeaderInTeam(id, t.id);
    if (t.leader_member_id) await setLeaderInTeam(t.leader_member_id, t.id);
    if (titles)
      for (const id of [...keep, t.leader_member_id].filter(Boolean))
        await q.run('UPDATE member_teams SET title = ? WHERE member_id = ? AND team_id = ?', str(titles[id], 20), id, t.id);
  });
  res.json({ ok: true });
});

/** A 팀장 is always in their own team. */
async function setLeaderInTeam(memberId, teamId) {
  await q.run(
    `INSERT INTO member_teams (member_id, team_id, pending) VALUES (?, ?, 0)
     ON CONFLICT (member_id, team_id) DO UPDATE SET pending = 0, requested_at = NULL`,
    memberId,
    teamId,
  );
}

communityRouter.delete('/teams/:id', requireAdmin, async (req, res) => {
  const t = await own(req, 'teams', req.params.id);
  await q.run('DELETE FROM member_teams WHERE team_id = ?', t.id);
  await q.run('DELETE FROM teams WHERE id = ?', t.id);
  res.json({ ok: true });
});

/** The teams to pick from in 내 정보, the ones I am in, and the ones I asked to join. */
async function myTeams(req) {
  const teams = await q.all(
    `SELECT t.id, t.name, l.name AS leader_name FROM teams t LEFT JOIN members l ON l.id = t.leader_member_id
     WHERE t.community_id = ? ORDER BY t.sort, t.id`,
    req.c.id,
  );
  const rows = req.myMember ? await q.all('SELECT team_id, pending FROM member_teams WHERE member_id = ?', req.myMember.id) : [];
  return {
    teams,
    mine: rows.filter((r) => !r.pending).map((r) => r.team_id),
    pending: rows.filter((r) => r.pending).map((r) => r.team_id),
    linked: !!req.myMember,
  };
}

function needLinked(req) {
  if (!req.myMember) fail(400, '명부와 연결된 계정만 사역팀에 신청할 수 있어요. 관리자에게 문의해 주세요.');
  return req.myMember;
}

communityRouter.get('/my-teams', async (req, res) => {
  res.json(await myTeams(req));
});

/** Asks to join a team; its 팀장 or an admin approves. Admins and the 팀장 join right away. */
communityRouter.post('/my-teams/:tid', async (req, res) => {
  const me = needLinked(req);
  const t = await own(req, 'teams', req.params.tid);
  const now = leadsTeam(req, t);
  await q.run(
    `INSERT INTO member_teams (member_id, team_id, pending, requested_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (member_id, team_id) DO NOTHING`,
    me.id,
    t.id,
    now ? 0 : 1,
    now ? null : localStamp(),
  );
  res.json(await myTeams(req));
});

/** Cancels my request, or leaves the team. */
communityRouter.delete('/my-teams/:tid', async (req, res) => {
  const me = needLinked(req);
  const t = await own(req, 'teams', req.params.tid);
  await q.run('DELETE FROM member_teams WHERE member_id = ? AND team_id = ?', me.id, t.id);
  await dropLeadsOutsideTeams(req.c.id, me.id);
  res.json(await myTeams(req));
});

/** Requests waiting for me: all of them for admins, those of my teams for a 팀장. */
communityRouter.get('/team-requests', async (req, res) => {
  if (!req.isAdmin && !req.myMember) return res.json([]);
  const rows = await q.all(
    `SELECT mt.member_id, mt.team_id, mt.requested_at, m.name, t.name AS team_name, t.leader_member_id
     FROM member_teams mt JOIN teams t ON t.id = mt.team_id JOIN members m ON m.id = mt.member_id
     WHERE t.community_id = ? AND mt.pending = 1 AND m.archived = 0
     ORDER BY mt.requested_at, m.name`,
    req.c.id,
  );
  res.json(rows.filter((r) => leadsTeam(req, { leader_member_id: r.leader_member_id })));
});

async function teamRequest(req) {
  const t = await own(req, 'teams', req.params.tid);
  if (!leadsTeam(req, t)) fail(403, '이 신청은 팀장이나 관리자만 처리할 수 있어요.');
  const r = await q.get('SELECT * FROM member_teams WHERE member_id = ? AND team_id = ? AND pending = 1', Number(req.params.mid), t.id);
  if (!r) fail(404, '이미 처리된 신청이에요.');
  return r;
}

communityRouter.post('/team-requests/:tid/:mid/approve', async (req, res) => {
  const r = await teamRequest(req);
  await q.run('UPDATE member_teams SET pending = 0, requested_at = NULL WHERE member_id = ? AND team_id = ?', r.member_id, r.team_id);
  res.json({ ok: true });
});

communityRouter.post('/team-requests/:tid/:mid/reject', async (req, res) => {
  const r = await teamRequest(req);
  await q.run('DELETE FROM member_teams WHERE member_id = ? AND team_id = ?', r.member_id, r.team_id);
  res.json({ ok: true });
});

/*
 * ---------- join requests: the 교구/셀 a joiner chose, approved by its leader or an admin; a 총무단
 * by an admin or 교역자; 교역자 by an admin ----------
 */

async function settleRequest(memberId) {
  await q.run(
    'UPDATE members SET req_group_id = NULL, req_cell_id = NULL, req_unit_id = NULL, req_pastor = 0, requested_at = NULL WHERE id = ?',
    memberId,
  );
}

/** Admins handle every request; 교역자 a 총무단 or 셀; a leader only those for their own 셀. */
function canHandleRequest(req, m) {
  if (req.isAdmin) return true;
  if (m.req_pastor) return false;
  if (m.req_unit_id) return req.isPastor;
  return m.req_cell_id != null && req.leaderCellIds.includes(m.req_cell_id);
}

communityRouter.get('/join-requests', requireStaff, async (req, res) => {
  const rows = await q.all(
    `SELECT m.id, m.name, m.phone, m.birthday, m.requested_at, m.req_group_id, m.req_cell_id, m.req_unit_id, m.req_pastor,
       g.name AS group_name, c.name AS cell_name, l.name AS leader_name, u.name AS unit_name
     FROM members m LEFT JOIN cell_groups g ON g.id = m.req_group_id
     LEFT JOIN cells c ON c.id = m.req_cell_id LEFT JOIN members l ON l.id = c.leader_member_id
     LEFT JOIN org_units u ON u.id = m.req_unit_id
     WHERE m.community_id = ? AND m.archived = 0 AND (m.req_group_id IS NOT NULL OR m.req_cell_id IS NOT NULL OR m.req_unit_id IS NOT NULL OR m.req_pastor <> 0)
     ORDER BY m.requested_at, m.id`,
    req.c.id,
  );
  res.json(rows.filter((m) => canHandleRequest(req, m)));
});

async function pendingMember(req) {
  const m = await own(req, 'members', req.params.mid);
  if (!m.req_group_id && !m.req_cell_id && !m.req_unit_id && !m.req_pastor) fail(404, '이미 처리된 요청이에요.');
  if (!canHandleRequest(req, m)) fail(403, '이 요청은 관리자나 해당 리더만 처리할 수 있어요.');
  return m;
}

/** Puts the member in the 셀 they asked for (an admin may pick another, or one for a 교구-only request). */
communityRouter.post('/join-requests/:mid/approve', requireStaff, async (req, res) => {
  const m = await pendingMember(req);
  if (m.req_pastor) {
    // 교역자: the 권한 (roles.js then makes them 교역자 on the 명부, outside every 교구·셀).
    await q.run("UPDATE memberships SET role = 'pastor' WHERE community_id = ? AND member_id = ? AND role = 'member'", req.c.id, m.id);
    await settleRequest(m.id);
    return res.json({ ok: true });
  }
  if (m.req_unit_id) {
    // 총무단: into that 칸, belonging to its 교구 without a 셀.
    const unit = await own(req, 'org_units', m.req_unit_id);
    if (!(await q.get('SELECT 1 AS x FROM org_members WHERE unit_id = ? AND member_id = ?', unit.id, m.id))) {
      const next = (await q.get('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM org_members WHERE unit_id = ?', unit.id)).n;
      await q.run('INSERT INTO org_members (unit_id, member_id, sort) VALUES (?, ?, ?)', unit.id, m.id, next);
    }
    await q.run('UPDATE members SET cell_id = NULL, group_id = ? WHERE id = ?', unit.group_id ?? m.req_group_id ?? null, m.id);
    await settleRequest(m.id);
    return res.json({ ok: true });
  }
  let cellId = m.req_cell_id;
  if (req.isAdmin && req.body?.cell_id) cellId = Number(req.body.cell_id);
  if (!cellId) fail(400, `배정할 ${josa(req.c.cell_label || '셀', '을/를')} 골라 주세요.`);
  const cell = await own(req, 'cells', cellId);
  if (cell.archived) fail(400, `보관된 ${req.c.cell_label || '셀'}에는 배정할 수 없어요.`);
  await q.run(
    'UPDATE members SET cell_id = ?, group_id = ?, req_group_id = NULL, req_cell_id = NULL, requested_at = NULL WHERE id = ?',
    cell.id,
    cell.group_id,
    m.id,
  );
  res.json({ ok: true });
});

/** Turns the request down; the person stays in the community without a 셀. */
communityRouter.post('/join-requests/:mid/reject', requireStaff, async (req, res) => {
  const m = await pendingMember(req);
  await settleRequest(m.id);
  res.json({ ok: true });
});
