/**
 * Cerebras, for looking at images and reasoning over what the checks measured.
 *
 * Two models, because the key has access to different things:
 *
 *   text    gpt-oss-120b. A reasoning model: hidden reasoning tokens are spent
 *           before the answer and count against max_tokens. With a tight budget
 *           the call succeeds, reports finish_reason "length" and returns no
 *           content, which looks like the model saying nothing.
 *
 *   vision  qwen-3.8-27b. Measured 2026-09-12: it answers requests carrying
 *           images. gemma-4-31b appears in this key's model list but answers
 *           404 to every request, text or image, so it is not used.
 *
 * 3000 tokens leaves room for a JSON answer after any reasoning.
 */
const CEREBRAS_ENDPOINT = "https://api.cerebras.ai/v1/chat/completions";

export function cerebrasConfigured(): boolean {
  return Boolean(process.env.CEREBRAS_API_KEY);
}

export function cerebrasTextModel(): string {
  return process.env.CEREBRAS_MODEL || "gpt-oss-120b";
}

export function cerebrasVisionModel(): string {
  return process.env.CEREBRAS_VISION_MODEL || "qwen-3.8-27b";
}

export type PromptPart = { type: "text"; text: string } | { type: "image"; jpeg: Buffer };

/**
 * Asks for a JSON object and returns it parsed, with the model that answered.
 *
 * When the prompt carries an image the vision model is used, otherwise the text
 * model. Throws on anything that is not a usable answer; callers turn that into
 * an "error" finding rather than guessing.
 */
export async function cerebrasJson<T>(args: {
  system: string;
  user: string | PromptPart[];
  maxTokens?: number;
}): Promise<{ value: T; model: string }> {
  const key = process.env.CEREBRAS_API_KEY;
  if (!key) throw new Error("CEREBRAS_API_KEY is not set");

  const parts: PromptPart[] = typeof args.user === "string" ? [{ type: "text", text: args.user }] : args.user;
  const hasImage = parts.some((p) => p.type === "image");
  const model = hasImage ? cerebrasVisionModel() : cerebrasTextModel();

  const content = hasImage
    ? parts.map((p) =>
        p.type === "text"
          ? { type: "text", text: p.text }
          : { type: "image_url", image_url: { url: `data:image/jpeg;base64,${p.jpeg.toString("base64")}` } },
      )
    : parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");

  const request = JSON.stringify({
    model,
    max_tokens: args.maxTokens ?? 3000,
    temperature: 0,
    messages: [
      { role: "system", content: args.system },
      { role: "user", content },
    ],
  });

  // One retry on a gateway error. The first live run met a 504 from Cerebras's
  // upstream that did not repeat on the next call. More retries would only hold
  // a check open longer, and 30 seconds per attempt bounds a stuck call.
  let res!: Response;
  let text = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    res = await fetch(CEREBRAS_ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: request,
      signal: AbortSignal.timeout(30_000),
    });
    text = await res.text();
    if (attempt === 2 || ![502, 503, 504].includes(res.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  if (!res.ok) {
    // An HTML page rather than JSON means something in front of Cerebras
    // refused this server, not that the request itself was wrong.
    const blocked = text.trimStart().startsWith("<");
    throw new Error(
      blocked
        ? `Cerebras refused this server (${res.status})`
        : `Cerebras answered ${res.status}: ${text.slice(0, 200)}`,
    );
  }

  const body = JSON.parse(text) as {
    model?: string;
    choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  };
  const choice = body.choices?.[0];
  const answer = choice?.message?.content;
  if (!answer) {
    throw new Error(
      choice?.finish_reason === "length"
        ? "Cerebras spent its whole token budget reasoning and returned no answer"
        : "Cerebras returned no answer",
    );
  }
  return { value: parseJsonObject<T>(answer), model: body.model ?? model };
}

/** Pulls the JSON object out of an answer that may be fenced or chatty. */
export function parseJsonObject<T>(content: string): T {
  const stripped = content.replace(/```(?:json)?/gi, "");
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("the answer contained no JSON object");
  return JSON.parse(stripped.slice(start, end + 1)) as T;
}

export function clamp01(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
