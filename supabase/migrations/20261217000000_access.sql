-- 권한: which 단계 (역할 · 단 · 태그 · 셀리더, in order) can see or edit 명부, 구성원, 셀 관리
-- and 재정, as JSON set by admins in 공동체 설정. NULL means the defaults. Mirrors server/schema.js.

alter table communities add column access text;
