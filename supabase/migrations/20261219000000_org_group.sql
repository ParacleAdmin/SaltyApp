-- 조직도: a 칸 can hold one 교구, whose 셀 then hang under it (1교구 총무단 → 1교구의 셀).
-- Mirrors server/schema.js.

alter table org_units add column group_id bigint references cell_groups(id) on delete set null;
