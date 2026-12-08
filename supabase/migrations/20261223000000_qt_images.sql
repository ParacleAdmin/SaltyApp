-- 큐티: images is a JSON list of picture addresses (카드뉴스, shown as slides), and each note has a 기도 beside its 묵상.
alter table qts add column images text;
alter table qt_notes add column prayer text;
