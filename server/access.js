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
    ? (await q
        .all('SELECT id FROM cells WHERE community_id = ? AND leader_member_id = ? AND archived = 0', cid, myMember.id))
        .map((r) => r.id)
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
