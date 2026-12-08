-- 부셀장: the 셀 a member is 부셀장 of (only while they are in that 셀). The 셀장 is cells.leader_member_id.
-- Mirrors server/schema.js.

alter table members add column deputy_cell_id bigint references cells(id) on delete set null;
