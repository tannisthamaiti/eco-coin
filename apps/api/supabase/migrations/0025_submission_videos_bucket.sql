-- Eco-Coin -- a storage bucket for the 30-second submission videos.
--
-- The photo bucket takes images only, up to 10 MB, which is right for photos
-- and would silently refuse every video. A separate bucket keeps that limit
-- tight for photos instead of loosening it for everything.
--
-- 50 MB is headroom, not the expected size. The app records at 480p with no
-- sound, which puts thirty seconds at a few megabytes. The ceiling is there for
-- a phone that ignores the requested quality.
--
-- Public read, like the photo bucket, so the reviewer's screen can play a video
-- by URL without minting a signed link each time. Uploads still need a one-shot
-- URL signed by the API.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'submission-videos',
  'submission-videos',
  true,
  52428800,
  array['video/mp4', 'video/quicktime', 'video/3gpp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
