// Stand-in for @beui-pro/agent-traces-waterfall (same prop names, subset).
import type { ReactNode } from "react";

export type TraceSpanKind = "retrieval" | "llm" | "rule" | "guard" | "coach";
export interface TraceSpan {
  id: string;
  name: string;
  kind: TraceSpanKind;
  startMs: number;
  durationMs: number;
  status: "ok" | "flagged" | "error";
}
export interface TraceRun { id: string; name: string; spans: TraceSpan[] }

const KIND: Record<TraceSpanKind, { label: string; bar: string; pill: string }> = {
  retrieval: { label: "Handbook", bar: "bg-sky-400", pill: "bg-sky-50 text-sky-700" },
  llm: { label: "Model", bar: "bg-violet-400", pill: "bg-violet-50 text-violet-700" },
  rule: { label: "Rule", bar: "bg-amber-400", pill: "bg-amber-50 text-amber-800" },
  guard: { label: "Guard", bar: "bg-rose-400", pill: "bg-rose-50 text-rose-700" },
  coach: { label: "Coach", bar: "bg-emerald-400", pill: "bg-emerald-50 text-emerald-700" },
};

export function AgentTraceWaterfall(props: {
  run: TraceRun;
  defaultSelectedId?: string | null;
  selectedId?: string | null;
  onSelectSpan?: (span: TraceSpan | null) => void;
  formatDuration?: (ms: number) => string;
  headerAction?: ReactNode;
  framed?: boolean;
}) {
  const { run, onSelectSpan, headerAction, framed = true } = props;
  const fmt = props.formatDuration ?? ((ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`));
  const total = Math.max(1, ...run.spans.map((s) => s.startMs + s.durationMs));
  return (
    <div className={framed ? "rounded-xl border border-stone-200 bg-white p-4" : ""}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{run.name}</h3>
        <div className="flex items-center gap-3 text-xs text-stone-500">
          {run.spans.length} steps · {fmt(total)}
          {headerAction}
        </div>
      </div>
      <ol className="space-y-1">
        {run.spans.map((s) => {
          const k = KIND[s.kind];
          const active = props.selectedId === s.id;
          return (
            <li key={s.id}>
              <button
                onClick={() => onSelectSpan?.(active ? null : s)}
                className={`grid w-full grid-cols-[11rem_4.5rem_1fr_3.5rem] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-stone-50 ${active ? "bg-stone-100" : ""}`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span className={`size-1.5 shrink-0 rounded-full ${s.status === "ok" ? "bg-emerald-500" : s.status === "flagged" ? "bg-amber-500" : "bg-rose-600"}`} />
                  {s.name}
                </span>
                <span className={`rounded px-1.5 py-0.5 text-center text-[10px] font-medium ${k.pill}`}>{k.label}</span>
                <span className="relative h-2 rounded bg-stone-100">
                  <span
                    className={`absolute inset-y-0 rounded ${k.bar}`}
                    style={{ left: `${(s.startMs / total) * 100}%`, width: `max(3px, ${(s.durationMs / total) * 100}%)` }}
                  />
                </span>
                <span className="text-right font-mono text-stone-500">{fmt(s.durationMs)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
