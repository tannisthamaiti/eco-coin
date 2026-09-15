import sharp from "sharp";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  CHECKS,
  getCheckDefinition,
  getCheckPolicy,
  policyProblems,
  type Finding,
  type PolicyEntry,
  type RoundCheckReport,
} from "@repo/shared";
import type { CheckContext, CheckImplementation, CheckResult, RoundEvidence, RoundRef } from "./check.js";
import { analyseVideo, type VideoAnalysis } from "./media/video.js";
import { prepareRoundVideo } from "./media/prepare-video.js";
import { fetchPhoto } from "../activity/services/photo-hash.service.js";
import { videoCheck } from "./checks/video.check.js";
import { identifyCheck } from "./checks/identify.check.js";
import { similarityCheck } from "./checks/similarity.check.js";
import { growthCheck } from "./checks/growth.check.js";
import { photoDateCheck } from "./checks/photo-date.check.js";

/**
 * Runs the published checks for a round and keeps what they found.
 *
 * One runner for every activity. It reads the activity's policy from
 * @repo/shared, runs each check in order and stores each finding, so the
 * officer sees the answer that existed when they decided, not a recomputation.
 */
const IMPLEMENTATIONS = new Map<string, CheckImplementation>(
  [videoCheck, identifyCheck, similarityCheck, growthCheck, photoDateCheck].map((c) => [c.id, c]),
);

// Refuse to start on an unsound policy. A policy that lets a model block a
// household, or names a check with no code behind it, fails here at deploy
// time rather than during a household's submission.
{
  const problems = [
    ...policyProblems(),
    ...Object.keys(CHECKS)
      .filter((id) => !IMPLEMENTATIONS.has(id))
      .map((id) => `published check "${id}" has no implementation`),
    ...[...IMPLEMENTATIONS.keys()]
      .filter((id) => !getCheckDefinition(id))
      .map((id) => `implementation "${id}" is not published in CHECKS`),
  ];
  if (problems.length > 0) {
    throw new Error(`[verification] the check policies are unsound:\n  ${problems.join("\n  ")}`);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function httpUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("http") ? value : null;
}

function toRef(round: any): RoundRef {
  const data = round?.data ?? {};
  return {
    roundId: String(round?.id),
    submittedAt: round?.submittedAt ?? null,
    status: round?.status ?? null,
    photoUrl: httpUrl(data.photoUrl),
    videoUrl: httpUrl(data.videoUrl),
    latitude: num(data.latitude),
    longitude: num(data.longitude),
  };
}

/**
 * A round lives inside event_submissions.history, a jsonb array, so it is found
 * by containment rather than by a column. Read straight from the history, the
 * evidence is available the moment a round is stored, photo or video alike.
 */
async function loadRound(roundId: string): Promise<RoundEvidence | null> {
  const rows = (await db.execute(sql`
    select s.id as submission_id, s.participation_id, p.account_id, p.event_id,
           t.type_identifier, v.version, s.history,
           exists (select 1 from public.submission_photos sp where sp.round_id = ${roundId}::uuid) as photo_recorded,
           exists (select 1 from public.submission_photos sp where sp.round_id = ${roundId}::uuid and sp.photo_hash is not null) as hashed
      from public.event_submissions s
      join public.event_participations p on p.id = s.participation_id
      join public.events e on e.id = p.event_id
      join public.activity_versions v on v.id = e.activity_version_id
      join public.activity_types t on t.id = v.activity_type_id
     where s.history @> ${JSON.stringify([{ id: roundId }])}::jsonb
     limit 1
  `)) as unknown as any[];

  const row = rows[0];
  if (!row) return null;

  const history: any[] = Array.isArray(row.history) ? row.history : [];
  const index = history.findIndex((r) => r?.id === roundId);
  if (index === -1) return null;

  return {
    ...toRef(history[index]),
    submissionId: row.submission_id,
    participationId: row.participation_id,
    accountId: row.account_id,
    eventId: row.event_id,
    typeIdentifier: row.type_identifier,
    version: row.version,
    photoRecorded: Boolean(row.photo_recorded),
    hashed: Boolean(row.hashed),
    photoSource: typeof history[index]?.data?.photoSource === "string" ? history[index].data.photoSource : null,
    photoTakenAt: typeof history[index]?.data?.photoTakenAt === "string" ? history[index].data.photoTakenAt : null,
    earlierRounds: history.slice(0, index).map(toRef),
  };
}

function pickEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  return Array.from({ length: max }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / max)]!);
}

function frameUrlsOf(result: CheckResult | null | undefined): string[] {
  const urls = result?.data?.frameUrls;
  return Array.isArray(urls) ? (urls as string[]) : [];
}

