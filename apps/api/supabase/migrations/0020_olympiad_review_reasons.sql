-- Eco-Coin -- let the reason list cover more than trees.
--
-- 0017 fixed the reason vocabulary to a closed list, which is the right call:
-- free text cannot be counted or learned from. But the list it fixed was
-- entirely about trees, and there is now a second activity whose submissions
-- are registration screenshots.
--
-- An officer refusing one had 'NOT_A_TREE' or 'OTHER' to choose from. They
-- would pick the nearest, and the stored reason would then describe something
-- that never happened -- which is worse than no reason at all, because counts
-- built on it look valid.
--
-- Widening a CHECK constraint accepts strictly more values, so nothing already
-- stored can violate it and no existing rejection changes meaning.

alter table public.submission_photos
  drop constraint if exists submission_photos_review_reason_check;

alter table public.submission_photos
  add constraint submission_photos_review_reason_check
  check (review_reason is null or review_reason in (
    -- Tree plantation
    'NOT_A_TREE',      -- the photo is not of a plant at all
    'WRONG_TREE',      -- a tree, but not the one this token is for
    'DEAD_OR_DYING',   -- the tree is there and not alive
    'WRONG_LOCATION',  -- coordinates do not match the claim
    -- Green Olympiad
    'NOT_A_REGISTRATION',       -- the image is not a registration confirmation
    'REGISTRATION_UNREADABLE',  -- it is one, but the details cannot be read
    'DETAILS_MISMATCH',         -- name or school does not match the participant
    -- Either activity
    'PHOTO_UNCLEAR',   -- too dark, blurred or close to judge
    'DUPLICATE',       -- already submitted, by this household or another
    'OTHER'            -- with a note; keep this rare
  ));

comment on column public.submission_photos.review_reason is
  'Why a round was refused. Closed list on purpose: free text cannot be counted '
  'or learned from, and the reason cannot be recovered after the fact. Which '
  'values are offered depends on the activity -- see REVIEW_REASONS_BY_ACTIVITY.';

-- ------------------------------------------------------------------ notes --
-- Which refusals are common, per activity:
--   select t.type_identifier, sp.review_reason, count(*)
--   from public.submission_photos sp
--   join public.event_participations p on p.id = sp.participation_id
--   join public.events e             on e.id = p.event_id
--   join public.activity_versions v  on v.id = e.activity_version_id
--   join public.activity_types t     on t.id = v.activity_type_id
--   where sp.review_status = 'REJECTED'
--   group by 1, 2 order by 3 desc;
--
-- Anything stored outside the list (there should be nothing):
--   select distinct review_reason from public.submission_photos
--   where review_reason is not null;
