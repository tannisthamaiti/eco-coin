import { checkMlSignature, mlSecretsFromEnv, signMlRequest } from "./verifier.mlsign.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const body = JSON.stringify({ kinds: ["recitation"], max: 1 });
const now = 1_795_000_000;

test("a body signed with a live secret passes; a changed body, wrong secret or old time does not", () => {
  const h = signMlRequest(A, body, now);
  expect(checkMlSignature(h, body, [B, A], now)).toBeNull();
  expect(checkMlSignature(h, body + " ", [A], now)).toMatch(/does not match/);
  expect(checkMlSignature(h, body, [B], now)).toMatch(/does not match/);
  expect(checkMlSignature(h, body, [A], now + 301)).toMatch(/300 s/);
  expect(checkMlSignature(`Bearer ${A}`, body, [A], now)).toMatch(/malformed/);
  expect(checkMlSignature(undefined, body, [A], now)).toMatch(/malformed/);
  expect(checkMlSignature(h, body, ["short"], now)).toMatch(/No worker secret/);
});

test("ML_WORKER_SECRETS wins; RECITATION_WORKER_SECRET is the fallback", () => {
  expect(mlSecretsFromEnv({ ML_WORKER_SECRETS: `${A}, ${B}`, RECITATION_WORKER_SECRET: "x" } as any)).toEqual([A, B]);
  expect(mlSecretsFromEnv({ RECITATION_WORKER_SECRET: A } as any)).toEqual([A]);
  expect(mlSecretsFromEnv({} as any)).toEqual([]);
});
