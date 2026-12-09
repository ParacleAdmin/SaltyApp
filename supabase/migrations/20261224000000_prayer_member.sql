-- 기도제목 for someone on the 명부: a leader can write it for a 셀원 (from 출석), even one who has no account.
-- user_id stays the writer. Mirrors server/schema.js.
alter table prayers add column member_id bigint references members(id) on delete set null;
