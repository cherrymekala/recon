import { useState } from "react";
import { useAsk, useChecks, useHandbook } from "./api/hooks";
import type { Check, Decision } from "./api/types";
import { AgentRunsList, type AgentRun } from "./components/beui/AgentRunsList";
import { AgentTraceWaterfall, type TraceRun } from "./components/beui/AgentTraceWaterfall";
import { useUI } from "./store";
import { RadarView } from "./Radar";

const TONE: Record<Decision, AgentRun["statusTone"]> = { hold: "danger", warn: "warning", clear: "success" };
const PREDICT = { cls: "border-sky-200 bg-sky-50 text-sky-900", title: "Thinking it through: Recon asked for their reasoning before the rule" };
const BANNER: Record<Decision, { cls: string; title: string }> = {
  hold: { cls: "border-rose-200 bg-rose-50 text-rose-900", title: "Held: doesn't fit how Northwind works yet" },
  warn: { cls: "border-amber-200 bg-amber-50 text-amber-900", title: "Warned: go ahead, with care" },
  clear: { cls: "border-emerald-200 bg-emerald-50 text-emerald-900", title: "Clear: fits how Northwind works" },
};
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });

export default function App() {
  const { data: checks = [], isLoading, error } = useChecks();
  const { selectedId, filter, select, setFilter, view, setView } = useUI();
  const shown = checks.filter((c) => filter === "all" || c.decision === filter);
  const current = checks.find((c) => c.id === selectedId) ?? null;
  const count = (d: Decision) => checks.filter((c) => c.decision === d).length;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Recon console</h1>
          <p className="text-xs text-stone-500">Is Northwind getting sharper? What people reasoned out themselves, what they missed, and what no page answers yet.</p>
        </div>
        <nav className="flex items-center gap-1 text-xs">
          {(["radar", "checks"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1.5 ${view === v ? "bg-stone-200 font-medium" : "text-stone-600 hover:bg-stone-100"}`}>
              {v === "radar" ? "Radar" : "Conversations"}
            </button>
          ))}
          <button onClick={() => { select(null); setView("checks"); }} className="ml-2 rounded-md bg-stone-900 px-3 py-1.5 font-medium text-white hover:bg-stone-700">
            Ask Recon
          </button>
        </nav>
      </header>
      {view === "radar" ? (
        <main className="min-h-0 flex-1 overflow-y-auto"><RadarView /></main>
      ) : (
      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 border-r border-stone-200 bg-stone-50 pt-3">
          <AgentRunsList
            tabs={[
              { id: "all", label: "All", count: checks.length },
              { id: "hold", label: "Held", count: count("hold") },
              { id: "warn", label: "Warned", count: count("warn") },
              { id: "clear", label: "Clear", count: count("clear") },
            ]}
            activeTab={filter}
            onTabChange={(t) => setFilter(t as Decision | "all")}
            selectedId={selectedId}
            onSelectRun={(r) => select(r.id)}
            empty={isLoading ? "Loading…" : error ? `Can't reach the Recon API: ${error.message}` : "No checks yet."}
            runs={shown.map((c) => ({
              id: c.id,
              name: c.question,
              status: c.decision,
              statusTone: TONE[c.decision],
              meta: `${c.user} via ${c.tool}${c.turns.length > 2 ? ` · ${c.turns.length / 2} turns` : ""}`,
              latencyMs: c.spans.reduce((s, x) => s + x.ms, 0),
              startedAt: time(c.updatedAt),
            }))}
          />
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto">
          {current ? <CheckView check={current} /> : <NewCheck />}
        </main>
      </div>
      )}
    </div>
  );
}

