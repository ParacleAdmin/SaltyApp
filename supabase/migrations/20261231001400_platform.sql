-- 운영자(개발자): 새 공동체 승인과 공동체 가입 켜기/끄기 (see server/operator.js). Mirrors server/schema.js.
alter table communities add column if not exists status text not null default 'active'; -- 'pending' until the operator approves it

create table if not exists platform_settings (
  key text primary key,   -- signup_open, signup_approval
  value text not null     -- '1' or '0'
);

alter table platform_settings enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on platform_settings from anon, authenticated;
  end if;
end
$$;
