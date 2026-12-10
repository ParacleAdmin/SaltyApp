-- 홈 welcome card: a short message the 관리자 leaves for everyone. Mirrors server/schema.js.
alter table communities add column home_notice text;
