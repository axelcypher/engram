-- Themen mit dem KI-Tutor. Der ganze Verlauf steht in `stand`, siehe src/core/tutor.ts.
create table tutor_thema (
  id uuid primary key default gen_random_uuid(),
  konto uuid not null references konto on delete cascade,
  stand jsonb not null,
  angelegt timestamptz not null default now(),
  geaendert timestamptz not null default now()
);
create index on tutor_thema (konto, geaendert desc);

-- Messwerte je Aufruf, ohne Texte.
create table tutor_aufruf (
  id bigint generated always as identity primary key,
  konto uuid not null references konto on delete cascade,
  thema uuid references tutor_thema on delete set null,
  schritt text not null,
  cli text not null,
  modell text not null,
  dauer_ms integer not null,
  tokens_ein integer,
  tokens_aus integer,
  fehler text,
  zeit timestamptz not null default now()
);
create index on tutor_aufruf (konto, zeit desc);
