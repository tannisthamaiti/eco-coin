import { db } from "../../../db/index.js";
import { sql } from "drizzle-orm";
import type { RoundEvidence, RoundRef } from "../check.js";

/**
 * Earlier submissions that could show the same thing as this one.
 *
 * Three ways in, because each catches what the others cannot:
 *
 *   same claim   earlier rounds of this tree or this report. They SHOULD match;
 *                one that does not may be a different tree photographed.
 *   same image   a near-identical perceptual hash, from anywhere. The same
 *                picture re-sent, whoever sent it.
 *   same place   anything from the same activity submitted within the
 *                policy's distance, photo or video. A new photo of someone
 *                else's tree.
 */
export type Candidate = RoundRef & {
  submissionId: string;
  accountId: string;
  userName: string | null;
  /** An earlier round of the same claim. */
  sameClaim: boolean;
  sameHousehold: boolean;
  metresApart: number | null;
  /** Differing bits out of 64, when both photos were hashed. */
  hashDistance: number | null;
};

type HashRow = {
  round_id: string;
  submission_id: string;
  user_name: string | null;
  account_id: string;
  photo_url: string;
  created_at: string;
  hash_distance: number | null;
  metres_apart: number | null;
  same_household: boolean;
};

type NearRow = {
  round_id: string;
  submission_id: string;
  account_id: string;
  user_name: string | null;
  submitted_at: string | null;
  status: string | null;
  photo_url: string | null;
  video_url: string | null;
  latitude: number;
  longitude: number;
  metres_apart: number;
};

function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

function httpUrl(value: string | null): string | null {
  return value && value.startsWith("http") ? value : null;
}

