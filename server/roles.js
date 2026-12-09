/**
 * 역할 by itself: in a community whose 역할 list has 리더, 청년 and 새가족, those three are not
 * picked by hand but follow where someone stands. Anyone with a 직책 (셀장, 부셀장, 팀장, or a 직책
 * in a 사역팀 or a 조직도 칸) is 리더; anyone in a 교구, 셀, 사역팀 or 칸 is 청년; anyone in none
 * of these is 새가족. Any other 역할 (사역자 …) is picked by hand and kept.
 */
import { q } from './db.js';

export const AUTO_ROLES = ['리더', '청년', '새가족'];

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
  OR EXISTS (SELECT 1 FROM teams x WHERE x.leader_member_id = members.id)
  OR EXISTS (SELECT 1 FROM member_teams x WHERE x.member_id = members.id AND x.pending = 0 AND COALESCE(x.title, '') <> '')
  OR EXISTS (SELECT 1 FROM org_members x WHERE x.member_id = members.id AND COALESCE(x.title, '') <> ''))`;
const PLACED = `(members.cell_id IS NOT NULL OR members.group_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM member_teams x WHERE x.member_id = members.id AND x.pending = 0)
  OR EXISTS (SELECT 1 FROM org_members x WHERE x.member_id = members.id))`;
const ROLE = `(CASE WHEN ${TITLED} THEN '리더' WHEN ${PLACED} THEN '청년' ELSE '새가족' END)`;

/** Brings everyone's 역할 up to date; only those whose 역할 changes are written. */
export async function settleRoles(c) {
  if (!autoRoles(c)) return;
  await q.run(
    `UPDATE members SET position = ${ROLE}
     WHERE community_id = ? AND archived = 0 AND (position IS NULL OR position IN ('리더', '청년', '새가족'))
       AND COALESCE(position, '') <> ${ROLE}`,
    c.id,
  );
}
