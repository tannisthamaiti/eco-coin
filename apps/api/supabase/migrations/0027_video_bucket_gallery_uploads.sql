-- Eco-Coin -- room in the video bucket for a video chosen from the phone.
--
-- A household may now pick a video from the gallery instead of recording in the
-- app. A phone films at full quality, about 17 Mbps at 1080p, so a one-minute
-- clip is well over the old 50 MB ceiling and would be refused before the
-- server could cut it to 30 seconds.
--
-- 200 MB covers about a minute and a half of 1080p. The server keeps only the
-- first 30 seconds, re-encoded at 1 Mbps, and every check reads that copy.
--
-- NOT ENOUGH ON ITS OWN. The Supabase project also caps every upload. It was
-- 50 MB when this was applied, and a 68.7 MB test upload was refused with 413
-- "Payload too large" even with this bucket limit in place. The project limit
-- was raised to 200 MB in the dashboard (Storage > Settings) the same day, and
-- MAX_UPLOAD_MB in TreePlantationV0_1_SubmissionForm.tsx matches it. A project
-- created from these migrations needs that dashboard setting too; it is not in
-- the database.

update storage.buckets
   set file_size_limit = 209715200
 where id = 'submission-videos';
