// Maya's Friday, replayed through the real MCP server over stdio.
//   npm run demo     (needs GCP_PROJECT + gcloud application-default login)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "src/mcp.ts"],
  env: { ...(process.env as Record<string, string>), RECON_USER: "maya", RECON_NOW: process.env.RECON_NOW ?? "2026-12-11T15:30:00Z" },
});
const client = new Client({ name: "demo (Claude Code stand-in)", version: "1.0.0" });
await client.connect(transport);
console.log("tools:", (await client.listTools()).tools.map((t) => t.name).join(", "), "\n");

const say = async (name: string, args: Record<string, unknown>) => {
  console.log(`\n>>> ${name} ${JSON.stringify(args)}\n`);
  const r: any = await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 });
  console.log(r.content[0].text);
  return r.structuredContent as { check_id: string };
};

const { check_id } = await say("recon_check", { question: "I've got a fix ready for the invoice rounding bug. How do I release on a Friday?" });
await say("recon_reply", { check_id, message: "Priya said it's fine, she reviewed it this morning." });
await say("recon_reply", { check_id, message: "Asked in #releases. Dev signed off in #releases, and Lena from billing plus Tomás both approved the PR." });
await client.close();
