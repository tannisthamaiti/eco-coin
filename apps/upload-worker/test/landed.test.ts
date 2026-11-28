import assert from "node:assert/strict";
import { test } from "node:test";
import { markerFor } from "../src/index";

const now = new Date("2026-11-28T10:00:00Z");
const id = "up_0123456789abcdef01234567";

test("a new /v1/uploads video gets a classify marker", () => {
  const m = markerFor({ action: "PutObject", eventTime: "2026-11-28T09:59:58.123Z",
    object: { key: `verifier/videos/demo/2026-11-28/${id}.mp4`, size: 1234 } }, "verifier/", now);
  assert.equal(m?.key, `verifier/external/upload-checks/queue/20261128095958123-${id}.json`);
  assert.deepEqual(m?.body, { uploadId: id, key: `verifier/videos/demo/2026-11-28/${id}.mp4`, bytes: 1234, at: "2026-11-28T09:59:58.123Z" });
});

test("photos, records, deletes and other names are ignored", () => {
  assert.equal(markerFor({ action: "PutObject", object: { key: `verifier/photos/demo/x/${id}.jpg` } }, "verifier/", now), null);
  assert.equal(markerFor({ action: "PutObject", object: { key: `verifier/uploads/${id}.json` } }, "verifier/", now), null);
  assert.equal(markerFor({ action: "DeleteObject", object: { key: `verifier/videos/demo/x/${id}.mp4` } }, "verifier/", now), null);
  assert.equal(markerFor({ action: "PutObject", object: { key: "verifier/videos/u1/old-name.mp4" } }, "verifier/", now), null);
});
