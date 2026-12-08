// The Behaviour layer: make people sharper, not lazier.
//
// When a rule applies, Recon does not lead with the rule. It asks the person to
// reason about the situation first ("predict"), then compares what they said
// with the reasons behind the rule (its insights), says what they saw and what
// they missed, and only then gives the rule and who to ask.
//
// Every result goes into a per-person ledger. Next time, Recon skips what the
// person has already shown they understand and re-asks what they missed
// (retrieval practice), so the questions get shorter as people get sharper.
import type { Rule } from "./handbook.js";
import type { LLM } from "./llm.js";

export type InsightStatus = "got" | "missed" | "known" | "skipped";
export interface InsightResult {
  id: string;
  ruleId: string;
  idea: string;
  status: InsightStatus;
  quote?: string; // their words that show it (verified to be in their message)
  before?: "got" | "missed"; // what the ledger said before this check
}

export interface LedgerEntry {
  id: string;
  ruleId: string;
  idea: string;
  history: { at: string; status: "got" | "missed" }[];
  state: "never" | "missed" | "got";
}
export type Ledger = Record<string, LedgerEntry>;

/** One person's ledger, rebuilt from their past checks (oldest first). */
export function buildLedger(checks: { createdAt: string; user: string; coaching?: { insights: InsightResult[] } }[], user: string): Ledger {
  const ledger: Ledger = {};
  for (const c of [...checks].filter((c) => c.user === user).sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    for (const i of c.coaching?.insights ?? []) {
      if (i.status !== "got" && i.status !== "missed") continue;
      const e = (ledger[i.id] ??= { id: i.id, ruleId: i.ruleId, idea: i.idea, history: [], state: "never" });
      e.history.push({ at: c.createdAt, status: i.status });
      e.state = i.status;
    }
  return ledger;
}

/** What to ask about: every insight of the open rules the person hasn't already shown. */
export function planCoaching(rules: Rule[], ledger: Ledger): InsightResult[] {
  return rules.flatMap((r) =>
    r.insights.map((i): InsightResult => {
      const prev = ledger[i.id]?.state;
      return { id: i.id, ruleId: r.id, idea: i.idea, status: prev === "got" ? "known" : "missed", before: prev === "never" ? undefined : prev };
    }),
  );
}
export const toAsk = (plan: InsightResult[]) => plan.filter((i) => i.status !== "known");

const GRADE_SCHEMA = {
  type: "OBJECT",
  properties: {
    skip_requested: { type: "BOOLEAN", description: "true if the person declines to reason it through and just wants the answer" },
    insights: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          shown: { type: "BOOLEAN", description: "true only if the message itself expresses this idea, even in different words" },
          quote: { type: "STRING", description: "the exact words from the message that express it, copied verbatim; empty if not shown" },
        },
        required: ["id", "shown", "quote"],
      },
    },
  },
  required: ["skip_requested", "insights"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const SKIP = /\b(just tell me|skip( this)?|no time|don'?t quiz|just give me)\b/i;

/** Grades the person's own reasoning. The model reads; code accepts only quotes that are really theirs. */
export async function gradePrediction(llm: LLM, asked: InsightResult[], message: string): Promise<{ results: InsightResult[]; skipped: boolean }> {
  let graded: { skip_requested: boolean; insights: { id: string; shown: boolean; quote: string }[] } = { skip_requested: false, insights: [] };
  try {
    graded = await llm.json(
      "You compare a software engineer's own reasoning with a list of ideas. Be strict but fair: an idea counts if their words express it, even loosely. Hedged guesses that point the right way count. Do not credit ideas they did not express.",
      `Ideas:\n${asked.map((i) => `- ${i.id}: ${i.idea}`).join("\n")}\n\nTheir reasoning:\n${message}`,
      GRADE_SCHEMA,
    );
  } catch {
    // Can't grade: treat nothing as shown. They still get the full explanation.
  }
  const skipped = graded.skip_requested || SKIP.test(message);
  const results = asked.map((i) => {
    if (skipped) return { ...i, status: "skipped" as const };
    const g = graded.insights.find((x) => x.id === i.id);
    const real = g?.shown && g.quote && norm(message).includes(norm(g.quote));
    return real ? { ...i, status: "got" as const, quote: g!.quote } : { ...i, status: "missed" as const, quote: undefined };
  });
  return { results, skipped };
}

export const PREDICT_PROMPT = `You are Recon, Northwind's engineering assistant. A rule applies to what this person wants to do, but before telling them the rule you want them to reason it out, because that is how people get sharper.
Write a short reply (max 70 words):
- One sentence acknowledging what they want to do, warmly and without lecturing.
- Then ONE concrete, open question that puts them in the situation, so that answering it well would surface the ideas listed below. Use specifics (times, customers, who is around). Do not list the ideas, do not hint at the answer, do not mention any rule, page, person or requirement.
- If the ledger says they already understand some ideas, briefly credit that ("you already know X") and ask only about the rest.
- End by saying they can reply "just tell me" to skip.`;
