import { BENEFITS } from "../../../../packages/shared/src/benefits";
import { getRewardModel } from "../../../../packages/shared/src/activities/reward-model";
import type { ToolSpec } from "../llm";
import { apiGet, compact } from "./ecocoin-api";
import { loadHelpPages, searchHelp } from "./help-pages";

export type ToolContext = { token?: string };

export type Tool = {
  spec: ToolSpec;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolSpec => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

const ACTIVITIES = ["TREE_PLANTATION", "GREEN_OLYMPIAD", "WASTE_DISPOSAL"] as const;
const ACTIVITY_NAMES: Record<string, string> = {
  TREE_PLANTATION: "Tree plantation",
  GREEN_OLYMPIAD: "Green Olympiad",
  WASTE_DISPOSAL: "Waste disposal",
};

/** Every tool below only reads. None of them can approve, credit or mint. */
export const TOOLS: Record<string, Tool> = {
  search_help: {
    spec: fn("search_help", "Search the app's help pages. Returns the best matching pages in full.", {
      query: { type: "string", description: "What the person wants to do, in a few words" },
    }, ["query"]),
    async run(args) {
      const hits = searchHelp(String(args.query ?? "")).slice(0, 2);
      if (!hits.length) return { pages: [], topics: loadHelpPages().map((p) => p.title) };
      return { pages: hits.map((p) => ({ page: p.name, title: p.title, text: p.text.slice(0, 5000) })) };
    },
  },

  reward_rules: {
    spec: fn("reward_rules", "The fixed rules for what each activity gives, and what active trees entitle a household to."),
    async run() {
      return {
        activities: ACTIVITIES.map((id) => {
          const m = getRewardModel(id);
          return {
            activity: ACTIVITY_NAMES[id],
            gives: m.tokens
              ? "1 token per tree. A token is not money and cannot be spent; it stays active while the tree is photographed on time, lapses if not, and ends if the tree dies."
              : m.currency
                ? "Rainbow Currency, paid once when the submission passes its checks. It does not lapse."
                : "nothing",
          };
        }),
        amounts: "How much Rainbow Currency an event pays is set by the organiser for each event. Use event_rewards for the real numbers.",
        benefits_per_active_tree: BENEFITS.map((b) => ({
          benefit: b.label,
          rule: b.kind === "PER_TOKEN" ? `${b.perToken} ${b.unit} per active tree` : `${b.unit ? `${b.unit} ` : ""}when ${b.threshold} trees are active`.trim(),
          where: b.place || "everywhere",
          available_now: b.live,
        })),
      };
    },
  },

  event_rewards: {
    spec: fn("event_rewards", "Open events and the rewards each one pays, as set by its organiser. Needs the person to be signed in."),
    async run(_args, ctx) {
      const list = await apiGet("/activities/events/public?limit=10", ctx.token);
      if (!list.ok) return list;
      const events: any[] = Array.isArray(list.body?.data) ? list.body.data : [];
      const details = await Promise.all(events.slice(0, 5).map((e) => apiGet(`/activities/events/public/${encodeURIComponent(e.id)}`, ctx.token)));
      return {
        events: events.slice(0, 5).map((e, i) => {
          const d = details[i];
          const rewards = d?.ok ? d.body?.data?.creationData?.rewards ?? null : null;
          const model = getRewardModel(e.activityTypeIdentifier);
          return {
            title: e.title,
            activity: ACTIVITY_NAMES[e.activityTypeIdentifier] ?? e.activityTypeIdentifier,
            ends: e.endDate,
            pays_currency: model.currency,
            gives_tree_tokens: model.tokens,
            rewards_set_by_organiser: compact(rewards),
          };
        }),
        more: Math.max(0, events.length - 5),
      };
    },
  },

  my_balance: {
    spec: fn("my_balance", "The signed-in person's wallet balance."),
    async run(_a, ctx) {
      const r = await apiGet("/wallets/me/balance", ctx.token);
      return r.ok ? compact(r.body?.data ?? r.body) : r;
    },
  },

  my_transactions: {
    spec: fn("my_transactions", "The signed-in person's latest wallet transactions."),
    async run(_a, ctx) {
      const r = await apiGet("/wallets/me/transactions?limit=10", ctx.token);
      return r.ok ? compact(r.body?.data ?? r.body) : r;
    },
  },

  my_trees: {
    spec: fn("my_trees", "The signed-in household's tree tokens: how many are active, lapsed or dead, and what they earn."),
    async run(_a, ctx) {
      const r = await apiGet("/activities/tokens/my", ctx.token);
      return r.ok ? compact(r.body?.data ?? r.body) : r;
    },
  },

  my_submissions: {
    spec: fn("my_submissions", "The signed-in person's events and the state of each photo/video submission (PENDING = still being checked, APPROVED, REJECTED) with any check notes."),
    async run(_a, ctx) {
      const r = await apiGet("/activities/participations/my?limit=5", ctx.token);
      if (!r.ok) return r;
      const parts: any[] = Array.isArray(r.body?.data) ? r.body.data : [];
      const subs = await Promise.all(parts.slice(0, 5).map((p) =>
        apiGet(`/activities/participations/my/${encodeURIComponent(p.participationId)}/submissions`, ctx.token)));
      return {
        events: parts.slice(0, 5).map((p, i) => {
          const s = subs[i];
          const threads: any[] = s?.ok && Array.isArray(s.body?.data) ? s.body.data : [];
          return {
            event: p.eventTitle,
            activity: ACTIVITY_NAMES[p.activityTypeIdentifier] ?? p.activityTypeIdentifier,
            joined: p.joinedAt,
            submissions: s && !s.ok ? s.note : threads.slice(0, 10).map((t) => ({
              name: t.name,
              status: t.status,
              rounds: (Array.isArray(t.history) ? t.history : []).slice(-3).map((h: any) => ({
                sent: h.submittedAt,
                status: h.status,
                checks: compact(h.verifierResponse),
              })),
            })),
          };
        }),
      };
    },
  },
};

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<unknown> {
  const tool = TOOLS[name];
  if (!tool) return { error: `No tool called ${name}` };
  let args: Record<string, unknown> = {};
  try { args = rawArgs ? JSON.parse(rawArgs) : {}; } catch { args = {}; }
  try {
    return await tool.run(args, ctx);
  } catch {
    return { error: "This lookup failed. Answer from what you already know, and say you could not check." };
  }
}
