create table konto (
  id uuid primary key default gen_random_uuid(),
  aussteller text not null,
  subjekt text not null,
  name text not null,
  verwaltet boolean not null default false,
  erstellt timestamptz not null default now(),
  unique (aussteller, subjekt)
);

create table anmeldung (
  schluessel text primary key,
  konto uuid not null references konto on delete cascade,
  id_token text,
  ablauf timestamptz not null
);

create table fach (
  id text primary key,
  version text not null,
  fassung bigint not null,
  manifest jsonb not null,
  eingespielt timestamptz not null default now()
);

create table eintrag (
  id text primary key,
  fach text not null references fach on delete cascade,
  art text not null,
  position integer,
  entfallen boolean not null default false,
  daten jsonb not null
);
create index on eintrag (fach);

create table beziehung (
  id text primary key,
  fach text not null references fach on delete cascade,
  art text not null,
  von text not null references eintrag,
  nach text not null references eintrag,
  daten jsonb not null
);
create index on beziehung (fach);

create table medium (
  id text primary key,
  fach text not null references fach on delete cascade,
  zu text not null references eintrag,
  sha256 text not null,
  daten jsonb not null
);
create index on medium (fach);
create index on medium (sha256);

-- Nur anhängen. Alles, was ein Konto lernt, ändert und einstellt, steht hier.
create table ereignis (
  konto uuid not null references konto on delete cascade,
  id uuid not null,
  lauf bigint not null,
  geraet text not null,
  nr integer not null,
  zeit timestamptz not null,
  empfangen timestamptz not null default now(),
  lerntag date not null,
  typ text not null,
  daten jsonb not null,
  primary key (konto, id),
  unique (konto, lauf)
);
create index on ereignis (typ) where typ = 'meldung';
