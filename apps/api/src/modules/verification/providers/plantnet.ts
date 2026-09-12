/**
 * Pl@ntNet, the plant identification API.
 *
 * Chosen because it is run by public research institutes (CIRAD, INRAE, Inria,
 * IRD), its training data is open, and it is free for non-commercial use, which
 * fits a philanthropy-funded public good. It is still someone else's model and
 * can change under us, so the model version it reports is kept with every
 * identification.
 *
 * Several images go in one request (up to five): Pl@ntNet combines them into a
 * single identification, which is what frames from one video should get.
 */
const PLANTNET_ENDPOINT = "https://my-api.plantnet.org/v2/identify/all";

export type Identification = {
  provider: string;
  /** The provider's own model or data version, when it reports one. */
  providerVersion: string | null;
  /** False when the provider found no instance of the subject at all. */
  recognised: boolean;
  /** Best first. Score is the provider's confidence, 0 to 1. */
  labels: { name: string; scientificName: string | null; score: number }[];
  remainingToday?: number | null;
};

export function plantnetConfigured(): boolean {
  return Boolean(process.env.PLANTNET_API_KEY);
}

export async function identifyPlant(images: Buffer[]): Promise<Identification> {
  const key = process.env.PLANTNET_API_KEY;
  if (!key) throw new Error("PLANTNET_API_KEY is not set");

  const form = new FormData();
  for (const [i, image] of images.slice(0, 5).entries()) {
    form.append("images", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), `image-${i}.jpg`);
    // One organ per image. "auto" lets Pl@ntNet decide leaf, flower, bark or
    // habit, since a household photographing a sapling will not know.
    form.append("organs", "auto");
  }

  const query = new URLSearchParams({
    "include-related-images": "false",
    // Keep rejection on: "this is not a plant" is the most useful thing it says.
    "no-reject": "false",
    "nb-results": "3",
    lang: "en",
    "api-key": key,
  });

  const res = await fetch(`${PLANTNET_ENDPOINT}?${query}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(30_000),
  });

  // 404 is Pl@ntNet's answer for "no plant found", not a broken call.
  if (res.status === 404) {
    return { provider: "plantnet", providerVersion: null, recognised: false, labels: [] };
  }
  // Never include the URL in an error: the key is in its query string.
  if (!res.ok) throw new Error(`Pl@ntNet answered ${res.status}`);

  const body = (await res.json()) as {
    version?: string;
    remainingIdentificationRequests?: number;
    results?: {
      score: number;
      species?: { scientificNameWithoutAuthor?: string; commonNames?: string[] };
    }[];
  };

  const labels = (body.results ?? []).slice(0, 3).map((r) => ({
    name: r.species?.commonNames?.[0] ?? r.species?.scientificNameWithoutAuthor ?? "an unnamed species",
    scientificName: r.species?.scientificNameWithoutAuthor ?? null,
    score: r.score,
  }));

  return {
    provider: "plantnet",
    providerVersion: body.version ?? null,
    recognised: labels.length > 0,
    labels,
    remainingToday: body.remainingIdentificationRequests ?? null,
  };
}
