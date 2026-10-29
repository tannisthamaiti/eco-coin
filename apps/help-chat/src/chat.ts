import { HELPER_SETUP, SCREEN_LINKS } from "./helpers";
import { cerebras, type ChatMessage, type Llm } from "./llm";
import { route, type Helper } from "./router";
import { runTool, TOOLS } from "./tools";
import { searchHelp } from "./tools/help-pages";

export type ChatInput = {
  messages: { role: "user" | "assistant"; content: string }[];
  screen?: string;
  lang?: string;
  token?: string;
};

export type ChatOutput = {
  reply: string;
  helper: Helper;
  tools_used: string[];
  link?: { label: string; screen: string };
};

const MAX_TOOL_ROUNDS = 3;

const LANGS: Record<string, string> = { hi: "Hindi", en: "English", bn: "Bengali" };

export async function chat(input: ChatInput, llm: Llm = cerebras): Promise<ChatOutput> {
  const history = input.messages.slice(-10).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
  const question = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  const { helper } = await route(question, input.screen, llm);
  const setup = HELPER_SETUP[helper];
  const tools = setup.tools.map((n) => TOOLS[n]!.spec);
  const lang = input.lang && LANGS[input.lang] ? `\nReply in ${LANGS[input.lang]}.` : "\nReply in the language the person writes in.";
  const signedIn = input.token ? "\nThe person is signed in." : "\nThe person is not signed in.";
  const screen = input.screen ? `\nThey are on the app screen: ${input.screen.slice(0, 80)}.` : "";

  const messages: ChatMessage[] = [{ role: "system", content: setup.prompt + lang + signedIn + screen }, ...history];
  const used: string[] = [];
  let pagesRead: string[] = [];

  try {
    for (let round = 0; ; round++) {
      const last = round >= MAX_TOOL_ROUNDS;
      const reply = await llm({ messages, tools, toolChoice: last ? "none" : "auto" });
      if (!reply.tool_calls?.length || last) {
        const text = (reply.content ?? "").trim();
        return finish(text || "Sorry, I could not find an answer to that. Please ask the event organiser.", helper, used, pagesRead);
      }
      messages.push({ role: "assistant", content: reply.content ?? null, tool_calls: reply.tool_calls });
      for (const call of reply.tool_calls) {
        const allowed = setup.tools.includes(call.function.name);
        const result = allowed
          ? await runTool(call.function.name, call.function.arguments, { token: input.token })
          : { error: "That tool is not available here." };
        if (allowed && !used.includes(call.function.name)) used.push(call.function.name);
        if (call.function.name === "search_help" && result && typeof result === "object" && "pages" in result) {
          pagesRead = ((result as { pages: { page: string }[] }).pages ?? []).map((p) => p.page);
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 8000) });
      }
    }
  } catch {
    return fallback(question, helper, used);
  }
}

function finish(reply: string, helper: Helper, used: string[], pages: string[]): ChatOutput {
  const link = SCREEN_LINKS[pages[0] ?? ""] ?? (helper !== "guide" && helper !== "general" ? SCREEN_LINKS[helper] : undefined);
  return { reply, helper, tools_used: used, ...(link ? { link } : {}) };
}

/** The LLM is down: point at the closest help page instead of failing. */
function fallback(question: string, helper: Helper, used: string[]): ChatOutput {
  const page = searchHelp(question)[0];
  const reply = page
    ? `Sorry, the help assistant is busy right now. The help page "${page.title}" covers this:\n\n${page.text.split("\n").filter((l) => !/^keywords:/i.test(l)).slice(0, 25).join("\n").trim()}`
    : "Sorry, the help assistant is busy right now. Please try again in a few minutes.";
  return finish(reply, helper, used, page ? [page.name] : []);
}
