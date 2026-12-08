import { q } from './db.js';
import { fail } from './util.js';
import { makeDueServices } from './repeats.js';

/**
 * Loads the community from :cid and the caller's membership.
 * Sets req.c, req.mem, req.isAdmin, req.myMember, req.myCellId, req.leaderCellIds, req.isLeader.
 */
export async function loadCommunity(req, _res, next) {
  const cid = Number(req.params.cid);
  const c = await q.get('SELECT * FROM communities WHERE id = ?', cid);
  if (!c) fail(404, '공동체를 찾을 수 없어요.');
  const mem = await q.get('SELECT * FROM memberships WHERE community_id = ? AND user_id = ?', cid, req.user.id);
  if (!mem) fail(403, '이 공동체의 구성원이 아니에요.');
  const myMember = mem.member_id ? await q.get('SELECT * FROM members WHERE id = ?', mem.member_id) : null;
  req.c = c;
  req.mem = mem;
  req.isAdmin = mem.role === 'admin';
  req.myMember = myMember;
  req.myCellId = myMember?.cell_id ?? null;
  req.leaderCellIds = myMember
    ? (await q.all('SELECT id FROM cells WHERE community_id = ? AND leader_member_id = ? AND archived = 0', cid, myMember.id)).map((r) => r.id)
    : [];
  req.isLeader = req.leaderCellIds.length > 0;
  // 반복 예배: today's services appear for whoever opens the community first.
  await makeDueServices(cid);
  next();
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

/**
 * 권한. An admin orders 단계 (highest first), each matching people by 역할, 단 or 태그 or being a
 * 셀 리더, and gives each menu the lowest 단계 that may see it and the one that may edit it.
 * 'admin' is admins only; 'all' (seeing only) is everyone. Admins can always do everything,
 * and whoever may edit may also see.
 */
export const MENUS = {
  members: ['view', 'edit'],
  people: ['view'],
  cells: ['view', 'edit'],
  finance: ['view', 'edit'],
};
const LEVEL_KINDS = ['position', 'unit', 'tag', 'leader'];
const DEFAULT_ACCESS = {
  levels: [{ id: 'leader', kind: 'leader', name: '' }],
  menus: {
    members: { view: 'all', edit: 'admin' },
    people: { view: 'leader' },
    cells: { view: 'admin', edit: 'admin' },
    finance: { view: 'admin', edit: 'admin' },
  },
};

/** A community's 권한, checked and filled in: anything unknown falls back to the defaults. */
export function accessOf(c) {
  let raw = null;
  try {
    raw = JSON.parse(c.access || 'null');
  } catch {
    raw = null;
  }
  const levels = (Array.isArray(raw?.levels) ? raw.levels : DEFAULT_ACCESS.levels)
    .filter((l) => l && typeof l.id === 'string' && LEVEL_KINDS.includes(l.kind) && (l.kind === 'leader' || l.name))
    .map((l) => ({ id: l.id, kind: l.kind, name: l.kind === 'leader' ? '' : String(l.name) }));
  const ids = new Set(levels.map((l) => l.id));
  const menus = {};
  for (const [menu, actions] of Object.entries(MENUS)) {
    menus[menu] = {};
    for (const action of actions) {
      const v = raw?.menus?.[menu]?.[action] ?? DEFAULT_ACCESS.menus[menu][action];
      menus[menu][action] = v === 'admin' || (v === 'all' && action === 'view') || ids.has(v) ? v : 'admin';
    }
  }
  return { levels, menus };
}

/** Where the caller stands: the index of the highest 단계 they match, Infinity for none. */
async function myRank(req) {
  if (req._rank !== undefined) return req._rank;
  const { levels } = accessOf(req.c);
  const m = req.myMember;
  const namesIn = async (table) => (m ? (await q.all(`SELECT name FROM ${table} WHERE member_id = ?`, m.id)).map((r) => r.name) : []);
  const units = levels.some((l) => l.kind === 'unit') ? await namesIn('member_units') : [];
  const tags = levels.some((l) => l.kind === 'tag') ? await namesIn('member_tags') : [];
  const hit = (l) =>
    l.kind === 'leader'
      ? req.isLeader
      : l.kind === 'position'
        ? !!m && m.position === l.name
        : l.kind === 'unit'
          ? units.includes(l.name)
          : tags.includes(l.name);
  const i = levels.findIndex(hit);
  req._rank = i < 0 ? Infinity : i;
  return req._rank;
}

async function reaches(req, need, levels) {
  if (need === 'all') return true;
  if (need === 'admin') return false;
  const i = levels.findIndex((l) => l.id === need);
  return i >= 0 && (await myRank(req)) <= i;
}

/** Whether the caller may see ('view') or change ('edit') a menu. */
export async function can(req, menu, action) {
  if (req.isAdmin) return true;
  const { levels, menus } = accessOf(req.c);
  if (await reaches(req, menus[menu].edit ?? 'admin', levels)) return true;
  return action === 'view' && (await reaches(req, menus[menu].view, levels));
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

/** Whether the caller can mark attendance for this roster member. */
export function canCheckMember(req, member) {
  return req.isAdmin || (member.cell_id != null && req.leaderCellIds.includes(member.cell_id));
}

export function canSeePrayer(req, p) {
  if (p.user_id === req.user.id || req.isAdmin) return true;
  if (p.scope === 'all') return true;
  if (p.scope === 'cell') return p.cell_id != null && (p.cell_id === req.myCellId || req.leaderCellIds.includes(p.cell_id));
  if (p.scope === 'leader') return p.cell_id != null && req.leaderCellIds.includes(p.cell_id);
  return false; // 'pastor': admins only
}
