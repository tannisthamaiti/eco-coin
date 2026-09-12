-- Eco-Coin -- what each verification check found, per round.
--
-- One row per round per check per check version. The checks themselves are
-- published in @repo/shared (checks/index.ts); this table is the record of what
-- they said about a specific photo.
--
-- WHY STORED, NOT RECOMPUTED ON EVERY VIEW
-- A plant identification call costs quota and seconds. Recomputing it each time
-- an officer opens a thread would spend both, and could give a different answer
-- the second time if the provider changed its model. The finding the officer
-- saw when deciding is the one that should be kept.
--
-- WHY THE VERSION IS PART OF THE KEY
-- When a check changes, its version is bumped and it runs again. The old row
-- stays, so a past approval can still be traced to the version of the check it
-- was made under.

create table if not exists public.verification_findings (
  id             uuid primary key default gen_random_uuid(),

  round_id       uuid not null,
  submission_id  uuid not null references public.event_submissions (id) on delete cascade,

  check_id       text not null,
  check_version  text not null,

  -- skipped and error are kept distinct from pass on purpose: "could not check"
  -- must never read as "checked and clean".
  outcome        text not null check (outcome in ('pass', 'fail', 'skipped', 'error')),
  on_fail        text not null check (on_fail in ('block', 'flag')),

  score          double precision,
  detail         text not null,
  data           jsonb not null default '{}'::jsonb,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint verification_findings_round_check_unique
    unique (round_id, check_id, check_version)
);

create index if not exists verification_findings_round_idx
  on public.verification_findings (round_id);

-- For counting, later: how often does each check fail, and how often does an
-- officer approve anyway.
create index if not exists verification_findings_check_outcome_idx
  on public.verification_findings (check_id, outcome);

-- Written only by the API using the service role; never by a client.
alter table public.verification_findings enable row level security;
