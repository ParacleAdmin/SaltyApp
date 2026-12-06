-- 아이디 (username) for every account, set on the "가입 정보 입력" page after the e-mail or
-- social check. Accounts made before this have none until they finish that page.
-- Mirrors the users columns in server/schema.js.

alter table users add column username text unique;
alter table users add column agreed_at text;            -- when the terms were accepted
alter table users add column login_fails integer not null default 0;
alter table users add column login_locked_until text;   -- ISO time; 아이디 login refused until then
