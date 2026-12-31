-- Vocabulary lessons from writing tips and similar corrections.
-- Backward compatible: existing conversation and deck tables stay as they are.

alter table conversations drop constraint if exists conversations_kind_check;
alter table conversations
  add constraint conversations_kind_check
  check (kind in ('chat', 'writing', 'cahier', 'grammar'));

create table if not exists vocabulary_lessons (
  id text primary key,
  owner_id text not null,
  lesson_type text not null default 'vocabulary',
  original text not null,
  suggestion text not null,
  explanation text not null default '',
  words jsonb,
  source_kind text,
  source_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists vocabulary_lessons_owner_tip_idx
  on vocabulary_lessons (owner_id, lesson_type, original, suggestion);

create index if not exists vocabulary_lessons_owner_updated_idx
  on vocabulary_lessons (owner_id, updated_at desc);
