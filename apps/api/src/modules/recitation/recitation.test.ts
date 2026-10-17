// R2 settings so the video helper hands out clip URLs; nothing is sent anywhere,
// storage is swapped for an in-memory store below.
process.env.R2_ACCOUNT_ID = "test";
process.env.R2_ACCESS_KEY_ID = "test";
process.env.R2_SECRET_ACCESS_KEY = "test";
process.env.R2_VIDEO_BUCKET = "test-bucket";
process.env.R2_PUBLIC_BASE_URL = "https://videos.example.org";

import type { RecitationIndexRow } from "./recitation.index.js";
import { MemoryRecitationStore, setRecitationStore } from "./recitation.store.js";
import {
  claimForWorker, finishFromWorker, getRecitation, myRecitations, recitationQueue,
  reviewRecitation, setRecitationDeps, startRecitation, submitRecitation,
} from "./services/recitation.service.js";

let store: MemoryRecitationStore;
let clock: Date;
let rows: RecitationIndexRow[];

beforeEach(() => {
  store = new MemoryRecitationStore();
  setRecitationStore(store);
  clock = new Date("2026-10-17T10:00:00Z");
  rows = [];
  setRecitationDeps({ now: () => clock, index: async (r) => { rows.push(r); } });
});

const later = (min: number) => { clock = new Date(clock.getTime() + min * 60_000); };
const clipsFor = (user: string, stanzas: { id: string }[]) => ({
  clips: stanzas.map((s) => ({ stanza: s.id, key: `videos/${user}/2026-10-17/${s.id}.mp4` })),
});
const passAll = (stanzas: { id: string }[]) => ({
  outcome: "passed" as const,
  results: stanzas.map((s) => ({ stanza: s.id, outcome: "pass" as const, score: -1, decoyMax: -3, detail: "ok" })),
});

async function submitted(user = "u1") {
  const a = await startRecitation(user);
  await submitRecitation(user, a.id, clipsFor(user, a.stanzas));
  return a;
}

describe("recitation on R2", () => {
  test("start gives 8 stanzas, and the same open attempt again until it is finished", async () => {
    const a = await startRecitation("u1");
    expect(a.status).toBe("recording");
    expect(a.stanzas).toHaveLength(8);
    expect((await startRecitation("u1")).id).toBe(a.id);
    expect([...store.files.keys()]).toEqual([`attempts/u1/${a.id}.json`]);
  });

  test("full path: submit, worker claims and passes, officer approves, reward recorded once", async () => {
    const a = await submitted();
    expect((await getRecitation("u1", a.id)).status).toBe("queued");

    const job = await claimForWorker();
    expect(job).toMatchObject({ id: a.id, tries: 1 });
    expect(job!.clips[0]!.url).toMatch(/^https:\/\/videos\.example\.org\/videos\/u1\//);
    expect((await getRecitation("u1", a.id)).status).toBe("processing");
    expect(await claimForWorker()).toBeNull(); // nothing else waiting, and this one is held

    expect(await finishFromWorker(a.id, passAll(a.stanzas))).toEqual({ status: "passed" });
    const queue = await recitationQueue();
    expect(queue.map((q) => q.id)).toEqual([a.id]);
    expect(queue[0]!.clipUrls[a.stanzas[0]!.id]).toMatch(/videos\.example\.org/);

    const done = await reviewRecitation("admin1", a.id, { decision: "APPROVED" });
    expect(done.status).toBe("approved");
    expect(JSON.parse(store.files.get(`rewards/${a.id}.json`)!)).toMatchObject({ userId: "u1", amount: 52, status: "due" });
    await expect(reviewRecitation("admin2", a.id, { decision: "APPROVED" })).rejects.toMatchObject({ statusCode: 409 });
    expect(await recitationQueue()).toEqual([]);

    // A finished attempt lets the user start a new one.
    expect((await startRecitation("u1")).id).not.toBe(a.id);
    expect((await myRecitations("u1")).length).toBe(2);
  });

  test("a second submit, a wrong set of clips, or someone else's video is refused", async () => {
    const a = await startRecitation("u1");
    await expect(submitRecitation("u1", a.id, { clips: clipsFor("u1", a.stanzas).clips.slice(1) })).rejects.toMatchObject({ statusCode: 400 });
    await expect(submitRecitation("u1", a.id, clipsFor("u2", a.stanzas))).rejects.toMatchObject({ statusCode: 403 });
    await submitRecitation("u1", a.id, clipsFor("u1", a.stanzas));
    await expect(submitRecitation("u1", a.id, clipsFor("u1", a.stanzas))).rejects.toMatchObject({ statusCode: 409 });
    await expect(getRecitation("u2", a.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("a worker that goes quiet loses the claim; a late answer is refused; after 3 tries it goes to an officer", async () => {
    const a = await submitted();
    expect((await claimForWorker())!.tries).toBe(1);
    later(31); // past the 30-minute claim timeout
    expect((await getRecitation("u1", a.id)).status).toBe("queued");
    await expect(finishFromWorker(a.id, passAll(a.stanzas))).rejects.toMatchObject({ statusCode: 409 });

    expect((await claimForWorker())!.tries).toBe(2);
    expect(await finishFromWorker(a.id, { outcome: "retry", results: [], error: "download failed" })).toEqual({ status: "queued" });
    expect((await claimForWorker())!.tries).toBe(3); // a released claim need not wait for the timeout
    expect(await finishFromWorker(a.id, { outcome: "retry", results: [], error: "download failed" })).toEqual({ status: "review" });

    expect((await getRecitation("u1", a.id)).status).toBe("review");
    expect(await claimForWorker()).toBeNull();
    expect((await recitationQueue()).map((q) => q.id)).toEqual([a.id]);
  });

  test("oldest submission is handed out first, one attempt per claim", async () => {
    const first = await submitted("u1");
    later(1);
    const second = await submitted("u2");
    expect((await claimForWorker())!.id).toBe(first.id);
    expect((await claimForWorker())!.id).toBe(second.id);
    expect(await claimForWorker()).toBeNull();
  });

  test("the index gets the machine outcome, never the officer's decision", async () => {
    const a = await submitted();
    await claimForWorker();
    await finishFromWorker(a.id, { ...passAll(a.stanzas), outcome: "failed" });
    await reviewRecitation("admin1", a.id, { decision: "REJECTED", reason: "Not the right piece" });
    expect(rows.map((r) => r.status)).toEqual(["queued", "processing", "failed"]);
    expect(rows[2]).toMatchObject({ userId: "u1", attemptId: a.id, score: 1, resultKey: `results/u1/${a.id}.json` });
    expect((await getRecitation("u1", a.id))).toMatchObject({ status: "rejected", reason: "Not the right piece" });
  });
});
