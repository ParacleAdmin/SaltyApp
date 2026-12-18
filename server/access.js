import { q } from './db.js';
import { fail } from './util.js';
import { makeDueServices } from './repeats.js';
import { settleRoles } from './roles.js';

/**
 * Loads the community from :cid and the caller's membership.
 * Sets req.c, req.mem, req.isAdmin, req.isPastor, req.myMember, req.myCellId, req.leaderCellIds, req.isLeader.
 * leaderCellIds are the 셀 the caller looks after (see managedCells), not only those they lead:
 * every 셀 for 교역자 (권한 'pastor').
 */
export async function loadCommunity(req, _res, next) {
  const cid = Number(req.params.cid);
  const c = await q.get('SELECT * FROM communities WHERE id = ?', cid);
  if (!c) fail(404, '공동체를 찾을 수 없어요.');
  let mem = await q.get('SELECT * FROM memberships WHERE community_id = ? AND user_id = ?', cid, req.user.id);
  if (!mem) fail(403, '이 공동체의 구성원이 아니에요.');
  let myMember = mem.member_id ? await q.get('SELECT * FROM members WHERE id = ?', mem.member_id) : null;
  // 역할 보기: a 관리자 may look at the app as another member sees it (read only). The header names that member.
  const asId = Number(req.headers?.['x-view-as']) || 0;
  if (asId && mem.role === 'admin') {
    const target = await q.get('SELECT * FROM members WHERE id = ? AND community_id = ? AND archived = 0', asId, cid);
    if (target) {
      if (req.method !== 'GET') fail(403, '역할 보기 중에는 볼 수만 있어요. 역할 보기를 끝내고 다시 해 주세요.');
      const theirs = await q.get('SELECT * FROM memberships WHERE community_id = ? AND member_id = ?', cid, target.id);
      req.viewAs = { id: target.id, name: target.name };
      mem = { ...mem, role: theirs?.role || 'member', member_id: target.id };
      myMember = target;
    }
  }
  req.realAdmin = mem.role === 'admin' || !!req.viewAs;
  req.c = c;
  req.mem = mem;
  req.isAdmin = mem.role === 'admin';
  req.isPastor = mem.role === 'pastor';
  req.myMember = myMember;
  req.myCellId = myMember?.cell_id ?? null;
  req.leaderCellIds = req.isPastor
    ? (await q.all('SELECT id FROM cells WHERE community_id = ? AND archived = 0', cid)).map((r) => r.id)
    : myMember
      ? await managedCells(c, myMember)
      : [];
  req.isLeader = req.leaderCellIds.length > 0;
  // 반복 예배: today's services appear for whoever opens the community first.
  await makeDueServices(cid);
  // 리더·청년·새가족 follow where each person stands (see roles.js).
  try {
    await settleRoles(c);
    await settlePastorUnit(c);
  } catch (err) {
    // Never in the way of opening the community.
    console.error('settleRoles', err);
  }
  next();
}

/**
 * The 셀 someone looks after: the ones they are 셀장 or 부셀장 of, and, for each 조직도 칸 they are in
 * (회장단, 총무단 …), every 셀 that hangs below that 칸. A 교구 hangs under the 칸
 * linked to it, else (with 셀 outside any 교구) under the 칸 the 교구·셀 are placed under.
 * So 회장단 over all 총무단 looks after every 셀, 1교구 총무단 after those of 1교구.
 * Someone in a 관리자 셀 (cells.dual) looks after every 셀 of its 교구, or every 셀 when it is in no 교구.
 */
