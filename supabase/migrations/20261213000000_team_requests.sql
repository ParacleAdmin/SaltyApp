-- 사역팀 가입 신청: a member asks to join a team in 내 정보 (pending = 1) and the team's
-- 팀장 (leader_member_id) or an admin approves it. Mirrors server/schema.js.

alter table teams add column leader_member_id bigint references members(id) on delete set null;
alter table member_teams add column pending integer not null default 0;
alter table member_teams add column requested_at text;
