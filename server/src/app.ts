import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHandbook } from "./handbook.js";
import { Recon } from "./harness.js";
import { GeminiVertex, type LLM } from "./llm.js";
import { Store } from "./store.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function build(llm?: LLM) {
  const hb = loadHandbook(process.env.RECON_HANDBOOK ?? resolve(root, "handbook"));
  const store = new Store(process.env.RECON_DATA ?? resolve(root, "data/checks.jsonl"));
  // RECON_NOW pins the clock, e.g. to replay "Friday afternoon" on a Tuesday.
  const fixed = process.env.RECON_NOW ? new Date(process.env.RECON_NOW) : null;
  const recon = new Recon({ hb, llm: llm ?? new GeminiVertex(), store, now: fixed ? () => fixed : undefined });
  return { hb, store, recon };
}
