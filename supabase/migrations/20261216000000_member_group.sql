-- A member's 교구 when they have no 셀 (with a 셀 it is the 셀's, and this is kept equal to it).
-- Mirrors server/schema.js.

alter table members add column group_id bigint references cell_groups(id) on delete set null;
