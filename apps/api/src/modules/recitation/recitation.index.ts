import type { RecitationStatus } from "@repo/shared";

/**
 * One row per recitation attempt in the verifier's Supabase index table
 * (public.verifier_index, template "recitation"), so attempts can be listed and
 * counted with SQL or DuckDB without listing R2. R2 is the record: writes here
 * are best-effort, and the table only holds the machine check's outcome
 * (checking / PASS / FAIL / UNCERTAIN), never the officer's decision.
 *
 * Off unless VERIFIER_INDEX_SUPABASE_URL and VERIFIER_INDEX_SUPABASE_KEY (the
 * service-role key) are set, the same settings the verifier uses.
 */
export interface RecitationIndexRow {
  userId: string;
  attemptId: string;
  status: RecitationStatus;
  score: number | null;
  submittedAt: string;
  checkedAt: string | null;
  resultKey: string | null;
}

const MACHINE: Partial<Record<RecitationStatus, string>> = {
  queued: "checking", processing: "checking", passed: "PASS", failed: "FAIL", review: "UNCERTAIN",
};

export type RecitationIndex = (row: RecitationIndexRow) => Promise<void>;

export function recitationIndexFromEnv(): RecitationIndex {
  const url = process.env.VERIFIER_INDEX_SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.VERIFIER_INDEX_SUPABASE_KEY;
  if (!url || !key) return async () => {};
  return async (r) => {
    const status = MACHINE[r.status];
    if (!status) return; // decisions stay in R2 only
    const res = await fetch(`${url}/rest/v1/verifier_index?on_conflict=key`, {
      method: "POST",
      headers: {
        apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        key: `recitation/${r.userId}/${r.attemptId}`,
        template: "recitation", version: "v1", user_id: r.userId,
        participation_id: r.attemptId, seq_num: 1, event_id: "paani-baawni", option_id: "recitation",
        status, score: r.score, submitted_at: r.submittedAt, checked_at: r.checkedAt, verdict_key: r.resultKey,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!res.ok) throw new Error(`index write failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  };
}
