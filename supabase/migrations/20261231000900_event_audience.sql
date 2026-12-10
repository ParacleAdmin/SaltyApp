-- 일정 공유 범위: an event can be shared with chosen 교구 · 셀 · 칸 · 팀 only. Mirrors server/schema.js.
alter table events add column ranged integer not null default 0;

create table event_audience (
  event_id bigint not null references events(id) on delete cascade,
  kind text not null,      -- 'group' (교구) | 'cell' | 'unit' (조직도 칸) | 'team'
  ref_id bigint not null,
  primary key (event_id, kind, ref_id)
);

alter table event_audience enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on event_audience from anon, authenticated;
  end if;
end
$$;
