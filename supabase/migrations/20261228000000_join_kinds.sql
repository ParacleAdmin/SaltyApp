-- 참여할 때 고르기: someone joining may ask to be 교역자 (req_pastor, approved by an admin) or to join
-- their 교구's 총무단 (req_unit_id: the 조직도 칸 linked to that 교구). Mirrors server/schema.js.
alter table members add column req_pastor integer not null default 0;
alter table members add column req_unit_id bigint references org_units(id) on delete set null;
