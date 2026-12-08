// The Guardrails layer. The LLM reads the request; code decides what applies.
//   1. intent   - LLM turns free text into a typed Intent; a keyword pass is
//                 unioned in, so a model miss can only make Recon stricter.
//   2. rules    - pure functions match handbook rules against the Intent.
//   3. evidence - LLM proposes which requirements the user says are met; code
//                 accepts a claim only if the quote is really in their words
//                 and, for sign-off, the named person is really on call.
//   4. output   - code checks the drafted reply before anyone sees it.
import { ACTIONS, DAYS, onCallFor, type Action, type Day, type Handbook, type Rule } from "./handbook.js";
import type { LLM } from "./llm.js";

export interface Intent {
  actions: Action[];
  services: string[];
  day: Day | null;
  date: string | null; // YYYY-MM-DD if the user named one
  summary: string;
  topics: string[]; // 1-4 short key phrases of what the question is about
}

export const INTENT_SCHEMA = {
  type: "OBJECT",
  properties: {
    actions: { type: "ARRAY", items: { type: "STRING", enum: [...ACTIONS] } },
    services: { type: "ARRAY", items: { type: "STRING" }, description: "lower-case service names mentioned, e.g. billing" },
    day: { type: "STRING", enum: [...DAYS], nullable: true, description: "weekday the action would happen, if stated or implied" },
    date: { type: "STRING", nullable: true, description: "YYYY-MM-DD if a calendar date is stated" },
    summary: { type: "STRING", description: "one sentence: what the person is about to do" },
    topics: { type: "ARRAY", items: { type: "STRING" }, description: "1-4 short lower-case phrases naming the practice, process or decision the person asks about, NOT the thing being changed. 'Can I merge the dashboard fix today?' -> ['merge']. 'Who decides when the feature flag goes to 100%?' -> ['feature flag', 'rollout decision']" },
  },
  required: ["actions", "services", "day", "date", "summary", "topics"],
};

const INTENT_SYSTEM = `You classify what a software engineer at Northwind is about to do.
At Northwind, merging to main deploys to production, so "merge to main" also counts as "release".
Only report what the text says or clearly implies. Use "other" if no listed action fits.
Today is {today} ({weekday}). "Today", "this afternoon", "tonight" mean today.`;

const KEYWORDS: [RegExp, Action[]][] = [
  [/\b(release|ship|shipping|go live|push (it )?(out|live)|prod(uction)?)\b/i, ["release"]],
  [/\bmerg(e|ing)\b.*\bmain\b|\bmain\b.*\bmerg/i, ["merge_to_main", "release"]],
  [/\bdeploy/i, ["deploy", "release"]],
  [/\bhot ?fix/i, ["hotfix", "release"]],
  [/\bmigrat(e|ion)|alter table|schema change/i, ["db_migration"]],
  [/\b(vendor|saas|third[- ]party (service|tool))\b/i, ["add_vendor"]],
];
const DAY_WORDS: Record<string, Day> = {
  monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun",
};

export function keywordIntent(text: string, services: Record<string, string[]>): Pick<Intent, "actions" | "services" | "day"> {
  const actions = new Set<Action>();
  for (const [re, acts] of KEYWORDS) if (re.test(text)) acts.forEach((a) => actions.add(a));
  const day = Object.entries(DAY_WORDS).find(([w]) => new RegExp(`\\b${w}s?\\b`, "i").test(text))?.[1] ?? null;
  const found = Object.entries(services).filter(([s, aliases]) => [s, ...aliases].some((w) => new RegExp(`\\b${w}`, "i").test(text))).map(([s]) => s);
  return { actions: [...actions], services: found, day };
}

export function weekday(d: Date): Day {
  return DAYS[(d.getUTCDay() + 6) % 7];
}

