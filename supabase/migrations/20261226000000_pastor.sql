-- 교역자: a 권한 between 관리자 and 구성원 (memberships.role 'pastor', no schema change), and the 역할
-- 사역자 is now called 교역자. Mirrors server/schema.js migrate().
update members set position = '교역자' where position = '사역자';
update communities set positions = replace(positions, '"사역자"', '"교역자"')
  where positions is not null and positions not like '%"교역자"%';
