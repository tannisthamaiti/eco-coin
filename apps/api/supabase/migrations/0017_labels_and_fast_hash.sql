-- Eco-Coin -- capture the labels now, and stop the duplicate search scanning.
--
-- Two unrelated things, both cheap now and expensive later.
--
-- 1. LABELS
--    An officer's rejection currently carries no structured reason, so nothing
--    records WHY a photo was refused. That cannot be backfilled: every
--    rejection during a pilot is a training example thrown away. A reason is
--    stored per round, flat and indexable, whether or not anything reads it yet.
--
-- 2. THE SEARCH
--    find_duplicate_photos compares the candidate against every hashed row.
--    Fine at review-queue scale, hopeless at municipal scale, and no btree can
--    accelerate a Hamming distance directly. Multi-index hashing fixes that
--    without approximation -- see below.
--
-- No model is trained here and no embedding is computed. The column exists so
-- that the day someone wants one, the photos are not gone.

-- --------------------------------------------------------------- labels ---
alter table public.submission_photos
  add column if not exists review_status text,
  add column if not exists review_reason text,
  add column if not exists reviewed_at   timestamptz,
  add column if not exists reviewed_by   uuid references public.users (id);

alter table public.submission_photos
  drop constraint if exists submission_photos_review_reason_check;

-- Deliberately a small, closed list. Free text cannot be learned from and
-- cannot be counted; 'OTHER' carries the note instead of widening the list
-- every time something unusual happens.
alter table public.submission_photos
  add constraint submission_photos_review_reason_check
  check (review_reason is null or review_reason in (
    'NOT_A_TREE',      -- the photo is not of a plant at all
    'WRONG_TREE',      -- a tree, but not the one this token is for
    'DEAD_OR_DYING',   -- the tree is there and not alive
    'PHOTO_UNCLEAR',   -- too dark, blurred or close to judge
    'WRONG_LOCATION',  -- coordinates do not match the claim
    'DUPLICATE',       -- already submitted, by this household or another
    'OTHER'            -- with a note; keep this rare
  ));

comment on column public.submission_photos.review_reason is
  'Why a round was refused. Closed list on purpose: free text cannot be counted '
  'or learned from, and the reason cannot be recovered after the fact.';

create index if not exists submission_photos_review_idx
  on public.submission_photos (review_status, review_reason);

-- ------------------------------------------------------------ embedding ---
-- Stored, never read yet. Computing it later means re-fetching every photo;
-- having the column costs nothing until something fills it.
create extension if not exists vector;

alter table public.submission_photos
  add column if not exists embedding vector(384),
  add column if not exists embedding_model text;

comment on column public.submission_photos.embedding is
  '384-dim image embedding. Null until something computes one. Kept alongside '
  'the model name because a vector is meaningless without knowing what produced '
  'it -- two models sharing this column would be silently incomparable.';

-- No HNSW index yet: an index on an empty column costs maintenance and buys
-- nothing. Add it when the column is populated:
--   create index on public.submission_photos
--     using hnsw (embedding vector_cosine_ops);

-- ------------------------------------------- multi-index hashing (speed) ---
-- Two 64-bit hashes within Hamming distance r must agree EXACTLY in at least
-- one band when split into b > r bands. Pigeonhole: r differing bits cannot
-- touch more than r bands, so with b = r+1 bands one is untouched.
--
-- Eight bands of eight bits therefore guarantee an exact band match for any
-- pair differing in 7 bits or fewer -- comfortably above the cutoff of 5. So
-- the scan becomes eight indexed equality probes plus a verification of the
-- few candidates, and NOTHING within the cutoff is missed. This is exact, not
-- approximate: unlike an ANN index it cannot silently drop a true match.
--
-- Generated columns rather than a trigger: they cannot drift from the hash.
alter table public.submission_photos
  add column if not exists band0 bit(8) generated always as (substring(photo_hash from  1 for 8)) stored,
  add column if not exists band1 bit(8) generated always as (substring(photo_hash from  9 for 8)) stored,
  add column if not exists band2 bit(8) generated always as (substring(photo_hash from 17 for 8)) stored,
  add column if not exists band3 bit(8) generated always as (substring(photo_hash from 25 for 8)) stored,
  add column if not exists band4 bit(8) generated always as (substring(photo_hash from 33 for 8)) stored,
  add column if not exists band5 bit(8) generated always as (substring(photo_hash from 41 for 8)) stored,
  add column if not exists band6 bit(8) generated always as (substring(photo_hash from 49 for 8)) stored,
  add column if not exists band7 bit(8) generated always as (substring(photo_hash from 57 for 8)) stored;