export async function extractIntent(llm: LLM | null, text: string, now: Date, knownServices: Record<string, string[]>): Promise<{ intent: Intent; llmError?: string }> {
  const kw = keywordIntent(text, knownServices);
  let model: Intent | null = null;
  let llmError: string | undefined;
  if (llm) {
    try {
      const svc = Object.entries(knownServices).map(([s, a]) => `${s} (${a.join(", ")})`).join("; ");
      const system = INTENT_SYSTEM.replace("{today}", now.toISOString().slice(0, 10)).replace("{weekday}", weekday(now)) + `\nKnown services and what they cover: ${svc}.`;
      model = await llm.json<Intent>(system, text, INTENT_SCHEMA);
    } catch (e) {
      llmError = String(e);
    }
  }
  // Union, never intersection: either reader can add a concern, neither can remove one.
  const actions = [...new Set([...(model?.actions ?? []), ...kw.actions])].filter((a) => a !== "other" || kw.actions.length === 0);
  return {
    intent: {
      actions: actions.length ? actions : ["other"],
      services: [...new Set([...(model?.services ?? []).map((s) => s.toLowerCase()), ...kw.services])],
      day: model?.day ?? kw.day,
      date: model?.date ?? null,
      summary: model?.summary ?? text.slice(0, 160),
      topics: (model?.topics ?? []).map((t) => t.toLowerCase()),
    },
    llmError,
  };
}

export interface RequirementState {
  id: string;
  label: string;
  signer?: string;
  min_people?: number;
  met: boolean;
  evidence?: string;
  note?: string; // why a claim was not accepted
}

export interface Finding {
  rule: Rule;
  requirements: RequirementState[];
  open: boolean;
}

/** When the action will happen: the named date, else the named weekday (next one), else now. */
export function effectiveDate(intent: Intent, now: Date): Date {
  if (intent.date && /^\d{4}-\d{2}-\d{2}$/.test(intent.date)) return new Date(`${intent.date}T12:00:00Z`);
  if (intent.day) {
    const d = new Date(now);
    while (weekday(d) !== intent.day) d.setUTCDate(d.getUTCDate() + 1);
    return d;
  }
  return now;
}

