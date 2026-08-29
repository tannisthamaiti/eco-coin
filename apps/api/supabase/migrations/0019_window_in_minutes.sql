-- Eco-Coin -- make the upkeep window expressible in minutes, so it can be tested.
--
-- 0016 took the window as `p_window_days int`. That is the right unit for the
-- scheme (90 days) and the wrong unit for anyone trying to watch a token
-- actually lapse: the shortest testable window was one day, so the LAPSED and
-- ACTIVE branches of token_state had never been exercised end to end. A rule
-- nobody can watch run is a rule nobody has checked.
--
-- The parameter becomes MINUTES. Same function, same meaning, finer unit --
-- 90 days is 129600 minutes, which stays the default, so every existing call
-- site that passes nothing behaves exactly as before.
--
-- Not an overload: `token_state(uuid, int)` already exists, and a second
-- int-taking version would be ambiguous rather than additive. The day-based
-- functions are dropped and replaced.

drop function if exists public.household_tokens(varchar, int);
drop function if exists public.token_state(uuid, int);

-- --------------------------------------------------- what state is it in? ---
create or replace function public.token_state(
  p_submission_id uuid,
  p_window_mins   int default 129600   -- 90 days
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
      when s.last_proof > now() - make_interval(mins => p_window_mins) then 'ACTIVE'
      else 'LAPSED'
    end,
    s.last_proof,
    -- Still whole days, because that is what the household is told. With a
    -- two-hour test window this reads 0, which is correct and not a fault:
    -- the state and expires_at below are what the UI actually counts down on.
    case when s.last_proof is null then null
         else extract(day from now() - s.last_proof)::int end,
    case when s.last_proof is null then null
         else s.last_proof + make_interval(mins => p_window_mins) end
  from s;
$$;

-- Every token a household holds, across all its participations.
create or replace function public.household_tokens(
  p_account_id  varchar(15),
  p_window_mins int default 129600     -- 90 days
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
  cross join lateral public.token_state(es.id, p_window_mins) ts
  where p.account_id = p_account_id
  order by p.batch_no, es.tree_no;
$$;

revoke all on function public.token_state(uuid, int) from public;
revoke all on function public.household_tokens(varchar, int) from public;
grant execute on function public.token_state(uuid, int) to authenticated;
grant execute on function public.household_tokens(varchar, int) to authenticated;

-- ------------------------------------------------------------------ notes --
-- The window is set by the API, from TOKEN_WINDOW_MINUTES, so switching
-- between a test window and the real one is a restart rather than a migration.
--   120    = 2 hours (testing)
--   129600 = 90 days (the scheme's actual rule)
--
-- Watch a token lapse:
--   select token_code, state, last_proof, expires_at
--   from public.household_tokens('ECO347160085466', 120);
