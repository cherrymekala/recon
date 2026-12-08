// The Recon harness: the only path to the model. Order matters:
//   retrieve -> intent -> rules -> (evidence) -> draft -> output check -> reply
// The model writes words; code decides the verdict and checks the words.
import { randomUUID } from "node:crypto";
import { onCallFor, searchHandbook, type Handbook } from "./handbook.js";
import type { LLM } from "./llm.js";
import type { Store } from "./store.js";
import {
  applyEvidence, checkOutput, decide, effectiveDate, extractIntent, matchRules, toFindings,
  type Decision, type Finding, type Intent,
} from "./guardrails.js";

export interface Span {
  name: string;
  kind: "retrieval" | "llm" | "rule" | "guard";
  ms: number;
  status: "ok" | "flagged" | "error";
  detail: unknown;
}

export interface Turn {
  role: "user" | "recon";
  text: string;
  at: string;
  decision?: Decision; // on Recon's turns: the verdict at that point
}

export interface CheckRecord {
  id: string;
  user: string;
  tool: string;
  createdAt: string;
  updatedAt: string;
  question: string;
  intent: Intent;
  when: string;
  findings: { ruleId: string; title: string; page: string; verdict: "hold" | "warn"; open: boolean; requirements: Finding["requirements"] }[];
  decision: Decision;
  questions: string[];
  reply: string;
  replySource: "model" | "model-retry" | "fallback";
  turns: Turn[];
  spans: Span[];
  model: string;
}

const BEHAVIOUR = `You are Recon, Northwind's engineering assistant. You speak for how Northwind works, not for yourself.
Rules for every reply:
- The verdict and the open requirements below were decided by Northwind's rules engine. Never contradict them, never soften a HOLD into advice to go ahead.
- Start with the one thing that matters most, in plain words, and why it exists at Northwind (use the page text and goals).
- Name the page you rely on by its exact title in double quotes, e.g. "How we release".
- If the verdict is HOLD: do NOT give steps to merge or deploy. Tell them what unblocks it (who to ask, by name, where), then ask 1-2 of the coaching questions so they think it through. Waiting until Monday is a fine outcome; say so if relevant.
- If the verdict is CLEAR: give the short steps, still naming the page.
- Help them get sharper: explain the reasoning in one or two sentences rather than a long lecture. Max 140 words. No headings.`;

export interface HarnessDeps {
  hb: Handbook;
  llm: LLM;
  store: Store;
  now?: () => Date;
}

export class Recon {
  constructor(private d: HarnessDeps) {}
  private now() {
    return this.d.now?.() ?? new Date();
  }

  async check(input: { question: string; user?: string; tool?: string; services?: string[] }): Promise<CheckRecord> {
    const spans: Span[] = [];
    const t = async <T>(name: string, kind: Span["kind"], fn: () => Promise<T> | T, detail: (r: T) => unknown, flagged?: (r: T) => boolean) => {
      const start = performance.now();
      try {
        const r = await fn();
        spans.push({ name, kind, ms: Math.round(performance.now() - start), status: flagged?.(r) ? "flagged" : "ok", detail: detail(r) });
        return r;
      } catch (e) {
        spans.push({ name, kind, ms: Math.round(performance.now() - start), status: "error", detail: String(e) });
        throw e;
      }
    };
    const now = this.now();
    const text = [input.question, ...(input.services?.length ? [`Services: ${input.services.join(", ")}`] : [])].join("\n");
    const services = this.d.hb.services;

    const pages = await t("search handbook", "retrieval", () => searchHandbook(this.d.hb, input.question), (r) => r.map((x) => ({ page: x.page.id, score: x.score })));
    const { intent, llmError } = await t("read intent", "llm", () => extractIntent(this.d.llm, text, now, services), (r) => r, (r) => !!r.llmError);
    if (llmError) spans.at(-1)!.detail = { ...intent, llmError, note: "model failed; keyword reading used" };
    const when = effectiveDate(intent, now);
    const matched = await t("match rules", "rule", () => matchRules(this.d.hb.rules, intent, when), (r) => ({ when: when.toISOString().slice(0, 10), matched: r.map((x) => x.id) }), (r) => r.length > 0);
    let findings = toFindings(matched);
    // The question itself may already say a requirement is met ("Dev signed off").
    if (findings.some((f) => f.open))
      findings = await t("check evidence", "llm", () => applyEvidence(this.d.llm, this.d.hb, findings, input.question, when), summarize, (r) => r.some((f) => f.requirements.some((q) => q.note)));

    const rec: CheckRecord = {
      id: randomUUID().slice(0, 8),
      user: input.user ?? "unknown",
      tool: input.tool ?? "mcp",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      question: input.question,
      intent,
      when: when.toISOString().slice(0, 10),
      findings: [],
      decision: "clear",
      questions: [],
      reply: "",
      replySource: "model",
      turns: [{ role: "user", text: input.question, at: now.toISOString() }],
      spans,
      model: this.d.llm.name,
    };
    return this.respond(rec, findings, pages.map((p) => p.page.id), input.question);
  }

