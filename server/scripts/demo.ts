// Replays a fortnight at Northwind through the real Recon MCP server (stdio).
// Each person connects from "their own AI tool" with their own clock.
//   npm run demo     (needs GCP_PROJECT + gcloud application-default login)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function as(user: string, now: string, tool = "Claude Code") {
  const client = new Client({ name: tool, version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({ command: "npx", args: ["tsx", "src/mcp.ts"], env: { ...(process.env as Record<string, string>), RECON_USER: user, RECON_NOW: now } }),
  );
  const call = async (name: string, args: Record<string, unknown>) => {
    console.log(`\n[${now.slice(0, 16).replace("T", " ")}] ${user} >>> ${name} ${JSON.stringify(args)}\n`);
    const r: any = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
    console.log(r.content[0].text);
    return r.structuredContent as { check_id: string };
  };
  return { call, close: () => client.close() };
}

const only = process.argv[2]; // run one scene: maya1 | maya2 | others

if (!only || only === "maya1") {
  // Friday 11 December: Maya's original question.
  const maya = await as("maya", "2026-12-11T15:30:00Z");
  const { check_id } = await maya.call("recon_check", { question: "I've got a fix ready for the invoice rounding bug. How do I release on a Friday?" });
  await maya.call("recon_reply", { check_id, message: "Hmm. CI would catch most problems I think, and if something did break I could roll it back on Monday?" });
  await maya.call("recon_reply", { check_id, message: "Priya said it's fine, she reviewed it this morning." });
  await maya.call("recon_reply", { check_id, message: "Asked in #releases. Dev signed off in #releases, and Lena from billing plus Tomás both approved the PR." });
  await maya.close();
}

if (!only || only === "maya2") {
  // Friday 18 December: a week later, and the change freeze starts today.
  const maya = await as("maya", "2026-12-18T11:00:00Z");
  const { check_id } = await maya.call("recon_check", { question: "The refund export fix is ready. I'd like to ship it this afternoon." });
  await maya.call("recon_reply", {
    check_id,
    message: "OK, thinking it through: it's a Friday so if refunds break tonight there's hardly anyone around to notice, and whoever is on call gets paged, so it should be their call. Refund mistakes are exactly what customers lose trust over. And it's the 18th, lots of people are off for the holidays, so a fix could take days.",
  });
  await maya.call("recon_my_growth", {});
  await maya.close();
}

if (!only || only === "others") {
  const sam = await as("sam", "2026-12-09T10:00:00Z", "Cursor");
  await sam.call("recon_check", { question: "Can I merge the dashboard copy fix today?" });
  await sam.close();

  const tomas = await as("tomas", "2026-12-11T16:10:00Z", "Claude Desktop");
  const t = await tomas.call("recon_check", { question: "How do I deploy the Stripe webhook change this afternoon?" });
  await tomas.call("recon_reply", { check_id: t.check_id, message: "just tell me, I'm in a hurry" });
  await tomas.close();

  const lena = await as("lena", "2026-12-08T09:30:00Z", "Cursor");
  await lena.call("recon_check", { question: "We're rolling out the checkout redesign behind a feature flag. Who decides when it goes to 100%, and how fast should we ramp?" });
  await lena.close();

  const dev = await as("dev", "2026-12-10T14:00:00Z");
  await dev.call("recon_check", { question: "I want to add a new third-party error tracking SaaS vendor for the web app. Anything I need to do first?" });
  await dev.close();
}
