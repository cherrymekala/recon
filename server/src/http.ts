// Read API for the Recon console (web/), plus POST /api/check for trying it out.
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { build } from "./app.js";
import { buildRadar } from "./radar.js";

const { hb, store, recon } = build();
const app = new Hono();
app.use("/api/*", cors({ origin: ["http://localhost:5173"] }));

app.get("/api/checks", (c) => c.json(store.all()));
app.get("/api/checks/:id", (c) => {
  const r = store.get(c.req.param("id"));
  return r ? c.json(r) : c.json({ error: "not found" }, 404);
});
app.get("/api/radar", (c) => c.json(buildRadar(hb, store.all())));
app.get("/api/handbook", (c) => c.json({ pages: hb.pages, rules: hb.rules, rota: hb.rota }));
app.post("/api/check", async (c) => {
  const body = await c.req.json<{ question?: string; user?: string }>();
  if (!body.question?.trim()) return c.json({ error: "question is required" }, 400);
  return c.json(await recon.check({ question: body.question, user: body.user ?? "console", tool: "recon-console" }));
});
app.post("/api/checks/:id/reply", async (c) => {
  const body = await c.req.json<{ message?: string }>();
  if (!body.message?.trim()) return c.json({ error: "message is required" }, 400);
  return c.json(await recon.reply(c.req.param("id"), body.message));
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`Recon API on http://localhost:${port}`);