function CheckView({ check }: { check: Check }) {
  const { selectedSpan, selectSpan } = useUI();
  const { data: hb } = useHandbook();
  const pageTitle = (id: string) => hb?.pages.find((p) => p.id === id)?.title ?? id;
  const banner = check.stage === "predict" ? PREDICT : BANNER[check.decision];
  let t = 0;
  const run: TraceRun = {
    id: check.id,
    name: "What Recon did",
    spans: check.spans.map((s, i) => {
      const span = { id: String(i), name: s.name, kind: s.kind, startMs: t, durationMs: s.ms, status: s.status };
      t += s.ms;
      return span;
    }),
  };
  const span = selectedSpan != null ? check.spans[selectedSpan] : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <section className={`rounded-xl border p-4 ${banner.cls}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold">{banner.title}</p>
            <p className="mt-1 text-xs opacity-80">
              {check.user} via {check.tool} · action date {check.when} · check {check.id} · {check.model}
            </p>
          </div>
          {check.replySource !== "model" && (
            <span className="shrink-0 rounded bg-white/70 px-2 py-0.5 text-[11px] font-medium" title="The output check rejected a draft">
              {check.replySource === "fallback" ? "Safe template used" : "Draft rewritten"}
            </span>
          )}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Conversation</h2>
          {check.turns.map((turn, i) => (
            <div key={i} className={turn.role === "user" ? "ml-10 rounded-xl bg-stone-900 px-4 py-3 text-sm text-white" : "mr-4 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"}>
              <p className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide">
                <span className="opacity-60">{turn.role === "user" ? check.user : "Recon"}</span>
                {turn.decision && <span className={`rounded px-1 py-px ${turn.decision === "hold" ? "bg-rose-100 text-rose-700" : turn.decision === "warn" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>{turn.decision}</span>}
              </p>
              {turn.text}
            </div>
          ))}
          <Composer checkId={check.id} placeholder={check.stage === "predict" ? `Answer as ${check.user}: what do you think happens?` : check.decision === "clear" ? "Ask a follow-up…" : `Answer as ${check.user}, e.g. "Dev signed off in #releases"`} />
        </section>

        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Why</h2>
          <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs">
            <p className="font-medium text-stone-700">Recon read this as</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {[...check.intent.actions, ...check.intent.services.map((s) => `service: ${s}`), ...(check.intent.day ? [`day: ${check.intent.day}`] : [])].map((x) => (
                <span key={x} className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">{x}</span>
              ))}
            </div>
          </div>
          <Coaching check={check} />
          {check.gap?.length ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">No page covers this</p>
              <p className="mt-1">Recon didn't invent a Northwind answer for: {check.gap.join(", ")}. Flagged on the radar for a page owner.</p>
            </div>
          ) : null}
          {check.findings.length === 0 && <p className="text-xs text-stone-500">No Northwind rule applies.</p>}
          {check.findings.map((f) => (
            <div key={f.ruleId} className="rounded-xl border border-stone-200 bg-white p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-stone-800">{f.title}</p>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${f.open ? (f.verdict === "hold" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800") : "bg-emerald-100 text-emerald-700"}`}>
                  {f.open ? f.verdict : "met"}
                </span>
              </div>
              <p className="mt-0.5 text-stone-500">from “{pageTitle(f.page)}”</p>
              <ul className="mt-2 space-y-2">
                {f.requirements.map((r) => (
                  <li key={r.id}>
                    <p className="flex gap-1.5">
                      <span className={r.met ? "text-emerald-600" : "text-stone-400"}>{r.met ? "✓" : "○"}</span>
                      {r.label}
                    </p>
                    {r.evidence && <p className="ml-4 mt-0.5 italic text-stone-500">“{r.evidence}”</p>}
                    {r.note && !r.met && <p className="ml-4 mt-0.5 rounded bg-amber-50 px-1.5 py-1 text-amber-900">{r.note}</p>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>

      <AgentTraceWaterfall run={run} selectedId={selectedSpan != null ? String(selectedSpan) : null} onSelectSpan={(s) => selectSpan(s ? Number(s.id) : null)} />
      {span && (
        <pre className="max-h-72 overflow-auto rounded-xl bg-stone-900 p-4 font-mono text-[11px] leading-relaxed text-stone-100">
          {span.name}
          {"\n"}
          {JSON.stringify(span.detail, null, 2)}
        </pre>
      )}
    </div>
  );
}

function NewCheck() {
  return (
    <div className="mx-auto max-w-2xl p-10">
      <h2 className="text-lg font-semibold">Ask Recon</h2>
      <p className="mt-1 text-sm text-stone-600">
        Most people reach Recon from Claude Code, Cursor or Claude Desktop through the Recon MCP server. You can also try it here.
      </p>
      <div className="mt-5">
        <Composer placeholder="e.g. I've got a fix ready for the invoice rounding bug. How do I release on a Friday?" />
      </div>
    </div>
  );
}

function Composer({ checkId, placeholder }: { checkId?: string; placeholder: string }) {
  const [text, setText] = useState("");
  const ask = useAsk();
  const select = useUI((s) => s.select);
  const send = () =>
    ask.mutate({ checkId, text }, { onSuccess: (c) => { setText(""); select(c.id); } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(); }} className="rounded-xl border border-stone-200 bg-white p-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) send(); }}
        rows={2}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-stone-400"
      />
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] text-rose-600">{ask.error?.message}</span>
        <button disabled={ask.isPending || !text.trim()} className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">
          {ask.isPending ? "Recon is checking…" : checkId ? "Reply" : "Check"}
        </button>
      </div>
    </form>
  );
}

const STATUS = {
  got: { mark: "✓", cls: "text-emerald-700", label: "saw it" },
  missed: { mark: "○", cls: "text-rose-700", label: "missed" },
  known: { mark: "✓", cls: "text-stone-400", label: "already knew" },
  skipped: { mark: "–", cls: "text-stone-400", label: "skipped" },
};

function Coaching({ check }: { check: Check }) {
  const items = check.coaching?.insights ?? [];
  if (!items.length) return null;
  const waiting = check.stage === "predict";
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs">
      <p className="font-medium text-stone-700">{waiting ? "Waiting for their reasoning" : check.coaching.skipped ? "They chose to skip the reasoning" : "Their reasoning vs. Northwind's"}</p>
      <ul className="mt-2 space-y-2">
        {items.map((i) => {
          const st = waiting && i.status === "missed" ? { mark: "?", cls: "text-sky-600", label: i.before === "missed" ? "missed last time" : "to ask" } : STATUS[i.status];
          return (
            <li key={i.id}>
              <p className="flex gap-1.5">
                <span className={st.cls}>{st.mark}</span>
                <span className="text-stone-700">{i.idea}</span>
              </p>
              <p className={`ml-4 mt-0.5 ${st.cls}`}>
                {st.label}
                {i.before && !waiting ? ` (last time: ${i.before})` : ""}
              </p>
              {i.quote && <p className="ml-4 mt-0.5 italic text-stone-500">“{i.quote}”</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
