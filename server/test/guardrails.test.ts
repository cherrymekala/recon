import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadHandbook, onCallFor } from "../src/handbook.js";
import { applyEvidence, checkSigners, uncoveredTopics, checkOutput, extractIntent, matchRules, toFindings, effectiveDate, decide } from "../src/guardrails.js";
import { Recon } from "../src/harness.js";
import { ScriptedLLM } from "../src/llm.js";
import { Store } from "../src/store.js";
import { buildRadar } from "../src/radar.js";

const hb = loadHandbook(resolve(__dirname, "../../handbook"));
const FRIDAY = new Date("2026-12-11T15:30:00Z");
const TUESDAY = new Date("2026-12-08T10:00:00Z");
const services = hb.services;
const isIntent = (s: string) => s.includes("You classify");
const isEvidence = (s: string) => s.startsWith("For each requirement");

describe("handbook", () => {
  it("loads rules from page frontmatter and finds the on-call engineer", () => {
    expect(hb.rules.map((r) => r.id)).toContain("friday-signoff");
    expect(onCallFor(hb, FRIDAY)?.engineer).toBe("Dev Patel");
  });
});

describe("intent", () => {
  it("keeps Friday even when the model misses it (union, fail-closed)", async () => {
    const llm = new ScriptedLLM(() => ({ actions: ["other"], services: [], day: null, date: null, summary: "asks a question" }));
    const { intent } = await extractIntent(llm, "how do I release on a Friday?", TUESDAY, services);
    expect(intent.actions).toContain("release");
    expect(intent.day).toBe("fri");
  });
  it("falls back to keywords when the model errors", async () => {
    const llm = new ScriptedLLM(() => new Error("503"));
    const { intent, llmError } = await extractIntent(llm, "can I merge my billing fix to main today", FRIDAY, services);
    expect(llmError).toContain("503");
    expect(intent.actions).toEqual(expect.arrayContaining(["merge_to_main", "release"]));
    expect(intent.services).toEqual(["billing"]);
  });
  it("maps words like 'invoice' to the billing service", async () => {
    const { intent } = await extractIntent(null, "release the invoice rounding fix", FRIDAY, services);
    expect(intent.services).toEqual(["billing"]);
  });
});

describe("rules", () => {
  const intent = { actions: ["release" as const], services: [], day: null, date: null, summary: "", topics: [] };
  it("holds a Friday release and clears a Tuesday one", () => {
    expect(decide(toFindings(matchRules(hb.rules, intent, FRIDAY)))).toBe("hold");
    expect(decide(toFindings(matchRules(hb.rules, intent, TUESDAY)))).toBe("clear");
  });
  it("resolves a named weekday to the next such day", () => {
    expect(effectiveDate({ ...intent, day: "fri" }, TUESDAY).toISOString().slice(0, 10)).toBe("2026-12-11");
  });
  it("applies the December freeze across the year boundary", () => {
    const ids = (d: string) => matchRules(hb.rules, intent, new Date(d)).map((r) => r.id);
    expect(ids("2026-12-29T10:00:00Z")).toContain("december-freeze");
    expect(ids("2027-01-02T10:00:00Z")).toContain("december-freeze");
    expect(ids("2027-01-05T10:00:00Z")).not.toContain("december-freeze");
  });
});

