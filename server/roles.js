/**
 * 역할 by itself: in a community whose 역할 list has 리더, 청년 and 새가족, those three are not
 * picked by hand but follow where someone stands. Anyone with a 직책 (셀장, 부셀장, 팀장, or a 직책
 * in a 사역팀 or a 조직도 칸) is 리더; anyone in a 교구, 셀, 사역팀 or 칸 is 청년; anyone in none
 * of these is 새가족. Any other 역할 (교사 …) is picked by hand and kept.
 *
 * 교역자 follows the 권한: whoever has 권한 교역자 is 교역자 on the 명부, and nobody else turns
 * into one. Someone no longer 교역자 by 권한 loses it, except 관리자 (the one who made the
 * community may have picked it for themself).
 *
 * 교역자 stand above the 교구 and 셀, like 관리자: they are in none of them and lead none.
 */
import { q } from './db.js';

export const AUTO_ROLES = ['리더', '청년', '새가족'];
export const PASTOR_ROLE = '교역자';

/** Whether the community's own 역할 list has all three. */
export function autoRoles(c) {
  try {
    const list = JSON.parse(c.positions || 'null');
    return Array.isArray(list) && AUTO_ROLES.every((r) => list.includes(r));
  } catch {
    return false;
  }
}

const TITLED = `(EXISTS (SELECT 1 FROM cells x WHERE x.leader_member_id = members.id AND x.archived = 0)
  OR members.deputy_cell_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM cells x WHERE x.id = members.cell_id AND x.dual = 1 AND x.archived = 0)
  OR EXISTS (SELECT 1 FROM teams x WHERE x.leader_member_id = members.id)
  OR EXISTS (SELECT 1 FROM member_teams x WHERE x.member_id = members.id AND x.pending = 0 AND COALESCE(x.title, '') <> '')
  OR EXISTS (SELECT 1 FROM org_members x WHERE x.member_id = members.id AND COALESCE(x.title, '') <> ''))`;
const PLACED = `(members.cell_id IS NOT NULL OR members.group_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM member_teams x WHERE x.member_id = members.id AND x.pending = 0)
  OR EXISTS (SELECT 1 FROM org_members x WHERE x.member_id = members.id))`;
const ROLE = `(CASE WHEN ${TITLED} THEN '리더' WHEN ${PLACED} THEN '청년' ELSE '새가족' END)`;

/** Brings everyone's 역할 up to date; only those whose 역할 changes are written. */
export async function settleRoles(c) {
  const linked = (role) => `SELECT member_id FROM memberships WHERE community_id = ? AND role = '${role}' AND member_id IS NOT NULL`;
  await q.run(
    `UPDATE members SET position = ? WHERE community_id = ? AND id IN (${linked('pastor')}) AND COALESCE(position, '') <> ?`,
    PASTOR_ROLE,
    c.id,
    c.id,
    PASTOR_ROLE,
  );
  await q.run(
    `UPDATE members SET position = NULL WHERE community_id = ? AND position = ?
       AND id NOT IN (${linked('pastor')}) AND id NOT IN (${linked('admin')})`,
    c.id,
    PASTOR_ROLE,
    c.id,
    c.id,
  );
  await q.run(
    `UPDATE members SET cell_id = NULL, group_id = NULL, deputy_cell_id = NULL, req_cell_id = NULL, req_group_id = NULL,
       req_unit_id = NULL, req_pastor = 0
     WHERE community_id = ? AND id IN (${linked('pastor')})
       AND (cell_id IS NOT NULL OR group_id IS NOT NULL OR deputy_cell_id IS NOT NULL OR req_cell_id IS NOT NULL OR req_group_id IS NOT NULL
         OR req_unit_id IS NOT NULL OR req_pastor <> 0)`,
    c.id,
    c.id,
  );
  await q.run(`UPDATE cells SET leader_member_id = NULL WHERE community_id = ? AND leader_member_id IN (${linked('pastor')})`, c.id, c.id);
  if (!autoRoles(c)) return;
  await q.run(
    `UPDATE members SET position = ${ROLE}
     WHERE community_id = ? AND archived = 0 AND (position IS NULL OR position IN ('리더', '청년', '새가족'))
       AND COALESCE(position, '') <> ${ROLE}`,
    c.id,
  );
}
