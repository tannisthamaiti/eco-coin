import { config } from "./config";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type LlmRequest = {
  messages: ChatMessage[];
  tools?: ToolSpec[];
  toolChoice?: "auto" | "none";
  maxTokens?: number;
};

export type LlmReply = { content: string | null; tool_calls?: ToolCall[] };

/** Anything that answers a chat request. Tests pass a fake. */
export type Llm = (req: LlmRequest) => Promise<LlmReply>;

export class LlmError extends Error {}

/** Cerebras' OpenAI-compatible chat completions endpoint. */
export const cerebras: Llm = async ({ messages, tools, toolChoice, maxTokens = 700 }) => {
  if (!config.cerebrasKey) throw new LlmError("CEREBRAS_API_KEY is not set");
  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    max_completion_tokens: maxTokens,
    temperature: 0.2,
    reasoning_effort: "low",
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = toolChoice ?? "auto";
  }
  let res: Response;
  try {
    res = await fetch(`${config.cerebrasBase}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.cerebrasKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.llmTimeoutMs),
    });
  } catch (e) {
    throw new LlmError(`LLM request failed: ${(e as Error).name}`);
  }
  if (!res.ok) throw new LlmError(`LLM answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { choices?: { message?: LlmReply }[] };
  const msg = json.choices?.[0]?.message;
  if (!msg) throw new LlmError("LLM returned no message");
  return { content: msg.content ?? null, tool_calls: msg.tool_calls?.length ? msg.tool_calls : undefined };
};
