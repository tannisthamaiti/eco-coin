-- Eco-Coin -- Paani Baawni recitation attempts, Cloudflare D1 (SQLite) version.
--
-- Same table as supabase/migrations/0028_recitation_attempts.sql, for the move
-- to D1. Move this file into the wrangler migrations folder once the rest of
-- the schema is ported (it references users and user_profiles, which must be
-- created first, with the same names).
--
-- DIFFERENCES FROM THE POSTGRES VERSION
-- * ids are TEXT: the API generates the uuid (crypto.randomUUID()).
-- * jsonb becomes TEXT holding JSON, guarded by json_valid().
-- * timestamps are TEXT in one ISO-8601 UTC format, so they sort and compare
--   as strings: strftime('%Y-%m-%dT%H:%M:%fZ', 'now').
-- * no row-level security: D1 is reachable only through a Worker binding or
--   an API token, never by a client.
--
-- THE WORKER'S CLAIM, WITHOUT ROW LOCKS
-- Postgres needed FOR UPDATE SKIP LOCKED so two workers could not take the
-- same row. D1 runs one write at a time, so a single statement is already
-- atomic, and RETURNING hands back the claimed row (bind ?1 = timeout minutes):
--
--   update recitation_attempts
--      set status = 'processing', tries = tries + 1,
--          claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
--          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
--    where id = (
--      select id from recitation_attempts
--       where status = 'queued'
--          or (status = 'processing'
--              and claimed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ?1 || ' minutes'))
--       order by submitted_at is null, submitted_at
--       limit 1)
--   returning id, clips, tries;

create table if not exists recitation_attempts (
  id            text primary key,

  user_id       text not null references users (id) on delete cascade,
  account_id    text not null references user_profiles (account_id) on delete restrict,

  status        text not null default 'recording'
                check (status in ('recording', 'queued', 'processing', 'passed', 'review',
                                  'failed', 'approved', 'rejected')),

  stanzas       text not null check (json_valid(stanzas)),
  clips         text not null default '[]' check (json_valid(clips)),
  results       text not null default '[]' check (json_valid(results)),

  tries         integer not null default 0,
  claimed_at    text,
  last_error    text,

  reason        text,
  decided_by    text references users (id),

  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at  text,
  checked_at    text,
  decided_at    text,
  updated_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create index if not exists recitation_attempts_status_idx
  on recitation_attempts (status, submitted_at);

create index if not exists recitation_attempts_user_idx
  on recitation_attempts (user_id, created_at desc);
