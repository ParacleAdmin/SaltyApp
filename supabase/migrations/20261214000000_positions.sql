-- 역할: each community's list of roles (사역자, 교사 …) as a JSON array, set by admins in
-- 공동체 설정. NULL means the default list. Mirrors server/schema.js.

alter table communities add column positions text;
