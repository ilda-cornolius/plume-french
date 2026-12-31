-- Source snapshots are separate from live practice rows. A retry of an
-- identical transfer never creates a second snapshot for the same account.
create table if not exists device_imports (
  owner_id text not null,
  digest text not null,
  snapshot jsonb not null,
  imported_at timestamptz not null default now(),
  primary key (owner_id, digest)
);
create table if not exists grammar_day_summaries (
  owner_id text not null,
  day date not null,
  content_hash text not null,
  entry jsonb not null,
  primary key (owner_id, day, content_hash)
);