async function managedCells(c, member) {
  const out = new Set();
  for (const r of await q.all('SELECT id FROM cells WHERE community_id = ? AND leader_member_id = ? AND archived = 0', c.id, member.id)) out.add(r.id);
  // 부셀장 of their 셀, or of the 셀 they belong to as well (관리자 셀 '다른 셀에도 속해요').
  if (member.deputy_cell_id != null && (member.deputy_cell_id === member.cell_id || member.deputy_cell_id === member.also_cell_id)) out.add(member.deputy_cell_id);
  const home = member.cell_id != null ? await q.get('SELECT dual, group_id FROM cells WHERE id = ? AND archived = 0', member.cell_id) : null;
  if (home?.dual) {
    const all =
      home.group_id != null
        ? await q.all('SELECT id FROM cells WHERE community_id = ? AND archived = 0 AND group_id = ?', c.id, home.group_id)
        : await q.all('SELECT id FROM cells WHERE community_id = ? AND archived = 0', c.id);
    for (const r of all) out.add(r.id);
  }
  const mine = await q.all(
    'SELECT om.unit_id FROM org_members om JOIN org_units u ON u.id = om.unit_id WHERE om.member_id = ? AND u.community_id = ?',
    member.id,
    c.id,
  );
  if (mine.length) {
    const tree = await orgTree(c.id); // parents come before their children
    const under = new Set(mine.map((r) => r.unit_id));
    for (const u of tree) if (under.has(u.parent_id)) under.add(u.id);
    const unitOfGroup = new Map(tree.filter((u) => u.group_id).map((u) => [u.group_id, u.id]));
    const home = accessOf(c).layout.cells;
    for (const cell of await q.all('SELECT id, group_id FROM cells WHERE community_id = ? AND archived = 0', c.id)) {
      const at = (cell.group_id != null && unitOfGroup.get(cell.group_id)) ?? home;
      if (at != null && under.has(at)) out.add(cell.id);
    }
  }
  return [...out];
}

/**
 * 교역자 칸: everyone with 권한 교역자 is in one 조직도 칸 (named 교역자 at first, at the top), and
 * nobody else is. It is made when the first 교역자 appears (or an existing 칸 called 교역자 is taken),
 * and made again if removed. Its name, place, order and 직책 are the admin's to set.
 */
async function settlePastorUnit(c) {
  const pastors = (
    await q.all(
      "SELECT ms.member_id FROM memberships ms JOIN members m ON m.id = ms.member_id WHERE ms.community_id = ? AND ms.role = 'pastor' AND m.archived = 0",
      c.id,
    )
  ).map((r) => r.member_id);
  const access = accessOf(c);
  let unitId = access.layout.pastors;
  if (!unitId || !(await q.get('SELECT 1 AS x FROM org_units WHERE id = ? AND community_id = ?', unitId, c.id))) {
    if (!pastors.length) return;
    const named = await q.get("SELECT id FROM org_units WHERE community_id = ? AND name = '교역자'", c.id);
    unitId = named ? named.id : (await q.run("INSERT INTO org_units (community_id, name, sort) VALUES (?, '교역자', -1)", c.id)).id;
    access.layout.pastors = unitId;
    c.access = JSON.stringify(access);
    await q.run('UPDATE communities SET access = ? WHERE id = ?', c.access, c.id);
  }
  const inUnit = (await q.all('SELECT member_id, sort FROM org_members WHERE unit_id = ?', unitId)).map((r) => r.member_id);
  const want = new Set(pastors);
  const have = new Set(inUnit);
  for (const id of inUnit) if (!want.has(id)) await q.run('DELETE FROM org_members WHERE unit_id = ? AND member_id = ?', unitId, id);
  let sort = inUnit.length;
  for (const id of pastors) if (!have.has(id)) await q.run('INSERT INTO org_members (unit_id, member_id, sort) VALUES (?, ?, ?)', unitId, id, sort++);
}

/** The communities a user belongs to, with their role, in join order. */
export async function myCommunities(userId) {
  return await q.all(
    `SELECT c.id, c.name, c.church_name, c.kind, c.cell_label, m.role
     FROM memberships m JOIN communities c ON c.id = m.community_id
     WHERE m.user_id = ? ORDER BY m.joined_at, c.id`,
    userId,
  );
}

export function requireAdmin(req, _res, next) {
  if (!req.isAdmin) fail(403, '관리자만 할 수 있어요.');
  next();
}

/** 관리자 or 교역자: e.g. 묵상 본문. */
export function requirePastor(req, _res, next) {
  if (!req.isAdmin && !req.isPastor) fail(403, '관리자나 교역자만 할 수 있어요.');
  next();
}

/**
 * 권한 follows the 조직도. Each 칸 has a 단계 by its depth (top 칸 = 1단계, their children 2단계 …);
 * someone in several stands at the highest. Below every 칸 come those who lead a 셀 or a 사역팀
 * ('leaders'). Each menu names the lowest 단계 that may see it and the one that may edit it:
 * 'admin' is admins only, 'pastor' admins and 교역자 (who otherwise count as 1단계), 'dN' down to the Nth 단계, 'leaders' down to 셀리더·팀장, 'all' (seeing
 * only) everyone. Admins can always do everything, and whoever may edit may also see.
 */
