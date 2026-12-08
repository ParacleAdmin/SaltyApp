-- 조직도: the order of the people in a 칸 (회장, 부회장, 총무 …), set in its edit window.
-- Mirrors server/schema.js.

alter table org_members add column sort integer not null default 0;
