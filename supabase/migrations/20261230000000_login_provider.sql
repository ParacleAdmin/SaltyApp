-- How each person signs in (email, google, kakao, naver, apple), shown to 관리자 and 교역자 on the 명부.
-- Filled in from the sign-in token the next time the person uses the app. Mirrors server/schema.js.
alter table users add column login_provider text;