function makeContext(
  evidence: RoundEvidence,
  policy: PolicyEntry[],
  results: Map<string, CheckResult>,
): CheckContext {
  const frameCount = Number(policy.find((p) => p.check === "media.video")?.params?.frames ?? 4);
  let videoRun: Promise<VideoAnalysis | null> | null = null;
  const imageRuns = new Map<number, Promise<Buffer[]>>();

  const video = () =>
    (videoRun ??= evidence.videoUrl ? analyseVideo(evidence.videoUrl, frameCount) : Promise.resolve(null));

  const loadImages = async (max: number): Promise<Buffer[]> => {
    const raw: Buffer[] = [];
    if (evidence.photoUrl) {
      const photo = await fetchPhoto(evidence.photoUrl);
      if (photo) raw.push(photo);
    }
    if (raw.length === 0 && evidence.videoUrl) {
      // Frames already saved by the video check are small JPEGs; fetching them
      // is far cheaper than downloading and decoding the video again.
      const saved = frameUrlsOf(results.get("media.video"));
      if (saved.length > 0) {
        for (const url of pickEvenly(saved, max)) {
          const frame = await fetchPhoto(url);
          if (frame) raw.push(frame);
        }
      } else {
        const analysed = await video();
        if (analysed) raw.push(...analysed.frames);
      }
    }
    return Promise.all(
      pickEvenly(raw, max).map((bytes) =>
        sharp(bytes).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(),
      ),
    );
  };

  const images = (max: number) => {
    let run = imageRuns.get(max);
    if (!run) {
      run = loadImages(max);
      imageRuns.set(max, run);
    }
    return run;
  };

  return { video, images, resultOf: (id) => results.get(id) ?? null };
}

type StoredRow = {
  check_id: string;
  check_version: string;
  outcome: Finding["outcome"];
  score: number | null;
  detail: string;
  data: Record<string, unknown> | null;
};

async function readStored(roundId: string): Promise<StoredRow[]> {
  return (await db.execute(sql`
    select check_id, check_version, outcome, score, detail, data
      from public.verification_findings
     where round_id = ${roundId}::uuid
  `)) as unknown as StoredRow[];
}

async function save(evidence: RoundEvidence, entry: PolicyEntry, version: string, result: CheckResult) {
  await db.execute(sql`
    insert into public.verification_findings
      (round_id, submission_id, check_id, check_version, outcome, on_fail, score, detail, data)
    values (${evidence.roundId}::uuid, ${evidence.submissionId}::uuid, ${entry.check}, ${version},
            ${result.outcome}, ${entry.onFail}, ${result.score}, ${result.detail},
            ${JSON.stringify(result.data ?? {})}::jsonb)
    on conflict (round_id, check_id, check_version) do update
      set outcome = excluded.outcome, on_fail = excluded.on_fail, score = excluded.score,
          detail = excluded.detail, data = excluded.data, updated_at = now()
  `);
}

function reportEntry(entry: PolicyEntry, finding: Finding | null): RoundCheckReport["checks"][number] {
  const def = getCheckDefinition(entry.check)!;
  return {
    checkId: def.id,
    checkVersion: def.version,
    label: def.label,
    description: def.description,
    onFail: entry.onFail,
    finding,
  };
}

/**
 * pass and fail are final for a check version and are read back, not run
 * again. skipped and error are run again, because what stopped them (a photo
 * still hashing, a network failure, a key not yet set) may have gone away.
 */
async function runChecks(roundId: string): Promise<RoundCheckReport> {
  if (!UUID.test(roundId)) return { recorded: false, checks: [] };
  const evidence = await loadRound(roundId);
  if (!evidence) return { recorded: false, checks: [] };

  const policy = getCheckPolicy(evidence.typeIdentifier, evidence.version);
  const storedRows = await readStored(roundId);

  // Cut the video to its allowed length before anything measures it, but only
  // for a round whose video check has not reached an answer: a round already
  // checked keeps the file its findings were made on.
  const videoEntry = policy.find((p) => p.check === "media.video");
  const videoDef = videoEntry ? getCheckDefinition(videoEntry.check) : undefined;
  const videoDecided = storedRows.some(
    (r) => r.check_id === videoDef?.id && r.check_version === videoDef?.version && (r.outcome === "pass" || r.outcome === "fail"),
  );
  if (videoEntry && evidence.videoUrl && !videoDecided) {
    await prepareRoundVideo(
      evidence,
      Number(videoEntry.params?.seconds ?? 30),
      Number(videoEntry.params?.toleranceSeconds ?? 2),
    );
  }

  const results = new Map<string, CheckResult>();
  const context = makeContext(evidence, policy, results);
  const checks: RoundCheckReport["checks"] = [];

  // One at a time, in policy order: later checks read what earlier ones found.
  for (const entry of policy) {
    const def = getCheckDefinition(entry.check)!;
    const prior = storedRows.find((r) => r.check_id === def.id && r.check_version === def.version);

    let result: CheckResult;
    if (prior && (prior.outcome === "pass" || prior.outcome === "fail")) {
      result = { outcome: prior.outcome, score: prior.score, detail: prior.detail, data: prior.data ?? {} };
    } else {
      try {
        result = await IMPLEMENTATIONS.get(def.id)!.run(evidence, entry.params ?? {}, context);
      } catch (err) {
        console.error(`[verification] ${def.id} failed on round ${roundId}:`, (err as Error).message);
        result = {
          outcome: "error",
          score: null,
          detail: "The check could not run, so nothing is known from it.",
          data: { message: (err as Error).message },
        };
      }
      await save(evidence, entry, def.version, result);
    }

    results.set(def.id, result);
    checks.push(reportEntry(entry, { checkId: def.id, checkVersion: def.version, ...result }));
  }

  return { recorded: true, checks };
}

