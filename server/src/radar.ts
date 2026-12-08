// Drift radar: where Northwind's thinking is weak, built from every check.
//   - insights: which reasons behind rules people miss, and whether they improve
//   - rules:    which rules people run into, and how often they had to be held
//   - gaps:     questions about how Northwind works that no page answers
//               (Maya's incident started as one of these)
// Each item names the page owner, because fixing a gap is their call, not Recon's.
import { buildLedger } from "./behaviour.js";
import { searchHandbook, type Handbook } from "./handbook.js";
import type { CheckRecord } from "./harness.js";

export interface Radar {
  people: { user: string; checks: number; got: number; missed: number; improved: string[]; stillMissing: string[] }[];
  insights: { id: string; idea: string; rule: string; page: string; owner: string; asked: number; got: number; missed: number; people: string[]; suggestion: string | null }[];
  rules: { id: string; title: string; page: string; owner: string; checks: number; held: number; people: string[] }[];
  gaps: { question: string; topics: string[]; user: string; at: string; closest: string | null; owner: string }[];
}

export function buildRadar(hb: Handbook, checks: CheckRecord[]): Radar {
  const owner = (page: string) => hb.pages.find((p) => p.id === page)?.owner ?? "unknown";
  const title = (page: string) => hb.pages.find((p) => p.id === page)?.title ?? page;

  const users = [...new Set(checks.map((c) => c.user))];
  const people = users.map((user) => {
    const ledger = Object.values(buildLedger(checks, user));
    const all = ledger.flatMap((e) => e.history);
    return {
      user,
      checks: checks.filter((c) => c.user === user).length,
      got: all.filter((h) => h.status === "got").length,
      missed: all.filter((h) => h.status === "missed").length,
      // missed once, got later: the thing Arjun asked for, measured
      improved: ledger.filter((e) => e.state === "got" && e.history.some((h) => h.status === "missed")).map((e) => e.idea),
      stillMissing: ledger.filter((e) => e.state === "missed").map((e) => e.idea),
    };
  });

  const insights = hb.rules.flatMap((r) =>
    r.insights.map((i) => {
      const results = checks.flatMap((c) => (c.coaching?.insights ?? []).filter((x) => x.id === i.id && (x.status === "got" || x.status === "missed")).map((x) => ({ ...x, user: c.user })));
      const missed = results.filter((x) => x.status === "missed");
      const rate = results.length ? missed.length / results.length : 0;
      return {
        id: i.id,
        idea: i.idea,
        rule: r.title,
        page: title(r.page),
        owner: owner(r.page),
        asked: results.length,
        got: results.length - missed.length,
        missed: missed.length,
        people: [...new Set(missed.map((x) => x.user))],
        suggestion: new Set(results.map((x) => x.user)).size >= 2 && rate >= 0.5 ? `Most people miss this. Put it in the first lines of "${title(r.page)}", with the story behind it.` : null,
      };
    }),
  ).sort((a, b) => b.missed - a.missed);

  const rules = hb.rules
    .map((r) => {
      const hits = checks.filter((c) => c.findings.some((f) => f.ruleId === r.id));
      return {
        id: r.id,
        title: r.title,
        page: title(r.page),
        owner: owner(r.page),
        checks: hits.length,
        held: hits.filter((c) => c.turns.some((t) => t.decision === "hold")).length,
        people: [...new Set(hits.map((c) => c.user))],
      };
    })
    .filter((r) => r.checks)
    .sort((a, b) => b.checks - a.checks);

  // A gap: the question's topics appear on no page (decided when the check ran).
  const gaps = checks
    .filter((c) => c.gap?.length)
    .map((c) => {
      const hit = searchHandbook(hb, c.question, 1)[0];
      return { question: c.question, topics: c.gap, user: c.user, at: c.createdAt, closest: hit ? hit.page.title : null, owner: "Arjun (CTO)" };
    });

  return { people, insights, rules, gaps };
}
