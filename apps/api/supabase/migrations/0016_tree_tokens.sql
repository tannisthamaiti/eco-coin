-- Eco-Coin -- one token per tree, with a life of its own.
--
-- Replaces "a household earns N tokens from a drive" with "a household holds a
-- token per tree, and a token can lapse or die". The two are not variations of
-- the same thing: a number cannot express a tree that stopped being cared for
-- in March and was photographed again in June.
--
-- THE SHAPE, IN THE DATA THAT ALREADY EXISTS
--   event_participations  a household joining one drive -- a dated BATCH
--   event_submissions     one thread per TREE within that batch
--   history[]             the planting photo, then the upkeep photos
--
-- So a token is a thread. Nothing new needs inventing to hold one.
--
-- TOKEN CODES
-- t<batch><index>: t11, t12, t13 for the household's first participation,
-- t21, t22, t23 for its second. The batch is the household's own sequence, not
-- a global one, so a household can read its own history off the codes.
--
-- THREE STATES, ONE OF THEM STORED
--   ACTIVE  an approved round within the upkeep window
--   LAPSED  none -- reversible, an approved photo brings it back
--   DEAD    an officer said so -- permanent, no photo revives it
--
-- Only DEAD is stored, because only DEAD is a decision. ACTIVE and LAPSED are
-- a function of the last approved round and today's date, so they are computed
-- on read and cannot go stale. A stored flag would need a nightly job, and a
-- missed run would leave the database asserting a token is active when it is
-- not -- which is exactly the sort of quiet wrongness that pays out money it
-- should not.

-- ---------------------------------------------------------- the batch no --
-- The household's nth participation. Assigned once, never reshuffled: the code
-- printed on a token must not change because an earlier participation was
-- deleted.
alter table public.event_participations
  add column if not exists batch_no integer;

-- Backfill in joining order, per household.
with ordered as (
  select id, row_number() over (partition by account_id order by joined_at, id) as n
  from public.event_participations
)
update public.event_participations p
   set batch_no = o.n
  from ordered o
 where o.id = p.id and p.batch_no is null;

-- ------------------------------------------------------------ the token ---
alter table public.event_submissions
  add column if not exists tree_no     integer,
  add column if not exists token_code  varchar(16),
  add column if not exists died_at     timestamptz,
  add column if not exists died_reason text,
  add column if not exists died_by     uuid references public.users (id);

comment on column public.event_submissions.token_code is
  't<batch><tree>, e.g. t12 = the household''s first participation, second tree. '
  'Assigned once and never reused, so a code always identifies the same tree.';

comment on column public.event_submissions.died_at is
  'Set when an officer records the tree as dead. Permanent: unlike lapsing, no '
  'later photo revives it. Null means alive as far as anyone has said.';

with ordered as (
  select s.id,
         p.batch_no,
         row_number() over (partition by s.participation_id order by s.created_at, s.id) as n
  from public.event_submissions s
  join public.event_participations p on p.id = s.participation_id
)
update public.event_submissions s
   set tree_no    = o.n,
       token_code = 't' || o.batch_no || o.n
  from ordered o
 where o.id = s.id and s.token_code is null;

create unique index if not exists event_submissions_token_code_idx
  on public.event_submissions (participation_id, tree_no);

-- ------------------------------------------------- what state is it in? ---
-- The upkeep window is a parameter, not a constant: 90 days is this scheme's
-- rule, and another activity may want a different one.
create or replace function public.token_state(
  p_submission_id uuid,
  p_window_days   int default 90
)
returns table (
  token_code   varchar(16),
  state        text,
  last_proof   timestamptz,
  days_since   int,
  expires_at   timestamptz
)
language sql
stable
as $$
  with s as (
    select
      es.token_code,
      es.died_at,
      -- The most recent APPROVED round. A pending or rejected photo does not
      -- keep a token alive: an unreviewed upload would otherwise be enough to
      -- hold a benefit indefinitely.
      -- jsonb_typeof guard: history is declared jsonb, not jsonb[], so nothing
      -- stops a row holding an object or a string. Without this, one malformed
      -- row raises 22023 and takes out token display for every household, not
      -- just that one. A row we cannot read counts as having no proof.
      (select max((r ->> 'submittedAt')::timestamptz)
         from jsonb_array_elements(
                case when jsonb_typeof(es.history) = 'array'
                     then es.history else '[]'::jsonb end) r
        where r ->> 'status' = 'APPROVED') as last_proof
    from public.event_submissions es
    where es.id = p_submission_id
  )
  select
    s.token_code,
    case
      when s.died_at is not null then 'DEAD'
      when s.last_proof is null then 'PENDING'          -- never had an approved photo
      when s.last_proof > now() - make_interval(days => p_window_days) then 'ACTIVE'
      else 'LAPSED'
    end,
    s.last_proof,
    case when s.last_proof is null then null
         else extract(day from now() - s.last_proof)::int end,
    case when s.last_proof is null then null
         else s.last_proof + make_interval(days => p_window_days) end
  from s;
$$;

-- Every token a household holds, across all its participations.
create or replace function public.household_tokens(
  p_account_id  varchar(15),
  p_window_days int default 90
)
returns table (
  token_code    varchar(16),
  submission_id uuid,
  event_id      uuid,
  event_title   varchar(255),
  batch_no      int,
  tree_no       int,
  state         text,
  last_proof    timestamptz,
  expires_at    timestamptz
)
language sql
stable
as $$
  select
    es.token_code,
    es.id,
    p.event_id,
    e.title,
    p.batch_no,
    es.tree_no,
    ts.state,
    ts.last_proof,
    ts.expires_at
  from public.event_submissions es
  join public.event_participations p on p.id = es.participation_id
  join public.events e on e.id = p.event_id
  cross join lateral public.token_state(es.id, p_window_days) ts
  where p.account_id = p_account_id
  order by p.batch_no, es.tree_no;
$$;

revoke all on function public.token_state(uuid, int) from public;
revoke all on function public.household_tokens(varchar, int) from public;
grant execute on function public.token_state(uuid, int) to authenticated;
grant execute on function public.household_tokens(varchar, int) to authenticated;

-- ------------------------------------------------------------------ notes --
-- A household's holdings:
--   select * from public.household_tokens('ECO347160085466');
--
-- Everything that has lapsed and could be revived by one photo:
--   select es.token_code, ts.days_since
--   from public.event_submissions es
--   cross join lateral public.token_state(es.id) ts
--   where ts.state = 'LAPSED';
