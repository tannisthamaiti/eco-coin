-- Eco-Coin -- verifier submissions are numbered per event.
--
-- A participation id and seqNum may be used again in another event (the R2
-- files now sit under <template>/<user>/<event>/<participation>/), so the
-- uniqueness rule must include the event. Without this, the index row for the
-- second event is refused (the submission itself still succeeds; the index is
-- best-effort and rebuilt from R2 by scripts/rebuild-verifier-index.ts).

alter table public.verifier_index
  drop constraint if exists verifier_index_submission_unique;

alter table public.verifier_index
  add constraint verifier_index_submission_unique unique (template, user_id, event_id, participation_id, seq_num);

drop index if exists public.verifier_index_participation_idx;
create index if not exists verifier_index_participation_idx
  on public.verifier_index (event_id, participation_id, seq_num);
