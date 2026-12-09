-- 기도제목 shared with the whole community wait for a 관리자 or 교역자 to approve them (approved = 0);
-- until then only the author, 관리자 and 교역자 see them. Existing ones stay visible. Mirrors server/schema.js.
alter table prayers add column approved integer not null default 1;
