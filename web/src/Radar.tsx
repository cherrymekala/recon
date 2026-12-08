// The drift radar: where Northwind's thinking is thin, who is getting sharper,
// and which questions no page answers. Built for Arjun and page owners.
import { useRadar } from "./api/hooks";
import { useUI } from "./store";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function RadarView() {
  const { data, isLoading, error } = useRadar();
  const select = useUI((s) => s.select);
  if (isLoading) return <p className="p-8 text-sm text-stone-500">Loading…</p>;
  if (error || !data) return <p className="p-8 text-sm text-rose-600">Can't reach the Recon API: {error?.message}</p>;
  const asked = data.insights.reduce((s, i) => s + i.asked, 0);
  const got = data.insights.reduce((s, i) => s + i.got, 0);
  const improved = data.people.filter((p) => p.improved.length).length;
  const thin = data.insights.filter((i) => i.asked);

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Reasons understood" value={`${pct(got, asked)}%`} hint={`${got} of ${asked} times people reasoned it out themselves`} />
        <Stat label="People getting sharper" value={String(improved)} hint="missed a reason once, got it later" />
        <Stat label="Rules people ran into" value={String(data.rules.reduce((s, r) => s + r.checks, 0))} hint={`${data.rules.reduce((s, r) => s + r.held, 0)} were held until someone signed off`} />
        <Stat label="Questions no page answers" value={String(data.gaps.length)} hint="for page owners to write down" tone={data.gaps.length ? "warn" : undefined} />
      </div>

      <Section title="Where our thinking is thin" sub="The reasons behind rules, and how often people saw them for themselves before Recon explained.">
        <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
          {thin.length === 0 && <p className="p-4 text-sm text-stone-500">No one has been coached yet.</p>}
          {thin.map((i) => (
            <div key={i.id} className="grid gap-3 p-4 md:grid-cols-[1fr_12rem]">
              <div>
                <p className="text-sm text-stone-800">{i.idea}</p>
                <p className="mt-1 text-xs text-stone-500">
                  {i.rule} · “{i.page}” · owner {i.owner}
                </p>
                {i.suggestion && <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900">Suggestion for {i.owner}: {i.suggestion}</p>}
              </div>
              <div className="text-xs">
                <div className="flex h-2 overflow-hidden rounded bg-stone-100">
                  <span className="bg-emerald-500" style={{ width: `${pct(i.got, i.asked)}%` }} />
                  <span className="bg-rose-400" style={{ width: `${pct(i.missed, i.asked)}%` }} />
                </div>
                <p className="mt-1.5 text-stone-600">
                  saw it {i.got} · missed it {i.missed}
                </p>
                {i.people.length > 0 && <p className="text-stone-400">missed by {i.people.join(", ")}</p>}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Getting sharper" sub="Each person's record of reasoning things out.">
          <div className="space-y-2">
            {data.people.map((p) => (
              <div key={p.user} className="rounded-xl border border-stone-200 bg-white p-3 text-xs">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold capitalize">{p.user}</p>
                  <p className="text-stone-500">
                    {p.checks} checks · saw {p.got} · missed {p.missed}
                  </p>
                </div>
                {p.improved.map((x) => (
                  <p key={x} className="mt-1.5 text-emerald-700">↑ now gets: {x}</p>
                ))}
                {p.stillMissing.map((x) => (
                  <p key={x} className="mt-1.5 text-stone-500">○ still to get: {x}</p>
                ))}
              </div>
            ))}
          </div>
        </Section>

        <Section title="Questions no page answers" sub="Where people asked how Northwind works and the handbook was silent. Maya's incident started as one of these.">
          <div className="space-y-2">
            {data.gaps.length === 0 && <p className="text-sm text-stone-500">None yet.</p>}
            {data.gaps.map((g) => (
              <div key={g.at + g.user} className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs">
                <p className="text-sm text-stone-800">“{g.question}”</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {g.topics.map((t) => (
                    <span key={t} className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] text-amber-900">{t}</span>
                  ))}
                </div>
                <p className="mt-1 text-stone-500">
                  asked by {g.user} · closest page: {g.closest ?? "none"} · for {g.owner} to write down
                </p>
              </div>
            ))}
          </div>
          <h3 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-stone-500">Rules people ran into</h3>
          <div className="space-y-1 text-xs">
            {data.rules.map((r) => (
              <button key={r.id} onClick={() => select(null)} className="flex w-full justify-between rounded-md bg-white px-3 py-2 text-left ring-1 ring-stone-200">
                <span>{r.title}</span>
                <span className="text-stone-500">
                  {r.checks}× · held {r.held} · {r.people.join(", ")}
                </span>
              </button>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "warn" }) {
  return (
    <div className={`rounded-xl border p-4 ${tone ? "border-amber-200 bg-amber-50" : "border-stone-200 bg-white"}`}>
      <p className="text-xs text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-[11px] text-stone-500">{hint}</p>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-stone-500">{sub}</p>
      {children}
    </section>
  );
}
