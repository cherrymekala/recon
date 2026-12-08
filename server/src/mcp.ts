// Recon MCP server (stdio). This is the only way people reach the harness.
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { build } from "./app.js";
import { searchHandbook } from "./handbook.js";
import type { CheckRecord } from "./harness.js";
import { buildLedger } from "./behaviour.js";

const { hb, recon, store } = build();
const server = new McpServer(
  { name: "recon", version: "0.1.0" },
  {
    instructions:
      "Recon knows how Northwind works and helps people reason, not just comply. Before you advise on releasing, merging to main, deploying, hotfixes, database migrations or adding vendors, call recon_check with the person's question in their own words. Show Recon's reply to the person as it is. If Recon asks them to think something through (stage predict), do not answer for them or hint: pass their own reply to recon_reply. Do not override a HOLD. Pass sign-offs and other progress to recon_reply too.",
  },
);

const user = process.env.RECON_USER ?? "unknown";
const tool = () => server.server.getClientVersion()?.name ?? "mcp";

function render(r: CheckRecord) {
  const open = r.findings.filter((f) => f.open);
  const head = `Recon ${r.decision.toUpperCase()} · check ${r.id}${open.length ? ` · open: ${open.map((f) => f.title).join("; ")}` : ""}`;
  const tail =
    r.stage === "predict"
      ? `\n\n(Recon is asking the person to reason this out. Show them the question, do not answer it for them, and pass their own reply to recon_reply with check_id "${r.id}".)`
      : r.decision === "clear"
        ? ""
        : `\n\n(Pass the person's answers or progress to recon_reply with check_id "${r.id}".)`;
  return {
    content: [{ type: "text" as const, text: `${head}\n\n${r.reply}${tail}` }],
    structuredContent: {
      check_id: r.id,
      decision: r.decision,
      stage: r.stage,
      open_requirements: open.flatMap((f) => f.requirements.filter((q) => !q.met).map((q) => q.label)),
      questions: r.questions,
      pages: [...new Set(r.findings.map((f) => f.page))],
    },
  };
}

const output = {
  check_id: z.string(),
  decision: z.enum(["hold", "warn", "clear"]),
  stage: z.enum(["predict", "act"]),
  open_requirements: z.array(z.string()),
  questions: z.array(z.string()),
  pages: z.array(z.string()),
};

server.registerTool(
  "recon_check",
  {
    title: "Check with Recon",
    description: "Check a question or plan against how Northwind works (release rules, on-call, decisions, goals). Returns a verdict (hold / warn / clear), the reason, and questions to think through.",
    inputSchema: {
      question: z.string().describe("The person's question or plan, in their words"),
      services: z.array(z.string()).optional().describe("Services the change touches, if known, e.g. ['billing']"),
    },
    outputSchema: output,
  },
  async ({ question, services }) => render(await recon.check({ question, services, user, tool: tool() })),
);

server.registerTool(
  "recon_reply",
  {
    title: "Reply to Recon",
    description: "Continue a Recon check: pass the person's answers or progress, e.g. 'Dev signed off in #releases'. Recon re-checks the requirements.",
    inputSchema: { check_id: z.string(), message: z.string() },
    outputSchema: output,
  },
  async ({ check_id, message }) => render(await recon.reply(check_id, message)),
);

server.registerTool(
  "recon_my_growth",
  {
    title: "What I've learned with Recon",
    description: "Shows the person which of Northwind's reasons they have shown they understand, which they missed, and which they missed before and now get.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => {
    const ledger = Object.values(buildLedger(store.all(), user));
    if (!ledger.length) return { content: [{ type: "text", text: "Nothing yet. Recon starts a record the first time it asks you to reason something through." }] };
    const line = (e: (typeof ledger)[number]) => `- ${e.idea} (${e.history.map((h) => h.status).join(" → ")})`;
    const got = ledger.filter((e) => e.state === "got");
    const missed = ledger.filter((e) => e.state === "missed");
    return { content: [{ type: "text", text: [`You understand (${got.length}):`, ...got.map(line), "", `Still to get (${missed.length}):`, ...missed.map(line)].join("\n") }] };
  },
);

server.registerTool(
  "recon_handbook",
  {
    title: "Search Northwind's handbook",
    description: "Find the Northwind handbook pages relevant to a topic.",
    inputSchema: { query: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ query }) => {
    const hits = searchHandbook(hb, query);
    const text = hits.length ? hits.map((h) => `## ${h.page.title} (northwind://handbook/${h.page.id})\n${h.excerpt}`).join("\n\n") : "No page matches.";
    return { content: [{ type: "text", text }] };
  },
);

server.registerResource(
  "handbook",
  new ResourceTemplate("northwind://handbook/{id}", {
    list: async () => ({ resources: hb.pages.map((p) => ({ uri: `northwind://handbook/${p.id}`, name: p.title, mimeType: "text/markdown" })) }),
  }),
  { title: "Northwind handbook page", mimeType: "text/markdown" },
  async (uri, { id }) => {
    const p = hb.pages.find((x) => x.id === id);
    if (!p) throw new Error(`No page ${id}`);
    return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: `# ${p.title}\nOwner: ${p.owner} · updated ${p.updated}\n\n${p.body}` }] };
  },
);

await server.connect(new StdioServerTransport());
