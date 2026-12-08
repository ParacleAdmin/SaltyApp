-- 성별 ('남' | '여'), required on the "가입 정보 입력" page and in 내 정보.
-- Left nullable: accounts made before it was asked for have none until they set it.
-- Copied into a community's roster (members.gender) when the person creates or joins it.
-- Mirrors the users columns in server/schema.js.

alter table users add column gender text;
