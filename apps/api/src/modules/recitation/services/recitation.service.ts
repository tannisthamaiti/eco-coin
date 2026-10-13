import crypto from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  RECITATION_SAMPLE_SIZE,
  RECITATION_STANZAS,
  type RecitationAttemptDto,
  type RecitationClipResult,
  type RecitationStatus,
  type ReviewRecitationDto,
  type SubmitRecitationDto,
  type WorkerJobDto,
  type WorkerResultDto,
} from "@repo/shared";
import { db } from "../../../db/index.js";
import { ApiError } from "../../../utils/api-response.js";
import { userProfiles } from "../../user/schema/profile.schema.js";
import { transactions } from "../../wallet/schema/wallet.schema.js";
import { publicVideoUrl, r2Video } from "../../upload/video-storage.js";
import { recitationAttempts } from "../schema/recitation.schema.js";

type Attempt = typeof recitationAttempts.$inferSelect;

/** Statuses in which a user already has an attempt going; they get that one back instead of a new sample. */
const OPEN: RecitationStatus[] = ['recording', 'queued', 'processing', 'passed', 'review'];

/** What an officer may decide on. A failed attempt can still be approved by a person who listened. */
const DECIDABLE: RecitationStatus[] = ['passed', 'review', 'failed'];

const STANZA_BY_ID = new Map(RECITATION_STANZAS.map((s) => [s.id, s]));

export const recitationReward = (): number => {
  const n = Number(process.env.RECITATION_REWARD ?? 52);
  return Number.isInteger(n) && n > 0 ? n : 52;
};

