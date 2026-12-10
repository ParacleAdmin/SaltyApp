-- 관리자 메신저: pictures sent with a message (a JSON list of their addresses). Mirrors server/schema.js.
alter table chat_messages add column images text;
