-- Cahier notebook chats and in-app learner decks

alter table conversations drop constraint if exists conversations_kind_check;
alter table conversations
  add constraint conversations_kind_check
  check (kind in ('chat', 'writing', 'cahier'));

create table if not exists learner_decks (
  id text primary key,
  owner_id text not null,
  title text not null,
  source_conversation_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists learner_decks_owner_updated_idx
  on learner_decks (owner_id, updated_at desc);

create table if not exists learner_deck_cards (
  id text primary key,
  deck_id text not null references learner_decks (id) on delete cascade,
  front text not null,
  back text not null,
  tags jsonb,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists learner_deck_cards_deck_pos_idx
  on learner_deck_cards (deck_id, position);
