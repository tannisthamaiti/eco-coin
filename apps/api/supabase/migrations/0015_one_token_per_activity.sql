-- Eco-Coin -- one Power Utility token per profile per activity.
--
-- Two holes closed, both of which let a profile earn more than once.
--
-- 1. PARTICIPATION WAS NOT UNIQUE
--    event_participations_event_account_idx was a plain btree index. The rule
--    "a profile joins an event once" lived only in application code, which
--    checks then inserts -- two requests interleaving between those steps both
--    pass the check. Now the database refuses the second.
--
-- 2. THE REWARD WAS KEYED ON THE ROUND
--    transactions_idempotency_idx is unique on (reference_id, reference_type),
--    and reference_id was the submission ROUND. A participation with three
--    approved rounds therefore minted three times. The reward is now keyed on
--    the PARTICIPATION, so the same index enforces one token per profile per
--    activity -- which is the rule, and it is enforced by a constraint rather
--    than by remembering to check.
--
-- Safe to run: transactions is empty, so no reference_id semantics change
-- under existing rows.

-- --------------------------------------------------- one join per profile --
-- Fails loudly if duplicates already exist rather than silently dropping one.
do $$
declare
  dupes int;
begin
  select count(*) into dupes from (
    select event_id, account_id from public.event_participations
    group by event_id, account_id having count(*) > 1
  ) d;

  if dupes > 0 then
    raise exception
      'cannot add the unique index: % (event_id, account_id) pairs already have duplicate participations. Resolve them first.', dupes;
  end if;
end $$;

drop index if exists public.event_participations_event_account_idx;

create unique index if not exists event_participations_event_account_idx
  on public.event_participations (event_id, account_id);

comment on index public.event_participations_event_account_idx is
  'One participation per profile per event. Unique deliberately: the check in '
  'application code is check-then-insert and cannot survive two concurrent '
  'requests.';

-- ------------------------------------------------------------------ notes --
-- SUPERSEDED IN PART by the per-event ceiling that followed: the number of
-- tokens is now the organiser's decision (events.creation_data ->>
-- 'maxTokensPerProfile', defaulting to 1), so a participation may legitimately
-- receive several grants up to that total. reference_id therefore holds the
-- ROUND id again -- the unique index still stops one round paying twice -- and
-- the ceiling is enforced by summing prior grants in event.service.ts.
--
-- The unique index this migration adds on event_participations is unaffected
-- and still required: it is what makes 'per profile per activity' meaningful.
--
-- Confirm no round was ever paid twice:
--
--   select account_id, reference_type, count(*)
--   from public.transactions
--   where reference_type = 'ACTIVITY_REWARD'
--   group by 1, 2 having count(*) > 1;
--
-- Expect no rows, always.
