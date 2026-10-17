import postgres from "postgres";

/**
 * A small index of verifier results in Postgres (Supabase), for queries the app
 * or a dashboard needs: a participation's submissions, an event's results by
 * status, recent checks. R2 stays the source of truth: writes here are
 * best-effort, and scripts/rebuild-verifier-index.ts refills the table from R2.
 * Table: supabase/migrations/0029_verifier_index.sql.
 */
export interface IndexRow {
  key: string;
  template: string;
  version: string;
  userId: string;
  participationId: string;
  seqNum: number;
  eventId: string;
  optionId: string;
  status: "checking" | "PASS" | "FAIL" | "UNCERTAIN";
  score?: number | null;
  submittedAt: string;
  checkedAt?: string | null;
  verdictKey?: string | null;
}

export interface VerifierIndex {
  upsert(row: IndexRow): Promise<void>;
}

export class NoopVerifierIndex implements VerifierIndex {
  async upsert() {}
}

export class MemoryVerifierIndex implements VerifierIndex {
  rows = new Map<string, IndexRow>();
  async upsert(row: IndexRow) {
    this.rows.set(row.key, { ...this.rows.get(row.key), ...row });
  }
}

export class PostgresVerifierIndex implements VerifierIndex {
  constructor(private sql: postgres.Sql) {}

  async upsert(r: IndexRow) {
    await this.sql`
      insert into public.verifier_index
        (key, template, version, user_id, participation_id, seq_num, event_id, option_id,
         status, score, submitted_at, checked_at, verdict_key)
      values (${r.key}, ${r.template}, ${r.version}, ${r.userId}, ${r.participationId}, ${r.seqNum},
              ${r.eventId}, ${r.optionId}, ${r.status}, ${r.score ?? null}, ${r.submittedAt},
              ${r.checkedAt ?? null}, ${r.verdictKey ?? null})
      on conflict (key) do update set
        status      = excluded.status,
        score       = coalesce(excluded.score, verifier_index.score),
        checked_at  = coalesce(excluded.checked_at, verifier_index.checked_at),
        verdict_key = coalesce(excluded.verdict_key, verifier_index.verdict_key),
        updated_at  = now()`;
  }
}

/**
 * Supabase over its REST API (PostgREST) with the service-role key: plain
 * HTTPS, no database password and no connection pool, which suits serverless
 * hosts. The service role bypasses row-level security; the table has RLS on
 * with no policies, so no client key can read or write it.
 */
export class SupabaseRestVerifierIndex implements VerifierIndex {
  constructor(private url: string, private key: string, private fetchImpl: typeof fetch = fetch) {}

  async upsert(r: IndexRow) {
    const res = await this.fetchImpl(`${this.url.replace(/\/+$/, "")}/rest/v1/verifier_index?on_conflict=key`, {
      method: "POST",
      headers: {
        apikey: this.key,
        Authorization: `Bearer ${this.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        key: r.key, template: r.template, version: r.version, user_id: r.userId,
        participation_id: r.participationId, seq_num: r.seqNum, event_id: r.eventId, option_id: r.optionId,
        status: r.status, score: r.score ?? null, submitted_at: r.submittedAt,
        checked_at: r.checkedAt ?? null, verdict_key: r.verdictKey ?? null, updated_at: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Supabase answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

let cached: VerifierIndex | undefined;

/**
 * Which index to write to:
 *   VERIFIER_INDEX_SUPABASE_URL + VERIFIER_INDEX_SUPABASE_KEY   Supabase REST (preferred)
 *   VERIFIER_INDEX_DATABASE_URL                                 direct Postgres (pooler: prepare off)
 *   neither                                                     off
 * Dedicated names on purpose: the API's own SUPABASE_URL / DATABASE_URL may
 * point at a different project, and the index must never land there by accident.
 */
export function verifierIndexFromEnv(): VerifierIndex {
  if (cached) return cached;
  const e = process.env;
  if (e.VERIFIER_INDEX_SUPABASE_URL && e.VERIFIER_INDEX_SUPABASE_KEY) {
    cached = new SupabaseRestVerifierIndex(e.VERIFIER_INDEX_SUPABASE_URL, e.VERIFIER_INDEX_SUPABASE_KEY);
  } else if (e.VERIFIER_INDEX_DATABASE_URL) {
    cached = new PostgresVerifierIndex(postgres(e.VERIFIER_INDEX_DATABASE_URL, { prepare: false, max: 2, idle_timeout: 20 }));
  } else {
    cached = new NoopVerifierIndex();
  }
  return cached;
}

export function indexKind(index: VerifierIndex): "supabase" | "postgres" | "off" {
  return index instanceof SupabaseRestVerifierIndex ? "supabase" : index instanceof PostgresVerifierIndex ? "postgres" : "off";
}
