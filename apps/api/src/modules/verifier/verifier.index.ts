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

let cached: VerifierIndex | undefined;

/**
 * Postgres when DATABASE_URL is set, otherwise a no-op. prepare:false so it
 * also works through Supabase's transaction pooler (port 6543), which serverless
 * hosts such as Vercel need.
 */
export function verifierIndexFromEnv(): VerifierIndex {
  if (cached) return cached;
  const url = process.env.VERIFIER_INDEX_DATABASE_URL || process.env.DATABASE_URL;
  cached = url ? new PostgresVerifierIndex(postgres(url, { prepare: false, max: 2, idle_timeout: 20 })) : new NoopVerifierIndex();
  return cached;
}
