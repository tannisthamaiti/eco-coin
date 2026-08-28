-- Eco-Coin -- catching a submission photo that has been sent before.
--
-- Ported from BarterWATER, where the same two checks run against its
-- `submissions` table. The logic is unchanged; only the plumbing differs.
--
-- WHY A SEPARATE TABLE
-- Eco-Coin keeps each round inside event_submissions.history, a jsonb array.
-- Comparing every round against every other round would mean unnesting that
-- array on every lookup, and no index can help. This table is one row per
-- photo -- flat, indexable, and cheap to scan -- while history stays the
-- record of what the household actually submitted.
--
-- The rows are derived data. Losing them costs the duplicate check, not the
-- submissions, which is why the writer is allowed to fail without taking the
-- submission down with it.

create table if not exists public.submission_photos (
  id                uuid primary key default gen_random_uuid(),

  -- The thread and the specific round within it.
  submission_id     uuid not null references public.event_submissions (id) on delete cascade,
  round_id          uuid not null,

  -- Denormalised so the reviewer's lookup does not have to walk back up
  -- through participations to say WHOSE photo matched.
  participation_id  uuid not null references public.event_participations (id) on delete cascade,
  event_id          uuid not null references public.events (id) on delete cascade,
  user_id           uuid not null references public.users (id),
  account_id        varchar(15) not null,

  photo_url         text not null,

  -- 64 bits from a dHash: the image shrunk to 9x8 grey pixels, each compared
  -- with its right-hand neighbour. Null means we never computed one -- a fetch
  -- that failed, a format sharp could not read -- which is NOT "no match", and
  -- the function below skips nulls rather than treating them as zero.
  photo_hash        bit(64),

  -- Where the device said it was. Null when the household declined location,
  -- which is their right and not a fraud signal.
  latitude          double precision,
  longitude         double precision,

  created_at        timestamptz not null default now(),

  -- One row per round. Re-running the hasher must not double-count a photo as
  -- its own duplicate.
  constraint submission_photos_round_unique unique (round_id)
);

-- No btree index can accelerate a Hamming-distance search, so this only narrows
-- the scan to rows that have a hash at all.
create index if not exists submission_photos_hash_idx
  on public.submission_photos (photo_hash) where photo_hash is not null;

create index if not exists submission_photos_geo_idx
  on public.submission_photos (latitude, longitude) where latitude is not null;

create index if not exists submission_photos_submission_idx
  on public.submission_photos (submission_id);

-- Written only by the API using the service role; never by a client.
alter table public.submission_photos enable row level security;

-- ------------------------------------------------------------------ helper --
-- Metres between two lat/lng pairs. Plain haversine rather than the
-- earthdistance extension, so this migration has no extension prerequisite to
-- fail on.
create or replace function public.metres_between(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
)
returns double precision
language sql
immutable
parallel safe
as $$
  select 6371000 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

-- ------------------------------------------------------------- the lookup --
-- Everything that resembles one round's photo, by either signal.
--
-- The thresholds are parameters rather than constants because they belong to
-- the ACTIVITY VERSION, not to this function -- see getDuplicatePolicy in
-- @repo/shared. A future activity with different tolerances passes its own.
create or replace function public.find_duplicate_photos(
  p_round_id   uuid,
  p_max_bits   int default 5,
  p_max_metres double precision default 25
)
returns table (
  round_id        uuid,
  submission_id   uuid,
  event_id        uuid,
  user_id         uuid,
  user_name       text,
  account_id      varchar(15),
  photo_url       text,
  created_at      timestamptz,
  hash_distance   int,
  metres_apart    double precision,
  same_household  boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me public.submission_photos%rowtype;
begin
  select * into me from public.submission_photos where submission_photos.round_id = p_round_id;
  if not found then
    return;  -- nothing hashed for this round yet; not an error
  end if;

  return query
  select
    s.round_id,
    s.submission_id,
    s.event_id,
    s.user_id,
    u.name,
    s.account_id,
    s.photo_url,
    s.created_at,
    -- Null rather than a large number when either side lacks a hash: "we did
    -- not look" must not render as "looked, and it differs".
    case
      when me.photo_hash is null or s.photo_hash is null then null
      else bit_count(me.photo_hash # s.photo_hash)::int
    end,
    case
      when me.latitude is null or s.latitude is null then null
      else public.metres_between(me.latitude, me.longitude, s.latitude, s.longitude)
    end,
    -- The same household re-photographing its own tree is a different problem
    -- from two households claiming one tree. The reviewer needs to tell them
    -- apart, so this says which it is rather than leaving them to work it out.
    (s.account_id = me.account_id)
  from public.submission_photos s
  join public.users u on u.id = s.user_id
  where s.round_id <> p_round_id
    and (
      (me.photo_hash is not null and s.photo_hash is not null
        and bit_count(me.photo_hash # s.photo_hash) <= p_max_bits)
      or
      (me.latitude is not null and s.latitude is not null
        and public.metres_between(me.latitude, me.longitude, s.latitude, s.longitude) <= p_max_metres)
    )
  -- Closest first on whichever signal fired. Nulls last so a pure-GPS match
  -- does not outrank an exact image match.
  order by 9 asc nulls last, 10 asc nulls last
  limit 20;
end;
$$;

revoke all on function public.find_duplicate_photos(uuid, int, double precision) from public;
grant execute on function public.find_duplicate_photos(uuid, int, double precision) to authenticated;

-- ------------------------------------------------------------------ notes --
-- This scans submission_photos once per call: fine at review-queue scale, not
-- at municipal scale. When it stops being fine the fix is to bucket hashes by
-- 16-bit prefix and coordinates by geohash cell and compare within a bucket --
-- not to drop the check.
--
--   select count(*) filter (where photo_hash is not null) as hashed,
--          count(*) filter (where photo_hash is null)     as not_hashed
--   from public.submission_photos;