export const MENUS = {
  members: ['view', 'edit'],
  people: ['view'],
  cells: ['view', 'edit'],
  finance: ['view', 'edit'],
  org: ['view', 'edit'],
};
const DEFAULT_MENUS = {
  members: { view: 'all', edit: 'admin' },
  people: { view: 'leaders' },
  cells: { view: 'admin', edit: 'admin' },
  finance: { view: 'admin', edit: 'admin' },
  org: { view: 'leaders', edit: 'admin' },
};
const LEADERS = 1000; // the 단계 number of 셀리더·팀장: below any 칸

/** How far down a threshold reaches, as a 단계 number (Infinity: everyone, -1: admins only). */
function reachOf(v) {
  if (v === 'all') return Infinity;
  if (v === 'leaders') return LEADERS;
  const m = /^d(\d{1,2})$/.exec(v || '');
  return m ? Number(m[1]) : -1;
}

/**
 * A community's 권한, checked and filled in: { menus, layout }. layout says under which 칸 the
 * 교구·셀 and the 사역팀 hang in the 조직도 (null: at the top), and pos where the admin put each
 * 묶음 standing on its own (see orgPositions; null: laid out by itself).
 */
export function accessOf(c) {
  let raw = null;
  try {
    raw = JSON.parse(c.access || 'null');
  } catch {
    raw = null;
  }
  const menus = {};
  for (const [menu, actions] of Object.entries(MENUS)) {
    menus[menu] = {};
    for (const action of actions) {
      let v = raw?.menus?.[menu]?.[action] ?? DEFAULT_MENUS[menu][action];
      if (v === 'leader') v = 'leaders'; // the first 권한 settings
      menus[menu][action] = (v === 'all' && action === 'view') || v === 'leaders' || v === 'admin' || v === 'pastor' || /^d\d{1,2}$/.test(v) ? v : 'admin';
    }
  }
  const unitId = (v) => (Number.isInteger(v) && v > 0 ? v : null);
  return {
    menus,
    layout: {
      cells: unitId(raw?.layout?.cells),
      teams: unitId(raw?.layout?.teams),
      pastors: unitId(raw?.layout?.pastors), // the 교역자 칸 (see settlePastorUnit)
      pos: orgPositions(raw?.layout?.pos),
      admin: adminPlaces(raw?.layout?.admin),
      under: cellsUnder(raw?.layout?.under),
    },
  };
}

/**
 * Where a 관리자 셀 the admin dragged stands in the 조직도: { cell id: 칸 id under which it hangs, or 0
 * standing on its own (where pos a<cell id> says), or minus the id of the 관리자 셀 it hangs under }. One not here is drawn above the 셀 of its 교구.
 * It is only where it is drawn: what it looks after stays its 교구.
 */
function adminPlaces(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const [k, at] of Object.entries(v).slice(0, 500)) if (/^\d{1,12}$/.test(k) && Number.isInteger(at) && at > -1e12) out[k] = at;
  return Object.keys(out).length ? out : null;
}

/**
 * The 셀 drawn under a 관리자 셀 in the 조직도: { cell id: 관리자 셀 id }. Only where they are drawn:
 * the 셀 keeps its 교구 and its people.
 */
function cellsUnder(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const [k, head] of Object.entries(v).slice(0, 2000)) if (/^\d{1,12}$/.test(k) && Number.isInteger(head) && head > 0) out[k] = head;
  return Object.keys(out).length ? out : null;
}

/**
 * Where each 묶음 of the 조직도 stands: { key: { x, y } } with key u<칸 id>, cells or teams, and x, y
 * the middle of its top box's top edge in pixels. Anything else is dropped; none at all is null.
 */
export function orgPositions(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const [k, p] of Object.entries(v).slice(0, 500)) {
    if (!/^([ua]\d{1,12}|cells|teams)$/.test(k) || !p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const near = (n) => Math.max(-100000, Math.min(100000, Math.round(n)));
    out[k] = { x: near(p.x), y: near(p.y) };
  }
  return Object.keys(out).length ? out : null;
}

