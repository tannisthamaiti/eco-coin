import { test } from "node:test";
import assert from "node:assert/strict";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { presignPut } from "../src/sign.ts";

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
