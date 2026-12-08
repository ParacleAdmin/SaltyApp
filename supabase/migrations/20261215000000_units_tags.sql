-- 단 (회장단, 총무단 …) and 태그 (회장, 총무, 군입대 …): each community's lists as JSON arrays,
-- set by admins in 공동체 설정, and the ones each member has. Mirrors server/schema.js.

alter table communities add column units text;
alter table communities add column tags text;

create table member_units (
  member_id bigint not null references members(id) on delete cascade,
  name text not null,
  primary key (member_id, name)
);

create table member_tags (
  member_id bigint not null references members(id) on delete cascade,
  name text not null,
  primary key (member_id, name)
);

alter table member_units enable row level security;
alter table member_tags enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on member_units from anon, authenticated;
    revoke all on member_tags from anon, authenticated;
  end if;
end
$$;