  /** The user answers Recon's questions or reports progress ("Dev signed off in #releases"). */
  async reply(id: string, message: string): Promise<CheckRecord> {
    const prev = this.d.store.get(id);
    if (!prev) throw new Error(`No check with id ${id}`);
    const now = this.now();
    const spans = [...prev.spans];
    const when = new Date(`${prev.when}T12:00:00Z`);
    let findings: Finding[] = prev.findings.map((f) => ({ rule: this.d.hb.rules.find((r) => r.id === f.ruleId)!, requirements: f.requirements, open: f.open }));
    const start = performance.now();
    findings = await applyEvidence(this.d.llm, this.d.hb, findings, message, when);
    spans.push({ name: "check evidence (follow-up)", kind: "llm", ms: Math.round(performance.now() - start), status: findings.some((f) => f.requirements.some((q) => q.note)) ? "flagged" : "ok", detail: summarize(findings) });
    const rec: CheckRecord = { ...prev, spans, updatedAt: now.toISOString(), turns: [...prev.turns, { role: "user", text: message, at: now.toISOString() }] };
    return this.respond(rec, findings, prev.findings.map((f) => f.page), prev.turns.map((x) => `${x.role}: ${x.text}`).join("\n") + `\nuser: ${message}`);
  }

  private async respond(rec: CheckRecord, findings: Finding[], pageIds: string[], conversation: string): Promise<CheckRecord> {
    const hb = this.d.hb;
    const decision = decide(findings);
    const when = new Date(`${rec.when}T12:00:00Z`);
    const onCall = onCallFor(hb, when);
    rec.spans.push({ name: "decide", kind: "rule", ms: 0, status: decision === "clear" ? "ok" : "flagged", detail: { decision, open: findings.filter((f) => f.open).map((f) => f.rule.id) } });

    const ids = new Set([...pageIds, ...findings.map((f) => f.rule.page), "goals"]);
    const context = [
      `VERDICT: ${decision.toUpperCase()}`,
      `Action date: ${rec.when}. On call that week: ${onCall ? `${onCall.engineer} (${onCall.slack} on Slack)` : "unknown"}.`,
      "Rules that apply:",
      ...findings.map((f) => `- [${f.open ? "OPEN" : "MET"}] ${f.rule.title} (page "${hb.pages.find((p) => p.id === f.rule.page)?.title}") needs: ${f.requirements.map((r) => `${r.label}${r.met ? " - DONE: " + r.evidence : r.note ? " - NOT ACCEPTED: " + r.note : " - not done"}`).join("; ")}`),
      findings.length ? "" : "- none",
      "Coaching questions you may ask:",
      ...findings.filter((f) => f.open).flatMap((f) => f.rule.questions.map((q) => `- ${q}`)),
      "",
      "Handbook pages:",
      ...hb.pages.filter((p) => ids.has(p.id)).map((p) => `=== "${p.title}" ===\n${p.body}`),
    ].join("\n");
    const prompt = `${context}\n\nConversation:\n${conversation}`;

    let reply = "";
    let source: CheckRecord["replySource"] = "model";
    let feedback = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const start = performance.now();
      try {
        reply = (await this.d.llm.text(BEHAVIOUR + feedback, prompt)).trim();
        rec.spans.push({ name: attempt ? "draft reply (retry)" : "draft reply", kind: "llm", ms: Math.round(performance.now() - start), status: "ok", detail: { chars: reply.length } });
      } catch (e) {
        rec.spans.push({ name: "draft reply", kind: "llm", ms: Math.round(performance.now() - start), status: "error", detail: String(e) });
        reply = "";
      }
      const check = reply ? checkOutput(reply, findings, hb) : { ok: false, violations: ["Model returned nothing"] };
      rec.spans.push({ name: "check output", kind: "guard", ms: 0, status: check.ok ? "ok" : "flagged", detail: check.ok ? { draft: "passed" } : { violations: check.violations, draft: reply } });
      if (check.ok) break;
      source = "model-retry";
      feedback = `\n\nYour previous draft was rejected by Northwind's output check for: ${check.violations.join("; ")}. Fix these.`;
      if (attempt === 1) {
        reply = fallback(findings, hb, onCall?.engineer, onCall?.slack);
        source = "fallback";
        rec.spans.push({ name: "use safe template", kind: "guard", ms: 0, status: "flagged", detail: "two drafts failed the output check" });
      }
    }

    const open = findings.filter((f) => f.open);
    const done: CheckRecord = {
      ...rec,
      decision,
      questions: open.flatMap((f) => f.rule.questions).slice(0, 4),
      findings: findings.map((f) => ({ ruleId: f.rule.id, title: f.rule.title, page: f.rule.page, verdict: f.rule.verdict, open: f.open, requirements: f.requirements })),
      reply,
      replySource: source,
      turns: [...rec.turns, { role: "recon", text: reply, at: this.now().toISOString(), decision }],
    };
    this.d.store.save(done);
    return done;
  }
}

function summarize(findings: Finding[]) {
  return findings.map((f) => ({ rule: f.rule.id, open: f.open, requirements: f.requirements.map((r) => ({ id: r.id, met: r.met, evidence: r.evidence, note: r.note })) }));
}

function fallback(findings: Finding[], hb: Handbook, engineer?: string, slack?: string): string {
  const open = findings.filter((f) => f.open);
  if (!open.length) return "Nothing in Northwind's handbook blocks this. Follow \"How we release\": one approving review, green CI, merge, then post the PR in #releases.";
  const lines = open.map((f) => `- ${f.rule.title} (see "${hb.pages.find((p) => p.id === f.rule.page)?.title}"): needs ${f.requirements.filter((r) => !r.met).map((r) => r.label.toLowerCase()).join(", ")}.`);
  const q = open.flatMap((f) => f.rule.questions).slice(0, 2);
  return [`Hold on: this doesn't fit how Northwind works yet.`, ...lines, engineer ? `This week's on-call is ${engineer} (${slack}).` : "", ...q].filter(Boolean).join("\n");
}