/** The 조직도's 칸 in tree order (parents first, siblings by sort) with their depth (top = 1). */
export async function orgTree(cid) {
  const rows = await q.all('SELECT id, parent_id, group_id, name, sort FROM org_units WHERE community_id = ? ORDER BY sort, id', cid);
  const ids = new Set(rows.map((r) => r.id));
  const kids = new Map();
  for (const r of rows) {
    const p = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(r);
  }
  const out = [];
  const walk = (p, depth) => {
    for (const r of kids.get(p) || []) {
      out.push({ ...r, parent_id: p, depth });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 1);
  return out;
}

/** Where the caller stands: their 단계 number (1 is the top), Infinity for none. */
async function myRank(req) {
  if (req._rank !== undefined) return req._rank;
  let rank = req.isPastor ? 1 : Infinity; // 교역자 stand with the top 칸
  const m = req.myMember;
  if (m) {
    const mine = new Set((await q.all('SELECT unit_id FROM org_members WHERE member_id = ?', m.id)).map((r) => r.unit_id));
    if (mine.size) for (const u of await orgTree(req.c.id)) if (mine.has(u.id)) rank = Math.min(rank, u.depth);
    if (rank > LEADERS) {
      const leadsTeam = await q.get('SELECT 1 AS x FROM teams WHERE community_id = ? AND leader_member_id = ?', req.c.id, m.id);
      if (req.isLeader || leadsTeam) rank = LEADERS;
    }
  }
  req._rank = rank;
  return rank;
}

async function reaches(req, need) {
  if (need === 'pastor') return req.isPastor; // 관리자·교역자만 (관리자 may do everything anyway)
  const reach = reachOf(need);
  if (reach === Infinity) return true;
  if (reach < 0) return false;
  return (await myRank(req)) <= reach;
}

/** Whether the caller may see ('view') or change ('edit') a menu. */
export async function can(req, menu, action) {
  if (req.isAdmin) return true;
  const { menus } = accessOf(req.c);
  if (await reaches(req, menus[menu].edit ?? 'admin')) return true;
  return action === 'view' && (await reaches(req, menus[menu].view));
}

/** Everything the caller may do, for the app to show or hide menus and buttons. */
export async function myAccess(req) {
  const out = {};
  for (const [menu, actions] of Object.entries(MENUS)) {
    out[menu] = {};
    for (const action of actions) out[menu][action] = await can(req, menu, action);
  }
  // 명부 open to everyone shows each person's full details only to those who may edit it.
  const { menus } = accessOf(req.c);
  out.members.full = menus.members.view === 'all' ? out.members.edit : out.members.view;
  return out;
}

export function requireCan(menu, action) {
  return async (req, _res, next) => {
    if (!(await can(req, menu, action))) fail(403, action === 'edit' ? '바꿀 권한이 없어요.' : '볼 권한이 없어요.');
    next();
  };
}

/**
 * 준회원 (그냥 참여하기): joined, but placed nowhere — no 셀, 교구, 조직도 칸 or 사역팀 — and leads
 * nothing. They see the waiting page of 홈 and nothing else until a 관리자 or 셀장 places them.
 */
export async function isPlain(req) {
  if (req._plain !== undefined) return req._plain;
  const m = req.myMember;
  let plain = false;
  if (req.mem.role === 'member' && !req.isLeader && m) {
    const placed =
      m.cell_id != null ||
      m.group_id != null ||
      m.deputy_cell_id != null ||
      (await q.get('SELECT 1 AS x FROM org_members WHERE member_id = ?', m.id)) ||
      (await q.get('SELECT 1 AS x FROM member_teams WHERE member_id = ? AND pending = 0', m.id)) ||
      (await q.get('SELECT 1 AS x FROM teams WHERE leader_member_id = ?', m.id));
    plain = !placed;
  }
  req._plain = plain;
  return plain;
}

/** 준회원 reach only their 홈 (the community itself), leaving it, and reporting a problem; the rest answers 403. */
export async function holdPlain(req, _res, next) {
  const open = (req.method === 'GET' && req.path === '/') || (req.method === 'POST' && (req.path === '/leave' || req.path === '/reports'));
  // A new community waits for the operator's approval: until then only its front door answers.
  if (req.c?.status === 'pending' && !req.user?.operator && !(req.method === 'GET' && req.path === '/') && !(req.method === 'POST' && req.path === '/leave'))
    fail(403, '운영자의 승인을 기다리는 공동체예요. 승인되면 바로 쓸 수 있어요.');
  if (!open && (await isPlain(req))) fail(403, '가입 승인을 기다리는 중이라 아직 볼 수 없어요. 관리자나 셀장에게 문의해 주세요.');
  next();
}

export function requireStaff(req, _res, next) {
  if (!req.isAdmin && !req.isLeader) fail(403, '관리자나 리더만 할 수 있어요.');
  next();
}

/** Returns a row of the given table that belongs to the current community, or 404s. */
export async function own(req, table, id) {
  const row = await q.get(`SELECT * FROM ${table} WHERE id = ? AND community_id = ?`, Number(id), req.c.id);
  if (!row) fail(404, '항목을 찾을 수 없어요.');
  return row;
}

/**
 * 출석 by 조직도 칸 as well as by 셀: someone in a 칸 (회장단, 총무단 …) is counted in that 칸 (the
 * first in the 조직도's order, if in several) and not in their 셀. Returns, once per request:
 * - unitOf: member id → their 칸
 * - units: the 칸 the caller may see, in the 조직도's order ([{ id, name }])
 * - myUnits: 'all' (관리자·교역자) or the Set of 칸 the caller is in and every 칸 below them
 * 교역자 are left out of 출석 altogether (with their 교역자 칸).
 * - sees(m), canCheck(m): a 칸's people are seen by those of that 칸 and the 칸 above it, but marked only by those
 *   of that very 칸 (the 칸 above only looks);
 *   everyone else as before, by their 셀 (관리자 every one, 교역자 sees every one).
 */
export async function attendanceScope(req) {
  if (req._attendanceScope) return req._attendanceScope;
  const pastorUnit = accessOf(req.c).layout.pastors;
  const tree = (await orgTree(req.c.id)).filter((u) => u.id !== pastorUnit);
  const order = new Map(tree.map((u, i) => [u.id, i]));
  const pastors = new Set(
    (await q.all("SELECT member_id FROM memberships WHERE community_id = ? AND role = 'pastor' AND member_id IS NOT NULL", req.c.id)).map((r) => r.member_id),
  );
  const unitOf = new Map();
  const rows = await q.all(
    'SELECT om.member_id, om.unit_id FROM org_members om JOIN org_units u ON u.id = om.unit_id WHERE u.community_id = ?',
    req.c.id,
  );
  for (const r of rows) {
    if (!order.has(r.unit_id)) continue;
    const had = unitOf.get(r.member_id);
    if (had == null || order.get(r.unit_id) < order.get(had)) unitOf.set(r.member_id, r.unit_id);
  }
  let myUnits = 'all'; // the 칸 whose people the caller sees: their own and every 칸 below
  let checkUnits = 'all'; // the 칸 whose people the caller may mark: only the ones they are in themselves
  if (!req.isAdmin && !req.isPastor) {
    checkUnits = new Set(req.myMember ? rows.filter((r) => r.member_id === req.myMember.id && order.has(r.unit_id)).map((r) => r.unit_id) : []);
    myUnits = new Set(checkUnits);
    for (const u of tree) if (myUnits.has(u.parent_id)) myUnits.add(u.id);
  }
  const all = myUnits === 'all';
  const inCell = (m) => m.cell_id != null && req.leaderCellIds.includes(m.cell_id);
  const scope = {
    unitOf,
    myUnits,
    checkUnits,
    units: tree.filter((u) => all || myUnits.has(u.id)).map(({ id, name }) => ({ id, name })),
    sees(m) {
      if (pastors.has(m.id)) return false;
      const u = unitOf.get(m.id);
      if (all) return true;
      return u != null ? myUnits.has(u) : inCell(m);
    },
    canCheck(m) {
      if (req.isAdmin) return true;
      const u = unitOf.get(m.id);
      if (u != null) return checkUnits === 'all' || checkUnits.has(u);
      return inCell(m);
    },
  };
  req._attendanceScope = scope;
  return scope;
}

/** Whether the caller can mark attendance for this roster member (by their 칸, else their 셀). */
export async function canCheckMember(req, member) {
  return (await attendanceScope(req)).canCheck(member);
}

export function canSeePrayer(req, p) {
  if (p.user_id === req.user.id || req.isAdmin) return true;
  // 공동체 전체 is seen by all once a 관리자 or 교역자 has approved it.
  if (p.scope === 'all') return p.approved !== 0 || req.isPastor;
  // 'cell' (older ones from 출석) is read like 'leader': only the leaders of that 셀.
  if (p.scope === 'cell' || p.scope === 'leader') return p.cell_id != null && req.leaderCellIds.includes(p.cell_id);
  return req.isPastor; // 'pastor': 교역자 (and admins)
}
