-- In-app flash cards for words/phrases saved from Plume (FL-39)

create table if not exists flash_cards (
  id text primary key,
  owner_id text not null,
  front text not null,
  front_key text not null,
  meaning text not null,
  pronunciation text,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, front_key)
);

create index if not exists flash_cards_owner_updated_idx
  on flash_cards (owner_id, updated_at desc);
