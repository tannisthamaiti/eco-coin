import { test } from "node:test";
import assert from "node:assert/strict";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { presign, presignPut } from "../src/sign.ts";

// The Worker's hand-rolled SigV4 must match the AWS SDK's presigned URL exactly.
test("presignPut matches the AWS SDK", async () => {
  const now = new Date("2026-11-26T19:00:00.000Z");
  const p = {
    accountId: "0123456789abcdef0123456789abcdef", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
    bucket: "barterwater-videos", key: "verifier/videos/demo/2026-11-26/up_0123456789abcdef01234567.mp4",
    contentType: "video/mp4", expiresIn: 3600, now,
  };
  const client = new S3Client({
    region: "auto", endpoint: `https://${p.accountId}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId: p.accessKeyId, secretAccessKey: p.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const sdk = await getSignedUrl(client, new PutObjectCommand({ Bucket: p.bucket, Key: p.key, ContentType: p.contentType }),
    { expiresIn: 3600, signingDate: now, signableHeaders: new Set(["content-type"]) });
  const mine = await presignPut(p);
  const norm = (u: string) => { const x = new URL(u); x.searchParams.sort(); return x.toString(); };
  assert.equal(norm(mine), norm(sdk));
});

test("presign GET and bucket list match the AWS SDK", async () => {
  const { GetObjectCommand, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const now = new Date("2026-11-26T19:00:00.000Z");
  const keys = { accountId: "0123456789abcdef0123456789abcdef", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
  const client = new S3Client({
    region: "auto", endpoint: `https://${keys.accountId}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const norm = (u: string) => { const x = new URL(u); x.searchParams.sort(); return x.toString(); };
  const key = "verifier/uploads/up_0123456789abcdef01234567.json";
  const sdkGet = await getSignedUrl(client, new GetObjectCommand({ Bucket: "barterwater-videos", Key: key }), { expiresIn: 300, signingDate: now });
  const myGet = await presign({ ...keys, method: "GET", bucket: "barterwater-videos", key, query: [["x-id", "GetObject"]], expiresIn: 300, now });
  assert.equal(norm(myGet), norm(sdkGet));
  const sdkList = await getSignedUrl(client, new ListObjectsV2Command({ Bucket: "barterwater-videos", Prefix: "verifier/uploads/", MaxKeys: 1 }), { expiresIn: 300, signingDate: now });
  const q = new URL(sdkList).searchParams;
  const extra: [string, string][] = [...q.entries()].filter(([k]) => !k.startsWith("X-Amz-"));
  const myList = await presign({ ...keys, method: "GET", bucket: "barterwater-videos", key: "", query: extra, expiresIn: 300, now });
  assert.equal(norm(myList), norm(sdkList));
});
