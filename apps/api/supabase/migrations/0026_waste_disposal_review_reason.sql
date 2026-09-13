-- Eco-Coin -- a refusal reason for waste disposal.
--
-- Waste disposal rounds are approved automatically when their checks pass. The
-- ones that do not pass go to an officer, and an officer refusing one needs a
-- reason that describes what actually happened. Without this they would pick
-- 'NOT_A_TREE' or 'OTHER', and the counts built on the stored reason would be
-- fiction.
--
-- Widening a CHECK constraint accepts strictly more values, so nothing already
-- stored can violate it and no existing rejection changes meaning.

alter table public.submission_photos
  drop constraint if exists submission_photos_review_reason_check;

alter table public.submission_photos
  add constraint submission_photos_review_reason_check
  check (review_reason is null or review_reason in (
    -- Tree plantation
    'NOT_A_TREE',
    'WRONG_TREE',
    'DEAD_OR_DYING',
    'WRONG_LOCATION',
    -- Green Olympiad
    'NOT_A_REGISTRATION',
    'REGISTRATION_UNREADABLE',
    'DETAILS_MISMATCH',
    -- Waste disposal
    'NOT_WASTE_DISPOSAL',       -- the photo does not show waste being disposed of
    -- Any activity
    'PHOTO_UNCLEAR',
    'DUPLICATE',
    'OTHER'
  ));
