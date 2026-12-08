// Mirrors server/src/harness.ts CheckRecord.
export type Decision = "hold" | "warn" | "clear";
export interface Requirement { id: string; label: string; met: boolean; evidence?: string; note?: string }
export interface Span { name: string; kind: "retrieval" | "llm" | "rule" | "guard" | "coach"; ms: number; status: "ok" | "flagged" | "error"; detail: unknown }
export interface Check {
  id: string;
  user: string;
  tool: string;
  createdAt: string;
  updatedAt: string;
  question: string;
  intent: { actions: string[]; services: string[]; day: string | null; summary: string };
  when: string;
  findings: { ruleId: string; title: string; page: string; verdict: "hold" | "warn"; open: boolean; requirements: Requirement[] }[];
  decision: Decision;
  stage: "predict" | "act";
  coaching: { insights: Insight[]; skipped: boolean };
  gap?: string[];
  questions: string[];
  reply: string;
  replySource: "model" | "model-retry" | "fallback";
  turns: { role: "user" | "recon"; text: string; at: string; decision?: Decision }[];
  spans: Span[];
  model: string;
}
export interface Handbook { pages: { id: string; title: string; owner: string; updated: string }[] }
export interface Insight { id: string; ruleId: string; idea: string; status: "got" | "missed" | "known" | "skipped"; quote?: string; before?: "got" | "missed" }
export interface Radar {
  people: { user: string; checks: number; got: number; missed: number; improved: string[]; stillMissing: string[] }[];
  insights: { id: string; idea: string; rule: string; page: string; owner: string; asked: number; got: number; missed: number; people: string[]; suggestion: string | null }[];
  rules: { id: string; title: string; page: string; owner: string; checks: number; held: number; people: string[] }[];
  gaps: { question: string; topics: string[]; user: string; at: string; closest: string | null; owner: string }[];
}
