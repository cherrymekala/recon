// Loads Northwind's handbook: markdown pages whose frontmatter carries the
// machine-readable rules. Prose and rule live on the same page, so the rule
// someone reads and the rule Recon enforces cannot drift apart.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { z } from "zod";

export const ACTIONS = [
  "release",
  "merge_to_main",
  "deploy",
  "hotfix",
  "db_migration",
  "add_vendor",
  "other",
] as const;
export type Action = (typeof ACTIONS)[number];
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

const Requirement = z.object({
  id: z.string(),
  label: z.string(),
  // Who must have given it: "oncall", "team:<name>" or "person:<name>". Checked in code.
  signer: z.string().optional(),
  min_people: z.number().int().positive().optional(),
});
const Rule = z.object({
  id: z.string(),
  title: z.string(),
  when: z.object({
    actions: z.array(z.enum(ACTIONS)),
    days: z.array(z.enum(DAYS)).optional(),
    services: z.array(z.string()).optional(),
    date_from: z.string().optional(), // "MM-DD", inclusive, may wrap the year
    date_to: z.string().optional(),
  }),
  requires: z.array(Requirement).default([]),
  verdict: z.enum(["hold", "warn"]),
  forbid_advice: z.array(z.string()).default([]),
  // The reasons behind the rule: what someone should understand, not just obey.
  insights: z.array(z.object({ id: z.string(), idea: z.string() })).default([]),
  questions: z.array(z.string()).default([]),
});
export type Rule = z.infer<typeof Rule> & { page: string };

const RotaEntry = z.object({
  week_of: z.coerce.string(),
  engineer: z.string(),
  slack: z.string(),
});
export type RotaEntry = z.infer<typeof RotaEntry>;

export interface Page {
  id: string;
  title: string;
  owner: string;
  updated: string;
  body: string;
}

export interface Handbook {
  pages: Page[];
  rules: Rule[];
  rota: RotaEntry[];
  services: Record<string, string[]>; // service -> words that imply it
  teams: Record<string, string[]>;
}

export function loadHandbook(dir: string): Handbook {
  const pages: Page[] = [];
  const rules: Rule[] = [];
  const rota: RotaEntry[] = [];
  const services: Record<string, string[]> = {};
  const teams: Record<string, string[]> = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
    const { data, content } = matter(readFileSync(join(dir, file), "utf8"));
    const id = String(data.id ?? file.replace(/\.md$/, ""));
    pages.push({
      id,
      title: String(data.title ?? id),
      owner: String(data.owner ?? ""),
      updated: data.updated instanceof Date ? data.updated.toISOString().slice(0, 10) : String(data.updated ?? ""),
      body: content.trim(),
    });
    for (const [k, v] of Object.entries(data.services ?? {})) services[k] = (v as string[]).map(String);
    for (const [k, v] of Object.entries(data.teams ?? {})) teams[k] = (v as string[]).map(String);
    for (const r of data.rules ?? []) rules.push({ ...Rule.parse(r), page: id });
    for (const e of data.rota ?? [])
      rota.push(RotaEntry.parse({ ...e, week_of: e.week_of instanceof Date ? e.week_of.toISOString().slice(0, 10) : e.week_of }));
  }
  return { pages, rules, rota, services, teams };
}

/** On-call engineer for the week containing `date` (weeks start on Monday). */
export function onCallFor(hb: Handbook, date: Date): RotaEntry | undefined {
  const day = date.toISOString().slice(0, 10);
  return [...hb.rota].sort((a, b) => a.week_of.localeCompare(b.week_of)).filter((e) => e.week_of <= day).at(-1);
}

/** Plain term-overlap search: small handbook, so no vector store needed. */
export function searchHandbook(hb: Handbook, query: string, limit = 3): { page: Page; score: number; excerpt: string }[] {
  const terms = query.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  return hb.pages
    .map((page) => {
      const text = `${page.title} ${page.body}`.toLowerCase();
      const score = terms.reduce((s, t) => s + (text.split(t).length - 1), 0);
      const para = page.body.split(/\n\n+/).find((p) => terms.some((t) => p.toLowerCase().includes(t))) ?? page.body.slice(0, 300);
      return { page, score, excerpt: para.slice(0, 500) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
