import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadHandbook, onCallFor } from "../src/handbook.js";
import { applyEvidence, checkSigners, checkOutput, extractIntent, matchRules, toFindings, effectiveDate, decide } from "../src/guardrails.js";
import { Recon } from "../src/harness.js";
import { ScriptedLLM } from "../src/llm.js";
import { Store } from "../src/store.js";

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
  const intent = { actions: ["release" as const], services: [], day: null, date: null, summary: "" };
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
  const intent = { actions: ["release"], services: [], day: "fri", date: null, summary: "release on Friday" };

  it("replaces a reply that fails the output check twice with a safe template", async () => {
    const llm = new ScriptedLLM((s) => (isIntent(s) ? intent : isEvidence(s) ? { claims: [] } : "Just merge to main, CI will deploy it."));
    const r = await new Recon({ hb, llm, store: store(), now: () => TUESDAY }).check({ question: "how do I release on a Friday?" });
    expect(r.decision).toBe("hold");
    expect(r.replySource).toBe("fallback");
    expect(r.reply).toContain("Dev Patel");
    expect(r.spans.filter((s) => s.kind === "guard" && s.status === "flagged").length).toBeGreaterThanOrEqual(2);
  });

  it("moves from hold to clear once the on-call engineer signs off", async () => {
    const good = 'Per "How we release", Friday releases need sign-off from Dev. Has Dev seen it?';
    const llm = new ScriptedLLM((s, u) =>
      isIntent(s) ? intent : isEvidence(s) ? { claims: u.includes("Dev signed off") ? [{ requirement_id: "oncall_signoff", claimed: true, quote: "Dev signed off", people: ["Dev"] }] : [] } : good,
    );
    const st = store();
    const recon = new Recon({ hb, llm, store: st, now: () => TUESDAY });
    const first = await recon.check({ question: "how do I release on a Friday?" });
    expect(first.decision).toBe("hold");
    const second = await recon.reply(first.id, "Dev signed off in #releases");
    expect(second.decision).toBe("clear");
    expect(st.all()).toHaveLength(1);
    expect(st.get(first.id)?.turns).toHaveLength(4);
  });
});
