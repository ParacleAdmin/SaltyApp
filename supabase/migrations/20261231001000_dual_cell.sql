-- 겸 셀: a 셀 such as 총무단 can let its people keep another 셀 too ("총무단 (겸 3셀)").
--   cells.dual: 1 = its people may have a 겸 셀.
--   members.also_cell_id: that other 셀 (출석 stays in their own 셀).
alter table cells add column dual integer not null default 0;
alter table members add column also_cell_id bigint references cells(id) on delete set null;
