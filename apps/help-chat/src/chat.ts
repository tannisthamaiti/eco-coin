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

/** How a turn ended, for the private log and the report. Not sent to the person. */
export type Outcome = "answered" | "in_app" | "no_answer" | "fallback";

const MAX_TOOL_ROUNDS = 3;

const LANGS: Record<string, string> = { hi: "Hindi", en: "English", bn: "Bengali" };

// The help page has no sign-in, so it cannot see anyone's own account or
// uploads: these say where in the Eco-coin app to look instead.
export const IN_APP_REPLY: Record<"account" | "status", { en: string; hi: string }> = {
  account: {
    en: "I can't see your account from this help page. In the Eco-coin app, open the **Wallet** tab: the card shows your balance, **Transactions** lists what you received and sent, and **My trees** shows your trees. The **Benefits** screen shows what your trees give you.",
    hi: "इस मदद पेज से मैं आपका खाता नहीं देख सकता। Eco-coin ऐप में **Wallet** टैब खोलें: कार्ड पर आपका बैलेंस है, **Transactions** में आपको मिला और भेजा पैसा है, और **My trees** में आपके पेड़ हैं। **Benefits** स्क्रीन पर दिखता है कि आपके पेड़ों से आपको क्या मिलता है।",
  },
  status: {
    en: "I can't see your uploads from this help page. In the Eco-coin app, open the **Activity** tab, tap your event, then **View my submissions** to see each upload and whether it is still being checked.",
    hi: "इस मदद पेज से मैं आपके अपलोड नहीं देख सकता। Eco-coin ऐप में **Activity** टैब खोलें, अपने इवेंट पर टैप करें, फिर **View my submissions** दबाएँ। वहाँ हर अपलोड और उसकी जाँच की स्थिति दिखेगी।",
  },
};

// Asking the chat for "a report" means the admin Help chat report, which the
// chat cannot make: say where it is, the same way every time.
const REPORT_ASK = /\b(generate|make|create|download|produce|build|export)\s+(a\s+|the\s+|my\s+|this\s+)?(help\s*chat\s+)?reports?\b|\b(a|the|this|that|my|our|weekly|monthly|daily|chat)\s+reports?\b(?!\s+(a|an|the|this|that|it|him|her|them|someone|fake|abuse|problem|issue|bug)\b)|\breports\b|^\s*(help\s*chat\s+)?reports?\s*[?.!]*\s*$|रिपोर्ट/i;
export const REPORT_REPLY = {
  en: "I can't make reports in this chat. **Admins** can: log in to the Verifier Trial web app as an admin; **Help chat report** is at the top of the dashboard, just under “Logged in as”. Choose the dates and tap **Generate report**. It shows what people asked, with a summary in **English** and **हिन्दी**, and **Download (.md)** saves it. Participants and the mobile app cannot make reports.",
  hi: "मैं इस चैट में रिपोर्ट नहीं बना सकता। यह काम **एडमिन** कर सकते हैं: Verifier Trial वेब ऐप में एडमिन के रूप में लॉग इन करें; **Help chat report** डैशबोर्ड में सबसे ऊपर, “Logged in as” के ठीक नीचे है। तारीखें चुनें और **Generate report** दबाएँ। इसमें दिखता है कि लोगों ने क्या पूछा, और सारांश **English** और **हिन्दी** दोनों में होता है। **Download (.md)** से रिपोर्ट सेव होती है। प्रतिभागी और मोबाइल ऐप रिपोर्ट नहीं बना सकते।",
};

/** The reply language: the picker's choice first, else Hindi when the question is in Devanagari. */
const wantsHindi = (lang: string | undefined, question: string) => lang === "hi" || (!lang && /[ऀ-ॿ]/.test(question));

export async function chat(input: ChatInput, llm: Llm = cerebras): Promise<ChatOutput> {
  return (await chatTurn(input, llm)).out;
}

export async function chatTurn(input: ChatInput, llm: Llm = cerebras): Promise<{ out: ChatOutput; outcome: Outcome }> {
  const history = input.messages.slice(-10).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
  const question = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  if (REPORT_ASK.test(question)) {
    return { out: finish(REPORT_REPLY[wantsHindi(input.lang, question) ? "hi" : "en"], "general", [], []), outcome: "answered" };
  }
  const { helper } = await route(question, input.screen, llm);
  // Without a token, account and status have nothing true to say about this
  // person: a fixed reply, so no model can invent a balance or an upload's state.
  if (!input.token && (helper === "account" || helper === "status")) {
    return { out: finish(IN_APP_REPLY[helper][wantsHindi(input.lang, question) ? "hi" : "en"], helper, [], []), outcome: "in_app" };
  }
  const setup = HELPER_SETUP[helper];
  const tools = setup.tools.map((n) => TOOLS[n]!.spec);
  const lang = input.lang && LANGS[input.lang] ? `\nReply in ${LANGS[input.lang]}.` : "\nReply in the language the person writes in.";
  const signedIn = input.token ? "\nThe person is signed in." : "\nThe person is not signed in.";
  const screen = input.screen ? `\nThey are on the app screen: ${input.screen.slice(0, 80)}.` : "";

  const messages: ChatMessage[] = [{ role: "system", content: setup.prompt + lang + signedIn + screen }, ...history];
  // The picker's language wins over the language of earlier turns: said again
  // after the conversation, where the model weighs it most.
  if (input.lang && LANGS[input.lang]) {
    messages.push({ role: "system", content: `Write your answer in ${LANGS[input.lang]} only, even if earlier messages were in another language.` });
  }
  const used: string[] = [];
  let pagesRead: string[] = [];

  try {
    for (let round = 0; ; round++) {
      const last = round >= MAX_TOOL_ROUNDS;
      const reply = await llm({ messages, tools, toolChoice: last ? "none" : "auto" });
      if (!reply.tool_calls?.length || last) {
        const text = (reply.content ?? "").trim();
        return text
          ? { out: finish(text, helper, used, pagesRead), outcome: "answered" }
          : { out: finish("Sorry, I could not find an answer to that. Please ask the event organiser.", helper, used, pagesRead), outcome: "no_answer" };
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
    return { out: fallback(question, helper, used), outcome: "fallback" };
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