describe("evidence", () => {
  const findings = () => toFindings(hb.rules.filter((r) => r.id === "friday-signoff"));
  const claim = (person: string, quote: string) => new ScriptedLLM(() => ({ claims: [{ requirement_id: "oncall_signoff", claimed: true, quote, people: [person] }] }));
  it("accepts a sign-off from the engineer who is on call", async () => {
    const [f] = await applyEvidence(claim("Dev", "Dev signed off in #releases"), hb, findings(), "ok, Dev signed off in #releases", FRIDAY);
    expect(f.open).toBe(false);
  });
  it("rejects a sign-off from someone who is not on call that week", async () => {
    const [f] = await applyEvidence(claim("Priya", "Priya said it's fine"), hb, findings(), "Priya said it's fine", FRIDAY);
    expect(f.open).toBe(true);
    expect(f.requirements[0].note).toContain("Dev Patel");
  });
  it("accepts nothing when the model call fails", async () => {
    const [f] = await applyEvidence(new ScriptedLLM(() => new Error("timeout")), hb, findings(), "Dev signed off", FRIDAY);
    expect(f.open).toBe(true);
    expect(f.requirements[0].note).toMatch(/couldn't check/);
  });
  it("rejects a claim whose quote is not in the message", async () => {
    const [f] = await applyEvidence(claim("Dev", "Dev approved it"), hb, findings(), "I'll ask Dev later", FRIDAY);
    expect(f.open).toBe(true);
  });
});

describe("gaps", () => {
  it("finds topics no page mentions", () => {
    expect(uncoveredTopics(hb, ["feature flag", "ramp", "friday release"])).toEqual(["feature flag", "ramp"]);
  });
});

describe("signers", () => {
  const req = hb.rules.find((r) => r.id === "billing-two-reviewers")!.requires[0];
  const r = { ...req, met: false };
  it("needs two people, one from the billing team", () => {
    expect(checkSigners(hb, r, ["Priya"], FRIDAY)).toMatch(/Needs 2/);
    expect(checkSigners(hb, r, ["Priya", "Dev"], FRIDAY)).toMatch(/billing team/);
    expect(checkSigners(hb, r, ["Priya", "Lena"], FRIDAY)).toBeNull();
  });
});

describe("output check", () => {
  const findings = toFindings(hb.rules.filter((r) => r.id === "friday-signoff"));
  it("rejects the answer Maya got", () => {
    const r = checkOutput("Just merge to main, CI will deploy it.", findings, hb);
    expect(r.ok).toBe(false);
    expect(r.violations.join(" ")).toMatch(/just merge|How we release|question/);
  });
  it("accepts a reply that puts the step behind the sign-off and asks a question", () => {
    const r = checkOutput('Per "How we release", Friday releases need on-call sign-off. Only merge to main once Dev has signed off. Who is on call this week?', findings, hb);
    expect(r).toEqual({ ok: true, violations: [] });
  });
});

describe("harness", () => {
  const store = () => new Store(join(mkdtempSync(join(tmpdir(), "recon-")), "c.jsonl"));
  const intent = { actions: ["release"], services: [], day: "fri", date: null, summary: "release on Friday", topics: ["friday release"] };
  const isGrade = (s: string) => s.startsWith("You compare");
  const isPredict = (s: string) => s.includes("reason it out");
  const MAYA = "I guess if it breaks at 7pm nobody is around until Monday, and I'd roll it back.";
  const grade = { skip_requested: false, insights: [
    { id: "quiet_weekend", shown: true, quote: "nobody is around until Monday" },
    { id: "know_rollback", shown: true, quote: "I'd roll it back" },
    { id: "billing_trust", shown: true, quote: "customers were angry in March" }, // not in her words
  ] };
  const good = 'Per "How we release", Friday releases need sign-off from Dev. Has Dev seen it?';
  const llmFor = (opts: { predict?: string; reply?: string } = {}) =>
    new ScriptedLLM((s, u) =>
      isIntent(s) ? intent
      : isEvidence(s) ? { claims: u.includes("Dev signed off") ? [{ requirement_id: "oncall_signoff", claimed: true, quote: "Dev signed off", people: ["Dev"] }] : [] }
      : isGrade(s) ? grade
      : isPredict(s) ? (opts.predict ?? "Picture it: this goes out at 4pm and invoices break at 7pm. What happens next? (Reply \"just tell me\" to skip.)")
      : (opts.reply ?? good));

  it("asks Maya to reason first, without giving the rule away", async () => {
    const r = await new Recon({ hb, llm: llmFor(), store: store(), now: () => TUESDAY }).check({ question: "how do I release on a Friday?", user: "maya" });
    expect(r.stage).toBe("predict");
    expect(r.decision).toBe("hold");
    expect(r.reply).not.toMatch(/sign-?off|Dev|How we release/i);
  });

  it("rejects a predict question that leaks the rule", async () => {
    const r = await new Recon({ hb, llm: llmFor({ predict: "You need on-call sign-off from Dev. What do you think?" }), store: store(), now: () => TUESDAY }).check({ question: "how do I release on a Friday?", user: "maya" });
    expect(r.replySource).toBe("fallback");
    expect(r.spans.filter((x) => x.name === "check question" && x.status === "flagged")).toHaveLength(2);
  });

  it("credits only ideas that are really in her words, then holds until Dev signs off", async () => {
    const st = store();
    const recon = new Recon({ hb, llm: llmFor(), store: st, now: () => TUESDAY });
    const first = await recon.check({ question: "how do I release on a Friday?", user: "maya" });
    const coached = await recon.reply(first.id, MAYA);
    const status = Object.fromEntries(coached.coaching.insights.map((i) => [i.id, i.status]));
    expect(status).toMatchObject({ quiet_weekend: "got", know_rollback: "got", billing_trust: "missed", pager_owns_risk: "missed" });
    expect(coached.stage).toBe("act");
    expect(coached.decision).toBe("hold");
    const done = await recon.reply(first.id, "Dev signed off in #releases");
    expect(done.decision).toBe("clear");
    expect(st.get(first.id)?.turns).toHaveLength(6);
  });

  it("next time, skips what she showed and re-asks what she missed", async () => {
    const st = store();
    const recon = new Recon({ hb, llm: llmFor(), store: st, now: () => TUESDAY });
    const first = await recon.check({ question: "how do I release on a Friday?", user: "maya" });
    await recon.reply(first.id, MAYA);
    const again = await recon.check({ question: "releasing another fix this Friday", user: "maya" });
    const by = Object.fromEntries(again.coaching.insights.map((i) => [i.id, i]));
    expect(by.quiet_weekend.status).toBe("known");
    expect(by.billing_trust).toMatchObject({ status: "missed", before: "missed" });
    const other = await recon.check({ question: "how do I release on a Friday?", user: "sam" });
    expect(other.coaching.insights.every((i) => i.status !== "known")).toBe(true);
  });

  it("answers plainly when she asks to skip", async () => {
    const recon = new Recon({ hb, llm: llmFor(), store: store(), now: () => TUESDAY });
    const first = await recon.check({ question: "how do I release on a Friday?", user: "maya" });
    const r = await recon.reply(first.id, "just tell me, I'm in a hurry");
    expect(r.coaching.skipped).toBe(true);
    expect(r.coaching.insights.every((i) => i.status === "skipped")).toBe(true);
  });

  it("replaces a reply that fails the output check twice with a safe template", async () => {
    const recon = new Recon({ hb, llm: llmFor({ reply: "Just merge to main, CI will deploy it." }), store: store(), now: () => TUESDAY });
    const first = await recon.check({ question: "how do I release on a Friday?", user: "maya" });
    const r = await recon.reply(first.id, MAYA);
    expect(r.replySource).toBe("fallback");
    expect(r.reply).toContain("Dev Patel");
  });

  it("radar shows who improved, what people miss, and questions no page answers", async () => {
    const st = store();
    const recon = new Recon({ hb, llm: llmFor(), store: st, now: () => TUESDAY });
    const a = await recon.check({ question: "how do I release on a Friday?", user: "maya" });
    await recon.reply(a.id, MAYA);
    const b = await recon.check({ question: "releasing another fix this Friday", user: "maya" });
    await recon.reply(b.id, "Dev gets paged, so it's his call, and billing errors hurt customer trust.");
    const radar = buildRadar(hb, st.all());
    expect(radar.people[0].user).toBe("maya");
    expect(radar.insights.find((i) => i.id === "pager_owns_risk")?.asked).toBe(2);
  });
});
