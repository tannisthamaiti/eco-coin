-- Eco-Coin -- Paani Baawni recitation attempts.
--
-- A user is given a random sample of stanzas, records one short video per
-- stanza (uploaded to R2 through the normal multipart video route), and
-- submits. A background worker on the server checks each clip against its
-- stanza and writes what it found here. Passed attempts wait for an officer,
-- who approves and the reward is credited (transactions, reference_type
-- 'RECITATION_REWARD', keyed on this row's id so it can never pay twice).
--
-- WHY A QUEUE IN A TABLE
-- The check is CPU-heavy (forced alignment, several seconds per stanza) and the
-- promise to the user is "within 24 hours", not "now". Keeping the queue in the
-- table the attempt already lives in means no new service to run: the worker
-- claims a row with FOR UPDATE SKIP LOCKED, and a row whose claim is older than
-- the timeout is simply claimed again, so a crashed worker loses nothing.
--
-- WHY THE STANZAS ARE STORED ON THE ROW
-- The server picks the sample, not the app. Storing it is what lets submit
-- refuse clips for stanzas that were never asked for.

create table if not exists public.recitation_attempts (
  id            uuid primary key default gen_random_uuid(),

  user_id       uuid not null references public.users (id) on delete cascade,
  account_id    varchar(15) not null references public.user_profiles (account_id) on delete restrict,

  status        text not null default 'recording'
                check (status in ('recording', 'queued', 'processing', 'passed', 'review',
                                  'failed', 'approved', 'rejected')),

  -- ["s03", "s17", ...] in the order the app must ask for them.
  stanzas       jsonb not null,
  -- [{ "stanza": "s03", "key": "videos/<userId>/..." }, ...]
  clips         jsonb not null default '[]'::jsonb,
  -- per clip, written by the worker: [{ stanza, outcome, score, decoyMax, detail }]
  results       jsonb not null default '[]'::jsonb,

  -- queue bookkeeping
  tries         integer not null default 0,
  claimed_at    timestamptz,
  last_error    text,

  reason        text,
  decided_by    uuid references public.users (id),

  created_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  checked_at    timestamptz,
  decided_at    timestamptz,
  updated_at    timestamptz not null default now()
);

-- The worker's claim query and the officer's list both filter on status.
create index if not exists recitation_attempts_status_idx
  on public.recitation_attempts (status, submitted_at);

create index if not exists recitation_attempts_user_idx
  on public.recitation_attempts (user_id, created_at desc);

-- Written only by the API and the worker using the service role; never by a client.
alter table public.recitation_attempts enable row level security;
