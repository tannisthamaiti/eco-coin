-- Eco-Coin -- the upkeep window starts when the proof is ACCEPTED.
--
-- token_state took last_proof from `submittedAt` -- the moment the household
-- pressed send. The officer's review happens later, sometimes much later, and
-- that gap came out of the household's window.
--
-- Observed on the live database with a 10-minute test window:
--
--   round submitted 17:16, approved ~17:20, window 10 min
--   -> expires_at 17:26, and at 17:36 the token reads LAPSED
--
-- The household uploaded a new photo, the officer approved it, and the token
-- did not come back -- because it was already 20 minutes past a deadline
-- measured from the upload. At a 90-day window the same fault is invisible,
-- which is exactly why it survived: a two-day review against ninety days looks
-- like nothing. It is not nothing. It is the household silently paying for the
-- officer's queue, every single round.
--
-- A proof is worth something from the moment it is accepted. Approval is the
-- event that revives a token, so approval is what the clock should start from.
--
-- coalesce, not a straight swap: rounds approved before this migration have no
-- reviewedAt, and falling back to submittedAt keeps them exactly as they are
-- rather than making every historical token null and therefore PENDING.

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
      -- The most recent APPROVED round, dated by when it was approved.
      -- A pending or rejected photo does not keep a token alive: an unreviewed
      -- upload would otherwise be enough to hold a benefit indefinitely.
      -- jsonb_typeof guard: history is declared jsonb, not jsonb[], so nothing
      -- stops a row holding an object or a string. Without this, one malformed
      -- row raises 22023 and takes out token display for every household.
      (select max(coalesce(
                (r ->> 'reviewedAt')::timestamptz,
                (r ->> 'submittedAt')::timestamptz))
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
    case when s.last_proof is null then null
         else extract(day from now() - s.last_proof)::int end,
    case when s.last_proof is null then null
         else s.last_proof + make_interval(mins => p_window_mins) end
  from s;
$$;

revoke all on function public.token_state(uuid, int) from public;
grant execute on function public.token_state(uuid, int) to authenticated;

-- ------------------------------------------------------------------ notes --
-- Rounds still dated by submission (approved before this shipped):
--   select count(*) from public.event_submissions es,
--        jsonb_array_elements(case when jsonb_typeof(es.history)='array'
--                                  then es.history else '[]'::jsonb end) r
--    where r->>'status' = 'APPROVED' and r->>'reviewedAt' is null;
--
-- Watch a token revive: approve a round, then
--   select token_code, state, last_proof, expires_at
--   from public.household_tokens('ECO347160085466', 10);