/** A random sample, in random order. crypto, not Math.random, so the order cannot be predicted. */
function sampleStanzas(n: number): string[] {
  const ids = RECITATION_STANZAS.map((s) => s.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids.slice(0, Math.min(n, ids.length));
}

function toDto(a: Attempt): RecitationAttemptDto {
  return {
    id: a.id,
    status: a.status as RecitationStatus,
    stanzas: a.stanzas.map((id) => ({ id, lines: STANZA_BY_ID.get(id)?.lines ?? [] })),
    clips: a.clips,
    results: a.results as RecitationClipResult[],
    reason: a.reason,
    reward: recitationReward(),
    createdAt: a.createdAt.toISOString(),
    submittedAt: a.submittedAt?.toISOString() ?? null,
    checkedAt: a.checkedAt?.toISOString() ?? null,
    decidedAt: a.decidedAt?.toISOString() ?? null,
  };
}

async function ownProfile(userId: string) {
  const [profile] = await db
    .select({ accountId: userProfiles.accountId })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  if (!profile) throw new ApiError(400, "Create a profile first");
  return profile;
}

async function ownAttempt(userId: string, id: string): Promise<Attempt> {
  const [a] = await db
    .select()
    .from(recitationAttempts)
    .where(and(eq(recitationAttempts.id, id), eq(recitationAttempts.userId, userId)));
  if (!a) throw new ApiError(404, "Recitation not found");
  return a;
}

export async function startRecitation(userId: string): Promise<RecitationAttemptDto> {
  const { accountId } = await ownProfile(userId);

  const [open] = await db
    .select()
    .from(recitationAttempts)
    .where(and(eq(recitationAttempts.userId, userId), inArray(recitationAttempts.status, OPEN)))
    .orderBy(desc(recitationAttempts.createdAt))
    .limit(1);
  if (open) return toDto(open);

  const [created] = await db
    .insert(recitationAttempts)
    .values({ userId, accountId, stanzas: sampleStanzas(RECITATION_SAMPLE_SIZE) })
    .returning();
  return toDto(created!);
}

export async function submitRecitation(userId: string, id: string, data: SubmitRecitationDto): Promise<RecitationAttemptDto> {
  const attempt = await ownAttempt(userId, id);
  if (attempt.status !== 'recording') {
    throw new ApiError(409, "This recitation was already sent.");
  }

  // Exactly one clip for each stanza that was asked for, nothing else.
  const asked = new Set(attempt.stanzas);
  const given = data.clips.map((c) => c.stanza);
  if (given.length !== asked.size || new Set(given).size !== given.length || given.some((s) => !asked.has(s))) {
    throw new ApiError(400, "Record every stanza you were given, once each, before sending.");
  }
  // Only videos this user uploaded through /upload/video, the same rule the upload route enforces.
  const prefix = `videos/${userId}/`;
  if (data.clips.some((c) => !c.key.startsWith(prefix) || c.key.includes(".."))) {
    throw new ApiError(403, "One of these videos does not belong to you.");
  }

  const [updated] = await db
    .update(recitationAttempts)
    .set({ clips: data.clips, status: 'queued', submittedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(recitationAttempts.id, id), eq(recitationAttempts.status, 'recording')))
    .returning();
  if (!updated) throw new ApiError(409, "This recitation was already sent.");
  return toDto(updated);
}

export async function myRecitations(userId: string): Promise<RecitationAttemptDto[]> {
  const rows = await db
    .select()
    .from(recitationAttempts)
    .where(eq(recitationAttempts.userId, userId))
    .orderBy(desc(recitationAttempts.createdAt))
    .limit(10);
  return rows.map(toDto);
}

export async function getRecitation(userId: string, id: string): Promise<RecitationAttemptDto> {
  return toDto(await ownAttempt(userId, id));
}

/** For officers: attempts waiting on a person, oldest first, with playable clip links. */
export async function recitationQueue(statuses: RecitationStatus[] = ['passed', 'review']) {
  const rows = await db
    .select()
    .from(recitationAttempts)
    .where(inArray(recitationAttempts.status, statuses))
    .orderBy(recitationAttempts.submittedAt)
    .limit(100);
  const r2 = r2Video();
  return rows.map((a) => ({
    ...toDto(a),
    accountId: a.accountId,
    clipUrls: Object.fromEntries(a.clips.map((c) => [c.stanza, r2 ? publicVideoUrl(r2, c.key) : null])),
  }));
}

// ---------- the background worker (apps/recitation-worker) ----------
//
// The worker never touches the database or storage credentials: it asks the API
// for the next job and posts the result back. Whatever the database becomes, only
// this module has to follow it.

const MAX_TRIES = Number(process.env.RECITATION_MAX_TRIES ?? 3);
const CLAIM_TIMEOUT_MIN = Number(process.env.RECITATION_CLAIM_TIMEOUT_MIN ?? 30);

/**
 * Hands out the oldest queued attempt, or one whose worker went quiet for longer
 * than the claim timeout (a crashed worker loses nothing). An attempt claimed
 * more than MAX_TRIES times goes to an officer instead of round again.
 */
export async function claimForWorker(): Promise<WorkerJobDto | null> {
  const r2 = r2Video();
  if (!r2) throw new ApiError(503, "Video storage is not set up, so clips cannot be handed out.");

  for (let guard = 0; guard < 20; guard++) {
    const rows = await db.execute(sql`
      update public.recitation_attempts
         set status = 'processing', claimed_at = now(), tries = tries + 1, updated_at = now()
       where id = (
         select id from public.recitation_attempts
          where status = 'queued'
             or (status = 'processing' and claimed_at < now() - make_interval(mins => ${CLAIM_TIMEOUT_MIN}))
          order by submitted_at nulls last
          limit 1
          for update skip locked)
      returning id, clips, tries`);
    const row = rows[0] as { id: string; clips: { stanza: string; key: string }[]; tries: number } | undefined;
    if (!row) return null;

    if (row.tries > MAX_TRIES) {
      await db
        .update(recitationAttempts)
        .set({
          status: 'review',
          lastError: `The checker gave up after ${MAX_TRIES} tries`,
          claimedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(recitationAttempts.id, row.id));
      continue;
    }
    return {
      id: row.id,
      tries: row.tries,
      clips: row.clips.map((c) => ({ stanza: c.stanza, url: publicVideoUrl(r2, c.key) })),
    };
  }
  return null;
}

export async function finishFromWorker(id: string, data: WorkerResultDto): Promise<{ status: RecitationStatus }> {
  const [attempt] = await db.select().from(recitationAttempts).where(eq(recitationAttempts.id, id));
  if (!attempt) throw new ApiError(404, "Recitation not found");

  const status: RecitationStatus =
    data.outcome === 'retry' ? (attempt.tries < MAX_TRIES ? 'queued' : 'review') : data.outcome;

  // Only the claim the worker holds can be finished; a late answer for an
  // attempt that timed out and was handed to someone else is ignored.
  const [updated] = await db
    .update(recitationAttempts)
    .set({
      status,
      results: data.results,
      lastError: data.error ?? null,
      checkedAt: new Date(),
      claimedAt: null,
      updatedAt: new Date(),
    })
    .where(and(eq(recitationAttempts.id, id), eq(recitationAttempts.status, 'processing')))
    .returning({ status: recitationAttempts.status });
  if (!updated) throw new ApiError(409, "This attempt is not being checked any more.");
  return { status: updated.status as RecitationStatus };
}

export async function reviewRecitation(adminId: string, id: string, data: ReviewRecitationDto): Promise<RecitationAttemptDto> {
  return db.transaction(async (tx) => {
    // Lock the row so two officers deciding at once cannot both credit.
    const locked = await tx.execute(sql`select id from public.recitation_attempts where id = ${id} for update`);
    if (locked.length === 0) throw new ApiError(404, "Recitation not found");

    const [attempt] = await tx.select().from(recitationAttempts).where(eq(recitationAttempts.id, id));
    if (!attempt) throw new ApiError(404, "Recitation not found");
    if (!DECIDABLE.includes(attempt.status as RecitationStatus)) {
      throw new ApiError(409, `This recitation is ${attempt.status} and cannot be decided now.`);
    }

    const [updated] = await tx
      .update(recitationAttempts)
      .set({
        status: data.decision === 'APPROVED' ? 'approved' : 'rejected',
        reason: data.reason ?? null,
        decidedBy: adminId,
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(recitationAttempts.id, id))
      .returning();

    if (data.decision === 'APPROVED') {
      const amount = recitationReward();
      console.log(`[Recitation] admin ${adminId} granting ${amount} to ${attempt.accountId} for attempt ${id}`);
      try {
        // Keyed on the attempt: the unique index on (reference_id, reference_type)
        // means approving the same attempt twice cannot pay twice.
        await tx.insert(transactions).values({
          accountId: attempt.accountId,
          userId: attempt.userId,
          createdByAdminId: adminId,
          amount,
          type: 'CREDIT',
          status: 'PENDING',
          referenceId: id,
          referenceType: 'RECITATION_REWARD',
          metadata: { stanzas: attempt.stanzas, results: attempt.results },
        });

        const { wallets } = await import('../../wallet/schema/wallet.schema.js');
        const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, attempt.userId));
        if (!wallet) {
          console.warn(`[Recitation] No wallet for user ${attempt.userId}, reward remains PENDING.`);
        } else {
          const { blockchainService } = await import('../../wallet/services/blockchain.service.js');
          const txHash = await blockchainService.mintEcoCoin(wallet.address, amount);
          await tx.update(transactions)
            .set({ status: 'COMPLETED', privyTxHash: txHash })
            .where(and(eq(transactions.referenceId, id), eq(transactions.referenceType, 'RECITATION_REWARD')));
        }
      } catch (error: any) {
        // Drizzle puts the postgres SQLSTATE on .cause (see reviewActivityRound).
        const sqlState = error?.code ?? error?.cause?.code;
        if (sqlState === '23505') {
          console.log(`[Recitation] attempt ${id} already rewarded; not minting again`);
        } else {
          throw error;
        }
      }
    }
    return toDto(updated!);
  });
}
