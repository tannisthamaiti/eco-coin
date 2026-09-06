-- Eco-Coin -- ask what was true on a given date, not only what is true now.
--
-- Benefits are assessed at a cut-off. A household that held six active tokens
-- on the first of the month is entitled to thirty units of electricity for that
-- month, whatever happens on the third. Tokens change state daily; a bill is
-- monthly; something has to reconcile the two.
--
-- Both functions hard-coded now(), so the only question they could answer was
-- "what is true this instant". That is the wrong question for an entitlement,
-- and it is also unauditable: the department will eventually ask us to prove a
-- figure from eighteen months ago, and "run it again and see" is not an answer.
--
-- p_at defaults to now(), so every existing call behaves exactly as before.

drop function if exists public.household_tokens(varchar, int);
drop function if exists public.token_state(uuid, int);

create or replace function public.token_state(
  p_submission_id uuid,
  p_window_mins   int default 129600,          -- 90 days
  p_at            timestamptz default now()    -- the date to judge against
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
      -- The most recent round APPROVED ON OR BEFORE p_at. Evidence accepted
      -- after the cut-off must not change what was true at the cut-off, or a
      -- past month's entitlement would silently rewrite itself.
      (select max(coalesce(
                (r ->> 'reviewedAt')::timestamptz,
                (r ->> 'submittedAt')::timestamptz))
         from jsonb_array_elements(
                case when jsonb_typeof(es.history) = 'array'
                     then es.history else '[]'::jsonb end) r
        where r ->> 'status' = 'APPROVED'
          and coalesce((r ->> 'reviewedAt')::timestamptz,
                       (r ->> 'submittedAt')::timestamptz) <= p_at) as last_proof
    from public.event_submissions es
    where es.id = p_submission_id
  )
  select
    s.token_code,
    case
      when s.died_at is not null and s.died_at <= p_at then 'DEAD'
      when s.last_proof is null then 'PENDING'
      when s.last_proof > p_at - make_interval(mins => p_window_mins) then 'ACTIVE'
      else 'LAPSED'
    end,
    s.last_proof,
    case when s.last_proof is null then null
         else extract(day from p_at - s.last_proof)::int end,
    case when s.last_proof is null then null
         else s.last_proof + make_interval(mins => p_window_mins) end
  from s;
$$;

create or replace function public.household_tokens(
  p_account_id  varchar(15),
  p_window_mins int default 129600,
  p_at          timestamptz default now()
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
    es.token_code, es.id, p.event_id, e.title,
    p.batch_no, es.tree_no, ts.state, ts.last_proof, ts.expires_at
  from public.event_submissions es
  join public.event_participations p on p.id = es.participation_id
  join public.events e               on e.id = p.event_id
  join public.activity_versions v    on v.id = e.activity_version_id
  join public.activity_types t       on t.id = v.activity_type_id
  cross join lateral public.token_state(es.id, p_window_mins, p_at) ts
  where p.account_id = p_account_id
    -- Keep in step with TOKEN_ACTIVITIES in reward-model.ts.
    and t.type_identifier in ('TREE_PLANTATION')
    -- A token created after the cut-off did not exist then.
    and es.created_at <= p_at
  order by p.batch_no, es.tree_no;
$$;

revoke all on function public.token_state(uuid, int, timestamptz) from public;
revoke all on function public.household_tokens(varchar, int, timestamptz) from public;
grant execute on function public.token_state(uuid, int, timestamptz) to authenticated;
grant execute on function public.household_tokens(varchar, int, timestamptz) to authenticated;

-- ------------------------------------------------------------------ notes --
-- What a household was entitled to at the start of this month:
--   select state, count(*) from public.household_tokens(
--     'ECO347160085466', 129600, date_trunc('month', now())) group by 1;
--
-- The same figure for a month long past, which is what an audit asks for:
--   select count(*) from public.household_tokens(
--     'ECO347160085466', 129600, '2026-04-01'::timestamptz) where state = 'ACTIVE';
