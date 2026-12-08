// Stand-in for @beui-pro/agent-traces-runs (same idea: runs with status, latency, filter tabs).
export interface AgentRun {
  id: string;
  name: string;
  status: string;
  statusTone: "danger" | "warning" | "success";
  meta: string;
  latencyMs: number;
  startedAt: string;
}

const TONE = {
  danger: "bg-rose-50 text-rose-700 ring-rose-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

export function AgentRunsList(props: {
  runs: readonly AgentRun[];
  tabs: readonly { id: string; label: string; count: number }[];
  activeTab: string;
  onTabChange: (id: string) => void;
  selectedId?: string | null;
  onSelectRun: (run: AgentRun) => void;
  empty?: string;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 border-b border-stone-200 px-3 pb-2">
        {props.tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => props.onTabChange(t.id)}
            className={`rounded-md px-2 py-1 text-xs ${props.activeTab === t.id ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"}`}
          >
            {t.label} <span className="opacity-60">{t.count}</span>
          </button>
        ))}
      </div>
      <ul className="flex-1 overflow-y-auto">
        {props.runs.length === 0 && <li className="p-4 text-sm text-stone-500">{props.empty ?? "No runs yet."}</li>}
        {props.runs.map((r) => (
          <li key={r.id}>
            <button
              onClick={() => props.onSelectRun(r)}
              className={`w-full border-b border-stone-100 px-3 py-3 text-left hover:bg-stone-50 ${props.selectedId === r.id ? "bg-white shadow-[inset_3px_0_0_#1c1917]" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ring-1 ${TONE[r.statusTone]}`}>{r.status}</span>
                <span className="text-[11px] text-stone-400">{r.startedAt}</span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-sm text-stone-800">{r.name}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                {r.meta} · {(r.latencyMs / 1000).toFixed(1)} s
              </p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
