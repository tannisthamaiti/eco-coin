-- Eco-Coin -- index of mini-app verifier results.
--
-- WHY A COPY, AND WHY ONLY AN INDEX
-- The verifier keeps every submission and verdict as a JSON file in Cloudflare
-- R2 (bucket barterwater-videos, folder verifier/). R2 is the record: files are
-- written once, and DuckDB can query them in place. This table holds one small
-- row per submission so the app can answer "this participation's submissions",
-- "an event's results by status" or "what was checked today" without listing
-- files.
--
-- WRITTEN BEST-EFFORT, REBUILT FROM R2
-- The API writes a row when a submission arrives (status 'checking') and
-- updates it when the verdict lands. If a write fails the submission still
-- succeeds; apps/api/scripts/rebuild-verifier-index.ts refills this table from
-- R2 at any time. So nothing here may be the only copy of anything.
--
-- WHY NO FOREIGN KEYS
-- user_id is the login's user id and participation_id / event_id are the
-- mini-app's ids. The table mirrors R2 and must accept rows even while the
-- rest of the schema is being moved, so it references nothing.

create table if not exists public.verifier_index (
  key               text primary key,          -- R2 submission file, relative to the verifier folder
  template          text not null,
  version           text not null,
  user_id           text not null,
  participation_id  text not null,
  seq_num           integer not null check (seq_num >= 1),
  event_id          text not null,
  option_id         text not null,

  status            text not null check (status in ('checking', 'PASS', 'FAIL', 'UNCERTAIN')),
  score             double precision,

  submitted_at      timestamptz not null,
  checked_at        timestamptz,
  verdict_key       text,                      -- R2 verdict file, once checked

  updated_at        timestamptz not null default now(),

  constraint verifier_index_submission_unique unique (template, user_id, participation_id, seq_num)
);

create index if not exists verifier_index_participation_idx
  on public.verifier_index (participation_id, seq_num);

create index if not exists verifier_index_event_status_idx
  on public.verifier_index (event_id, status);

create index if not exists verifier_index_status_checked_idx
  on public.verifier_index (status, checked_at desc);

-- Written only by the API using the service role; never by a client.
alter table public.verifier_index enable row level security;