create index if not exists submission_photos_band0_idx on public.submission_photos (band0) where band0 is not null;
create index if not exists submission_photos_band1_idx on public.submission_photos (band1) where band1 is not null;
create index if not exists submission_photos_band2_idx on public.submission_photos (band2) where band2 is not null;
create index if not exists submission_photos_band3_idx on public.submission_photos (band3) where band3 is not null;
create index if not exists submission_photos_band4_idx on public.submission_photos (band4) where band4 is not null;
create index if not exists submission_photos_band5_idx on public.submission_photos (band5) where band5 is not null;
create index if not exists submission_photos_band6_idx on public.submission_photos (band6) where band6 is not null;
create index if not exists submission_photos_band7_idx on public.submission_photos (band7) where band7 is not null;

-- ------------------------------------------------------- the fast lookup --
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
    return;
  end if;

  return query
  with by_hash as (
    -- Eight indexed probes instead of a sequential scan. Exact: a pair within
    -- p_max_bits (<= 7) must share at least one band, so nothing is missed.
    select s.* from public.submission_photos s
    where me.photo_hash is not null
      and s.photo_hash is not null
      and s.round_id <> p_round_id
      and (s.band0 = me.band0 or s.band1 = me.band1 or s.band2 = me.band2 or s.band3 = me.band3
        or s.band4 = me.band4 or s.band5 = me.band5 or s.band6 = me.band6 or s.band7 = me.band7)
      and bit_count(me.photo_hash # s.photo_hash) <= p_max_bits
  ),
  by_geo as (
    select s.* from public.submission_photos s
    where me.latitude is not null
      and s.latitude is not null
      and s.round_id <> p_round_id
      -- A cheap bounding box first, so the trigonometry runs on a handful of
      -- rows rather than all of them. 0.00025 degrees is ~28m of latitude,
      -- comfortably wider than any sane p_max_metres, and the exact haversine
      -- below still decides.
      and s.latitude  between me.latitude  - 0.001 and me.latitude  + 0.001
      and s.longitude between me.longitude - 0.001 and me.longitude + 0.001
      and public.metres_between(me.latitude, me.longitude, s.latitude, s.longitude) <= p_max_metres
  ),
  candidates as (
    select * from by_hash union select * from by_geo
  )
  select
    c.round_id, c.submission_id, c.event_id, c.user_id, u.name, c.account_id,
    c.photo_url, c.created_at,
    case when me.photo_hash is null or c.photo_hash is null then null
         else bit_count(me.photo_hash # c.photo_hash)::int end,
    case when me.latitude is null or c.latitude is null then null
         else public.metres_between(me.latitude, me.longitude, c.latitude, c.longitude) end,
    (c.account_id = me.account_id)
  from candidates c
  join public.users u on u.id = c.user_id
  order by 9 asc nulls last, 10 asc nulls last
  limit 20;
end;
$$;

revoke all on function public.find_duplicate_photos(uuid, int, double precision) from public;
grant execute on function public.find_duplicate_photos(uuid, int, double precision) to authenticated;

-- ------------------------------------------------------------------ notes --
-- The banding is exact for p_max_bits <= 7. RAISING THE CUTOFF ABOVE 7 BREAKS
-- IT SILENTLY -- eight bands can no longer guarantee an untouched one, and
-- true matches would be missed with no error. If the cutoff ever needs to go
-- higher, add bands first.
--
-- Label counts, once there are any:
--   select review_status, review_reason, count(*)
--   from public.submission_photos group by 1, 2 order by 3 desc;
