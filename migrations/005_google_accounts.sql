-- Only signed sessions can associate an old Auth.js UUID with a Google account.
create table if not exists google_accounts (
  owner_id text primary key,
  gmail_key text unique,
  subject_key text unique,
  check (gmail_key is not null or subject_key is not null)
);
create table if not exists google_session_links (
  legacy_owner text primary key,
  owner_id text not null references google_accounts(owner_id),
  linked_at timestamptz not null default now()
);