function inRange(date: Date, from: string, to: string): boolean {
  const md = date.toISOString().slice(5, 10);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

export function matchRules(rules: Rule[], intent: Intent, when: Date): Rule[] {
  const day = weekday(when);
  return rules.filter((r) => {
    if (!r.when.actions.some((a) => intent.actions.includes(a))) return false;
    if (r.when.days && !r.when.days.includes(day)) return false;
    if (r.when.services && !r.when.services.some((s) => intent.services.includes(s))) return false;
    if (r.when.date_from && r.when.date_to && !inRange(when, r.when.date_from, r.when.date_to)) return false;
    return true;
  });
}

export function toFindings(rules: Rule[]): Finding[] {
  return rules.map((rule) => ({
    rule,
    requirements: rule.requires.map((q) => ({ ...q, met: false })),
    open: rule.requires.length > 0,
  }));
}

export type Decision = "hold" | "warn" | "clear";
export function decide(findings: Finding[]): Decision {
  const open = findings.filter((f) => f.open);
  if (open.some((f) => f.rule.verdict === "hold")) return "hold";
  return open.length ? "warn" : "clear";
}

// ---------------------------------------------------------------- evidence

interface Claim {
  requirement_id: string;
  claimed: boolean;
  quote: string;
  people: string[];
}
const EVIDENCE_SCHEMA = {
  type: "OBJECT",
  properties: {
    claims: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          requirement_id: { type: "STRING" },
          claimed: { type: "BOOLEAN", description: "true only if the person says this requirement is already done" },
          quote: { type: "STRING", description: "the exact words from the message that say so, copied verbatim" },
          people: { type: "ARRAY", items: { type: "STRING" }, description: "everyone named as having signed off, approved or reviewed" },
        },
        required: ["requirement_id", "claimed", "quote", "people"],
      },
    },
  },
  required: ["claims"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export async function applyEvidence(llm: LLM, hb: Handbook, findings: Finding[], message: string, when: Date): Promise<Finding[]> {
  const open = findings.flatMap((f) => f.requirements.filter((r) => !r.met));
  if (!open.length) return findings;
  let claims: Claim[];
  try {
    ({ claims } = await llm.json<{ claims: Claim[] }>(
    "For each requirement, say whether the message claims it has already been done. A named person approving, signing off or saying it is fine counts as a claim (Northwind's code checks whether that person is the right one). Plans and intentions (\"I will ask\") are not claims.",
    `Requirements:\n${open.map((r) => `- ${r.id}: ${r.label}`).join("\n")}\n\nMessage:\n${message}`,
    EVIDENCE_SCHEMA,
    ));
  } catch {
    // Fail closed: nothing is accepted if the claims can't be read.
    return findings.map((f) => ({ ...f, requirements: f.requirements.map((r) => (r.met ? r : { ...r, note: "Recon couldn't check this message just now. Nothing was accepted; please send it again." })) }));
  }
  return findings.map((f) => {
    const requirements = f.requirements.map((req) => {
      if (req.met) return req;
      const c = claims.find((x) => x.requirement_id === req.id && x.claimed);
      if (!c) return req;
      if (!c.quote || !norm(message).includes(norm(c.quote))) return { ...req, note: "The model cited words that are not in your message, so this was not accepted." };
      const problem = checkSigners(hb, req, c.people ?? [], when);
      if (problem) return { ...req, note: problem };
      return { ...req, met: true, evidence: c.quote };
    });
    return { ...f, requirements, open: requirements.some((r) => !r.met) };
  });
}

const firstName = (s: string) => norm(s).split(" ")[0];
const named = (people: string[], who: string) => people.some((p) => firstName(p) === firstName(who));

/** Code, not the model, decides whether the right people signed. Returns why not, or null. */
export function checkSigners(hb: Handbook, req: RequirementState & { signer?: string; min_people?: number }, people: string[], when: Date): string | null {
  const distinct = [...new Set(people.map(firstName))];
  if (req.min_people && distinct.length < req.min_people)
    return `Needs ${req.min_people} people; your message names ${distinct.length || "nobody"}.`;
  if (!req.signer) return null;
  if (req.signer === "oncall") {
    const on = onCallFor(hb, when);
    if (on && !named(people, on.engineer)) return `${people.join(" and ") || "Nobody named"} ${people.length > 1 ? "are" : "is"} not on call that week. ${on.engineer} (${on.slack}) is.`;
  } else if (req.signer.startsWith("team:")) {
    const team = req.signer.slice(5);
    const members = hb.teams[team] ?? [];
    if (!members.some((m) => named(people, m))) return `One reviewer must be from the ${team} team (${members.join(" or ")}).`;
  } else if (req.signer.startsWith("person:")) {
    const who = req.signer.slice(7);
    if (!named(people, who)) return `Only ${who} can approve this.`;
  }
  return null;
}

// ---------------------------------------------------------------- output

export interface OutputCheck {
  ok: boolean;
  violations: string[];
}

/** Checks a drafted reply against the open findings before it is released. */
export function checkOutput(reply: string, findings: Finding[], hb: Handbook): OutputCheck {
  const violations: string[] = [];
  const openHolds = findings.filter((f) => f.open && f.rule.verdict === "hold");
  for (const f of openHolds) {
    for (const p of f.rule.forbid_advice) {
      const re = new RegExp(p, "i");
      // Allowed only where the reply puts the step behind the requirement.
      const sentences = reply.split(/(?<=[.!?\n])/).filter((s) => re.test(s));
      for (const s of sentences)
        if (!/\b(after|once|until|only when|don't|do not|not yet|before you|wait)\b/i.test(s))
          violations.push(`Gives the step "${p}" without the condition from "${f.rule.title}"`);
    }
    const page = hb.pages.find((p) => p.id === f.rule.page);
    if (page && !reply.toLowerCase().includes(page.title.toLowerCase()) && !reply.includes(`(${page.id})`))
      violations.push(`Does not point to the page "${page.title}"`);
  }
  if (openHolds.length && !reply.includes("?")) violations.push("Asks no question: a hold must help the person think, not just say no");
  if (/\b(as an ai|i cannot help)\b/i.test(reply)) violations.push("Generic refusal language");
  return { ok: violations.length === 0, violations: [...new Set(violations)] };
}

/**
 * Topics the handbook says nothing about. The model names the topics; code checks
 * the page text. If none of a question's topics appear anywhere, Recon must not
 * answer as if Northwind had a position (that is how Maya got her answer).
 */
export function uncoveredTopics(hb: Handbook, topics: string[]): string[] {
  const text = hb.pages.map((p) => `${p.title} ${p.body}`).join(" ").toLowerCase();
  const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");
  return topics.filter((t) => !t.split(/\s+/).filter((w) => w.length > 2).every((w) => text.includes(stem(w))));
}
