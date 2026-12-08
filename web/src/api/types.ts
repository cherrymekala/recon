// Mirrors server/src/harness.ts CheckRecord.
export type Decision = "hold" | "warn" | "clear";
export interface Requirement { id: string; label: string; met: boolean; evidence?: string; note?: string }
export interface Span { name: string; kind: "retrieval" | "llm" | "rule" | "guard"; ms: number; status: "ok" | "flagged" | "error"; detail: unknown }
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
  questions: string[];
  reply: string;
  replySource: "model" | "model-retry" | "fallback";
  turns: { role: "user" | "recon"; text: string; at: string; decision?: Decision }[];
  spans: Span[];
  model: string;
}
export interface Handbook { pages: { id: string; title: string; owner: string; updated: string }[] }
