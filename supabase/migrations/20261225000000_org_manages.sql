-- 관리 주체: people in a 칸 marked so (회장단, 총무단 …) look after every 교구 · 셀 that hangs below it
-- in the 조직도: they check 출석, see 기도제목 and contacts, and approve 셀 가입 for them. Mirrors server/schema.js.
alter table org_units add column manages integer not null default 0;
