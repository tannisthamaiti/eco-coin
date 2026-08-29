-- Eco-Coin -- assign token codes on insert, not once in a backfill.
--
-- 0016 numbered the rows that existed when it ran and stopped there. Every
-- thread created afterwards arrived with a null tree_no and a null token_code,
-- so a household that added a tree yesterday holds one with no identity: it
-- cannot be read out over the phone, quoted to an officer, or matched to a
-- benefit. The first such tree already exists in the data.
--
-- In the database rather than in the API, because a token code is not an
-- application concern -- it is what makes the row identifiable. A thread
-- inserted from the SQL editor, from a future admin tool, or from a repair
-- script must get one too, and a trigger is the only place that holds for all
-- of them.

-- ------------------------------------------------------------- batch no ---
-- A participation is a household's nth joining. Assigned at insert; never
-- recomputed, so an earlier participation being deleted cannot renumber the
-- codes already printed on later ones.
create or replace function public.assign_batch_no()
returns trigger
language plpgsql
as $$
begin
  if new.batch_no is null then
    -- Locks the household's existing rows for the duration of the transaction,
    -- so two concurrent joins cannot both read the same maximum. Scoped to one
    -- account, so it does not serialise unrelated households.
    perform 1 from public.event_participations
      where account_id = new.account_id for update;

    select coalesce(max(batch_no), 0) + 1 into new.batch_no
      from public.event_participations
     where account_id = new.account_id;
  end if;
  return new;
end;
$$;

drop trigger if exists event_participations_batch_no on public.event_participations;
create trigger event_participations_batch_no
  before insert on public.event_participations
  for each row execute function public.assign_batch_no();

-- ----------------------------------------------------------- token code ---
create or replace function public.assign_token_code()
returns trigger
language plpgsql
as $$
declare
  batch int;
begin
  if new.tree_no is null then
    perform 1 from public.event_submissions
      where participation_id = new.participation_id for update;

    select coalesce(max(tree_no), 0) + 1 into new.tree_no
      from public.event_submissions
     where participation_id = new.participation_id;
  end if;

  if new.token_code is null then
    select p.batch_no into batch
      from public.event_participations p
     where p.id = new.participation_id;

    -- A participation created before 0016 and never backfilled would leave
    -- this null; fall back to 1 rather than producing 'tnull2'.
    new.token_code := 't' || coalesce(batch, 1) || new.tree_no;
  end if;

  return new;
end;
$$;

drop trigger if exists event_submissions_token_code on public.event_submissions;
create trigger event_submissions_token_code
  before insert on public.event_submissions
  for each row execute function public.assign_token_code();

-- ---------------------------------------------------------- the repairs ---
-- Anything created between 0016 and this migration.
update public.event_participations p
   set batch_no = sub.n
  from (
    select id, row_number() over (partition by account_id order by joined_at, id) as n
    from public.event_participations
  ) sub
 where sub.id = p.id and p.batch_no is null;

update public.event_submissions s
   set tree_no    = sub.n,
       token_code = 't' || coalesce(sub.batch_no, 1) || sub.n
  from (
    select es.id,
           p.batch_no,
           row_number() over (partition by es.participation_id order by es.created_at, es.id) as n
    from public.event_submissions es
    join public.event_participations p on p.id = es.participation_id
  ) sub
 where sub.id = s.id and s.token_code is null;

-- ------------------------------------------------------------------ notes --
-- FORMAT LIMIT, worth knowing before a household plants its tenth tree:
-- t<batch><tree> with no separator is ambiguous once either number reaches two
-- digits -- batch 1 tree 12 and batch 11 tree 2 both render as 't112'. Within
-- one household that needs eleven participations, so it is remote, but it is
-- not impossible over years of annual drives. If trees per drive routinely
-- exceed nine, change the format to include a separator BEFORE codes are
-- printed or read out, not after.
--
-- Nothing without a code:
--   select count(*) from public.event_submissions where token_code is null;
