// Every check is appended to a JSONL file that the MCP server and the HTTP API
// both read, so the UI shows what happened in someone's own AI tool.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { CheckRecord } from "./harness.js";

export class Store {
  constructor(private file: string) {
    mkdirSync(dirname(file), { recursive: true });
  }
  save(rec: CheckRecord) {
    appendFileSync(this.file, JSON.stringify(rec) + "\n");
  }
  /** Latest version of each check, newest first. */
  all(): CheckRecord[] {
    if (!existsSync(this.file)) return [];
    const byId = new Map<string, CheckRecord>();
    for (const line of readFileSync(this.file, "utf8").split("\n"))
      if (line.trim()) {
        const r = JSON.parse(line) as CheckRecord;
        byId.set(r.id, r);
      }
    return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  get(id: string) {
    return this.all().find((r) => r.id === id);
  }
}
