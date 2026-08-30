-- Eco-Coin -- only tree activities produce tokens.
--
-- household_tokens() returned every event_submissions row a household had,
-- whatever activity it belonged to. With one activity that was correct by
-- accident. With two it is wrong: a Green Olympiad registration would appear
-- under "My trees", counted as ACTIVE, and -- worse -- would LAPSE two hours
-- (or ninety days) later, because the upkeep window applies to anything the
-- function returns. A school would be told its registration had expired and it
-- should send another photo of it.
--
-- A registration is not a tree. It is done, and it stays done.
--
-- The activity list is a constant here rather than a parameter because the
-- database is the only place that decides what household_tokens() counts, and
-- a caller that could pass its own list could quietly widen it.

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
  join public.events e               on e.id = p.event_id
  join public.activity_versions v    on v.id = e.activity_version_id
  join public.activity_types t       on t.id = v.activity_type_id
  cross join lateral public.token_state(es.id, p_window_mins) ts
  where p.account_id = p_account_id
    -- Keep in step with TOKEN_ACTIVITIES in reward-model.ts. An activity that
    -- earns currency must never appear here.
    and t.type_identifier in ('TREE_PLANTATION')
  order by p.batch_no, es.tree_no;
$$;

revoke all on function public.household_tokens(varchar, int) from public;
grant execute on function public.household_tokens(varchar, int) to authenticated;

-- ------------------------------------------------------------------ notes --
-- A household's trees, and nothing else:
--   select * from public.household_tokens('ECO347160085466');
--
-- Rows that would have been miscounted as trees before this:
--   select t.type_identifier, count(*)
--   from public.event_submissions es
--   join public.event_participations p on p.id = es.participation_id
--   join public.events e            on e.id = p.event_id
--   join public.activity_versions v on v.id = e.activity_version_id
--   join public.activity_types t    on t.id = v.activity_type_id
--   where t.type_identifier <> 'TREE_PLANTATION'
--   group by 1;
