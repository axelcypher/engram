-- Änderungen an einzelnen Sätzen des Kartensatzes. Nur anhängen.
create table aenderung (
  nr bigint generated always as identity primary key,
  fach text not null references fach on delete cascade,
  satz text not null,
  id text not null,
  zeit timestamptz not null default now(),
  wer text,
  grund text not null,
  vorher jsonb,
  nachher jsonb not null
);
create index on aenderung (fach, nr);
create index on aenderung (id);

-- Fassung aus dem letzten ZIP zu jedem Satz, der hier anders lautet. Ohne Daten: kam nicht aus einem ZIP.
create table basis (
  satz text not null,
  id text not null,
  fach text not null references fach on delete cascade,
  daten jsonb,
  -- Das ZIP hat dasselbe Feld anders geändert, und noch hat niemand entschieden.
  streit boolean not null default false,
  primary key (satz, id)
);
create index on basis (fach);

create table meldung_erledigt (
  konto uuid not null references konto on delete cascade,
  id uuid not null,
  zeit timestamptz not null default now(),
  vermerk text,
  primary key (konto, id)
);