export async function findCandidates(
  evidence: RoundEvidence,
  opts: { maxBits: number; maxMetres: number; limit: number; ownRounds?: number },
): Promise<Candidate[]> {
  const found = new Map<string, Candidate>();

  // Same claim, newest first. Rejected rounds are left out: comparing against
  // a photo an officer already refused would only repeat that decision.
  //
  // ownRounds limits how many. Zero for an activity whose rounds are each a new
  // thing, such as a disposal: its earlier rounds are not expected to match, so
  // comparing with them would only produce noise. A near-identical image from
  // an earlier round is still found by the image search below.
  const ownRounds = opts.ownRounds ?? 2;
  let ownAdded = 0;
  for (const r of [...evidence.earlierRounds].reverse()) {
    if (ownAdded >= ownRounds) break;
    if (r.status === "REJECTED") continue;
    ownAdded++;
    found.set(r.roundId, {
      ...r,
      submissionId: evidence.submissionId,
      accountId: evidence.accountId,
      userName: null,
      sameClaim: true,
      sameHousehold: true,
      metresApart:
        evidence.latitude !== null && evidence.longitude !== null && r.latitude !== null && r.longitude !== null
          ? metresBetween(evidence.latitude, evidence.longitude, r.latitude, r.longitude)
          : null,
      hashDistance: null,
    });
  }

  // Same image. Uses the indexed lookup from migrations 0014 and 0017, with the
  // place half switched off (0 metres); place is searched below across videos too.
  if (evidence.hashed && opts.maxBits >= 0) {
    const rows = (await db.execute(sql`
      select * from public.find_duplicate_photos(
        ${evidence.roundId}::uuid, ${opts.maxBits}::int, 0::double precision)
    `)) as unknown as HashRow[];

    for (const row of rows) {
      if (row.hash_distance === null || row.hash_distance > opts.maxBits) continue;
      const existing = found.get(row.round_id);
      if (existing) {
        existing.hashDistance = row.hash_distance;
        continue;
      }
      found.set(row.round_id, {
        roundId: row.round_id,
        submittedAt: row.created_at,
        status: null,
        photoUrl: httpUrl(row.photo_url),
        videoUrl: null,
        latitude: null,
        longitude: null,
        submissionId: row.submission_id,
        accountId: row.account_id,
        userName: row.user_name,
        sameClaim: row.submission_id === evidence.submissionId,
        sameHousehold: row.same_household,
        metresApart: row.metres_apart,
        hashDistance: row.hash_distance,
      });
    }
  }

  // Same place, across photo and video rounds of every claim OF THE SAME
  // ACTIVITY. Measured on a live claim: a household's waste disposal photo,
  // taken at the same spot minutes before its tree video, was put beside the
  // tree as a lookalike. Different activities at one address are normal, not
  // suspicious. A re-used image across activities is still caught by the image
  // search above. A bounding box narrows the rows before the exact distance.
  if (opts.maxMetres > 0 && evidence.latitude !== null && evidence.longitude !== null) {
    const dLat = (opts.maxMetres / 111_000) * 1.2;
    const dLng = dLat / Math.max(0.2, Math.cos((evidence.latitude * Math.PI) / 180));
    const lat = evidence.latitude;
    const lng = evidence.longitude;

    const rows = (await db.execute(sql`
      with rounds as (
        select s.id as submission_id, p.account_id, u.name as user_name, r
          from public.event_submissions s
          join public.event_participations p on p.id = s.participation_id
          join public.events e on e.id = p.event_id
          join public.activity_versions v on v.id = e.activity_version_id
          join public.activity_types t on t.id = v.activity_type_id
          left join public.users u on u.id = p.user_id
          cross join lateral jsonb_array_elements(s.history) r
         where s.id <> ${evidence.submissionId}::uuid
           and t.type_identifier = ${evidence.typeIdentifier}
           and r->'data'->>'latitude'  ~ '^-?[0-9]+(\\.[0-9]+)?$'
           and r->'data'->>'longitude' ~ '^-?[0-9]+(\\.[0-9]+)?$'
           and coalesce(r->>'status', '') <> 'REJECTED'
      )
      select submission_id, account_id, user_name,
             r->>'id' as round_id, r->>'submittedAt' as submitted_at, r->>'status' as status,
             r->'data'->>'photoUrl' as photo_url, r->'data'->>'videoUrl' as video_url,
             (r->'data'->>'latitude')::double precision  as latitude,
             (r->'data'->>'longitude')::double precision as longitude,
             public.metres_between(${lat}::double precision, ${lng}::double precision,
               (r->'data'->>'latitude')::double precision, (r->'data'->>'longitude')::double precision) as metres_apart
        from rounds
       where (r->'data'->>'latitude')::double precision  between ${lat - dLat} and ${lat + dLat}
         and (r->'data'->>'longitude')::double precision between ${lng - dLng} and ${lng + dLng}
       order by metres_apart asc
       limit ${opts.limit * 3}
    `)) as unknown as NearRow[];

    for (const row of rows) {
      if (row.metres_apart > opts.maxMetres || row.round_id === evidence.roundId) continue;
      const existing = found.get(row.round_id);
      if (existing) {
        existing.metresApart ??= row.metres_apart;
        continue;
      }
      found.set(row.round_id, {
        roundId: row.round_id,
        submittedAt: row.submitted_at,
        status: row.status,
        photoUrl: httpUrl(row.photo_url),
        videoUrl: httpUrl(row.video_url),
        latitude: row.latitude,
        longitude: row.longitude,
        submissionId: row.submission_id,
        accountId: row.account_id,
        userName: row.user_name,
        sameClaim: false,
        sameHousehold: row.account_id === evidence.accountId,
        metresApart: row.metres_apart,
        hashDistance: null,
      });
    }
  }

  const all = [...found.values()].filter((c) => c.roundId !== evidence.roundId);
  const nullsLast = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity);
  // Up to two earlier rounds of the claim, then the closest others by image,
  // then by place. Kept separate so a long claim history cannot crowd out the
  // one comparison with another household that matters most.
  const own = all.filter((c) => c.sameClaim).slice(0, 2);
  const others = all
    .filter((c) => !c.sameClaim)
    .sort((a, b) => nullsLast(a.hashDistance, b.hashDistance) || nullsLast(a.metresApart, b.metresApart))
    .slice(0, opts.limit);
  return [...own, ...others];
}

/**
 * What earlier checks stored about candidate rounds: the identification and the
 * video frames. Read rather than recomputed, so comparing against a round never
 * spends Pl@ntNet quota or decodes its video again.
 */
export async function storedEvidenceFor(roundIds: string[]): Promise<
  Map<string, { frameUrls: string[]; labels: { name: string; scientificName: string | null; score: number }[] }>
> {
  const out = new Map<string, { frameUrls: string[]; labels: any[] }>();
  if (roundIds.length === 0) return out;

  const rows = (await db.execute(sql`
    select round_id::text as round_id, check_id, data
      from public.verification_findings
     where check_id in ('media.video', 'vision.identify')
       and round_id = any(${`{${roundIds.join(",")}}`}::uuid[])
  `)) as unknown as { round_id: string; check_id: string; data: any }[];

  for (const row of rows) {
    const entry = out.get(row.round_id) ?? { frameUrls: [], labels: [] };
    if (row.check_id === "media.video" && Array.isArray(row.data?.frameUrls)) entry.frameUrls = row.data.frameUrls;
    if (row.check_id === "vision.identify" && Array.isArray(row.data?.labels)) entry.labels = row.data.labels;
    out.set(row.round_id, entry);
  }
  return out;
}
