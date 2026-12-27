-- Die Fächer bleiben in der Reihenfolge, in der sie dazukamen, auch wenn eines erneuert wird.
alter table fach add column angelegt timestamptz not null default now();
update fach set angelegt = eingespielt;