/**
 * Runs in progress, by round. The reviewer's screen polls while checks are
 * running, and the background run after a submission may still be going when
 * an officer opens the thread. Without this each poll would start another run
 * and pay for the same model calls again.
 */
const inFlight = new Map<string, Promise<RoundCheckReport>>();

/** Every check in the round's policy, with its finding. */
export function checkRound(roundId: string): Promise<RoundCheckReport> {
  const running = inFlight.get(roundId);
  if (running) return running;

  const run = runChecks(roundId).finally(() => inFlight.delete(roundId));
  // Marked as handled here: a caller that stops waiting (see checkRoundWithin)
  // must not turn a later failure into an unhandled rejection that stops the API.
  run.catch(() => undefined);
  inFlight.set(roundId, run);
  return run;
}

/**
 * What is stored so far, without running anything. A check with no final
 * answer yet comes back as null, so the screen shows it as still running
 * rather than as passed.
 */
async function storedReport(roundId: string): Promise<RoundCheckReport> {
  if (!UUID.test(roundId)) return { recorded: false, checks: [] };
  const evidence = await loadRound(roundId);
  if (!evidence) return { recorded: false, checks: [] };

  const rows = await readStored(roundId);
  const checks = getCheckPolicy(evidence.typeIdentifier, evidence.version).map((entry) => {
    const def = getCheckDefinition(entry.check)!;
    const row = rows.find((r) => r.check_id === def.id && r.check_version === def.version);
    const final = row && (row.outcome === "pass" || row.outcome === "fail");
    return reportEntry(
      entry,
      final
        ? { checkId: def.id, checkVersion: def.version, outcome: row.outcome, score: row.score, detail: row.detail, data: row.data ?? {} }
        : null,
    );
  });
  return { recorded: true, running: true, checks };
}

/**
 * For the reviewer's screen. Measured on the first live run, a round with two
 * model comparisons took over a minute when Cerebras was slow, far longer than
 * a phone should wait on one request. So the screen gets the full report if the
 * checks finish within `ms`, otherwise what is stored so far marked as running,
 * while the run carries on and stores its findings for the next poll.
 */
export async function checkRoundWithin(roundId: string, ms: number): Promise<RoundCheckReport> {
  const run = checkRound(roundId);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const first = await Promise.race([run, timedOut]);
  clearTimeout(timer);
  return first ?? storedReport(roundId);
}

/** For after a submission: never throws, never holds up the household. */
export function checkRoundInBackground(roundId: string): void {
  checkRound(roundId)
    .then((report) => {
      const summary = report.checks.map((c) => `${c.checkId}=${c.finding?.outcome}`).join(" ");
      console.log(`[verification] round ${roundId}: ${summary || "no checks for this activity"}`);
    })
    .catch((err) => console.error(`[verification] round ${roundId} could not be checked:`, (err as Error).message));
}

/**
 * The findings an approval was made under, current versions only, to be kept
 * with the decision. This is the record that lets a token be traced to the
 * published checks and their versions.
 */
export async function findingsForApproval(roundId: string) {
  try {
    const rows = await readStored(roundId);
    return rows
      .filter((r) => getCheckDefinition(r.check_id)?.version === r.check_version)
      .sort((a, b) => a.check_id.localeCompare(b.check_id))
      .map((r) => ({ checkId: r.check_id, checkVersion: r.check_version, outcome: r.outcome, score: r.score, detail: r.detail }));
  } catch (err) {
    console.warn(`[verification] could not read findings for round ${roundId}:`, (err as Error).message);
    return [];
  }
}
