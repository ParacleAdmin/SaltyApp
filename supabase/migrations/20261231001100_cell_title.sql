-- 관리자 셀 직책: in a 관리자 셀 (cells.dual) each person may have a 직책 (총무, 회계 …) in place of 셀장·부셀장.
alter table members add column cell_title text;
