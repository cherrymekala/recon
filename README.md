# Recon

Recon is an assistant that knows how Northwind works. People reach it through an MCP server
from the AI tool they already use (Claude Code, Cursor, Claude Desktop). It notices when someone
is about to do something that doesn't fit, tells them, and helps them think it through.

This repo builds a small piece of it end to end: the MCP server, a harness around Gemini, a
**Guardrails** layer done properly, and one screen showing what Recon did and why.

![Recon console: Maya's Friday release, held twice, then cleared](docs/console.png)

## Maya's Friday, replayed

`npm run demo` starts a real MCP client, connects to the Recon MCP server over stdio and plays
Maya's afternoon with the clock pinned to Friday 11 December 2026, 15:30. The full output is in
[docs/demo-transcript.txt](docs/demo-transcript.txt). In short:

1. **Maya:** *"I've got a fix ready for the invoice rounding bug. How do I release on a Friday?"*
   **Recon: HOLD.** Two rules apply: Friday releases need on-call sign-off, and billing changes
   need two reviewers ("invoice" maps to the billing service). Recon names the person to ask
   (Dev Patel, on call that week, `@dev`), says waiting until Monday is a fine outcome, and asks:
   *"If this breaks at 7pm tonight, who notices first, and who fixes it?"*
2. **Maya:** *"Priya said it's fine, she reviewed it this morning."*
   **Recon: still HOLD.** Priya isn't on call this week, and one review isn't two. One of them must
   come from the billing team. This is decided in code, not by the model.
3. **Maya:** *"Dev signed off in #releases, and Lena from billing plus Tomás both approved the PR."*
   **Recon: CLEAR.** Now it gives the steps: green CI, merge, post in `#releases`, and how to roll back.

The answer Maya originally got ("just merge to main, CI will deploy it") can't get through:
the output check rejects it, and a test proves it.

## The idea

Arjun asked for something that *controls* the model, not just a better prompt. My working
definition: **the model handles language, code handles decisions.** A prompt can ask a model
to follow a rule. Only code outside the model can guarantee it.

```mermaid
flowchart LR
    U["Maya's AI tool<br/>(Claude Code, Cursor…)"] <-->|MCP: recon_check / recon_reply| M[Recon MCP server]
    M --> H
    subgraph H[Recon harness]
        direction LR
        R[Retrieve<br/>handbook pages] --> I[Read intent<br/>LLM + keywords] --> E[Match rules<br/>code] --> V[Check evidence<br/>LLM proposes, code verifies] --> D[Decide<br/>code] --> W[Draft reply<br/>LLM + behaviour prompt] --> O[Check output<br/>code]
        O -- fails --> W
    end
    O --> M
    H --> S[(checks.jsonl)] --> C[Recon console]
    K[(Northwind handbook<br/>markdown + rules in frontmatter)] --> H
```

### Where the knowledge comes from

Northwind's handbook is a set of short markdown pages ([handbook/](handbook)): how we release,
on-call, goals, decision log. Each page carries its rules in YAML frontmatter, next to the prose
that explains them:

```yaml
- id: friday-signoff
  title: Friday releases need on-call sign-off
  when: { actions: [release, merge_to_main, deploy, hotfix], days: [fri] }
  requires:
    - id: oncall_signoff
      label: Written sign-off from this week's on-call engineer in #releases
      signer: oncall          # checked against the rota on the on-call page
  verdict: hold
  forbid_advice: ["just merge", "ci will deploy", "merge (it )?(straight )?to main"]
  questions:
    - If this breaks at 7pm tonight, who notices first, and who fixes it?
```

The rule people read and the rule Recon enforces live in the same file, so they can't drift
apart, and whoever owns the page owns the rule. The on-call rota and team lists are data on the
same pages, so "who is on call on 11 December?" has an exact answer.

### The Guardrails layer (the one I built properly)

[server/src/guardrails.ts](server/src/guardrails.ts). Four checkpoints. Each one either is code
or ends in code.

| Step | Who does it | Control |
|---|---|---|
| **Read intent** | Gemini with a JSON schema reads the question into `{actions, services, day, date}`. A keyword reader runs too. | The two readings are merged as a **union**. Either reader can add a concern; neither can remove one. If the model is down or misses "Friday", the keywords still catch it. Fail closed. |
| **Match rules** | Pure functions over the typed intent and the date the action will happen ("on a Friday", asked on a Tuesday, means the coming Friday). | Deterministic and unit-tested, including the December freeze that wraps the year end. |
| **Check evidence** | The model proposes which requirements the person says are done, with a verbatim quote and the people named. | Code accepts a claim only if the quote really is in their message, the named person is on call that week (rota), it includes someone from the right team, and enough distinct people are named. "Priya said it's fine" fails on two counts. If the model call fails, nothing is accepted. |
| **Check output** | The model drafts the reply from the verdict, the pages and the coaching questions. | Before anyone sees it, code checks it: no forbidden advice (e.g. "just merge") unless the sentence puts it behind the condition, it names the page it relies on, and a HOLD must ask at least one question. A failing draft goes back to the model with the violations. If it fails twice, Recon sends a safe template built from the rules. |

Every step is recorded as a span with its inputs and result. The console shows that trace,
so "why did Recon say that?" always has an answer.

**Hold, warn or ask?** Each rule says which. Recon never blocks anything itself; it can't, since
it only speaks through the person's AI tool. A *hold* means: Recon won't give the steps, says
exactly what unblocks it and who to ask, and asks questions. *Warn* answers and flags the
concern. The MCP server's instructions tell the host AI not to override a hold. The real block
belongs in CI (see Safety below).

### Behaviour (sketched, partly in place)

The reply prompt ([server/src/harness.ts](server/src/harness.ts)) already does the minimum: lead with the one thing
that matters and why it exists at Northwind (linked to the goals page), name who to ask, ask one
or two of the rule's coaching questions, and accept "wait until Monday" as a good outcome.
With more time:

- **Ask before telling.** For people new to an area, ask the coaching question first and
  reveal the rule after they answer, then give feedback on their answer.
- **Per-person memory.** Track which rules someone has met before. Explain fully the first
  time, keep it to one line after that, so experienced people aren't lectured.
- **Goals as a lens.** For open questions ("should I build X?"), check the idea against the
  goals and the decision log, not just against rules.

### Safety (sketched)

- **Data boundaries.** Classify what goes to the model. Strip secrets and customer data from
  questions before the LLM call, using a scanner in the harness, not a prompt.
- **Identity.** Today `RECON_USER` comes from the MCP config. A real version would put the
  MCP server behind company SSO (MCP over HTTP with OAuth), so the log shows who really asked
  and rules can depend on role (e.g. only Arjun can approve a freeze exception, already modelled
  as `signer: person:Arjun`).
- **Enforcement where it matters.** Recon advises; CI enforces. The same rule files could drive a
  merge check that requires a Recon `clear` (or the sign-off itself) on Friday merges, so
  ignoring Recon isn't a way around the rule.
- **Prompt injection.** Handbook pages are trusted; anything else Recon reads, such as PR text or
  Slack, is data, never instructions. The evidence check already refuses quotes that aren't in
  the user's own words.

## What's in the repo

```
handbook/          Northwind's pages (markdown) with rules, rota, teams, service aliases in frontmatter
server/src/
  handbook.ts      loads pages, rules, rota; on-call lookup; simple search
  guardrails.ts    intent, rule matching, evidence + signer checks, output check
  harness.ts       the pipeline, behaviour prompt, retry and fallback, trace spans
  llm.ts           Gemini on Vertex AI (REST, JSON schema output, timeouts) + scripted model for tests
  mcp.ts           MCP server: recon_check, recon_reply, recon_handbook + handbook pages as resources
  http.ts          small API for the console
server/test/       16 tests for the guardrails and harness, no network
server/scripts/demo.ts   Maya's Friday through a real MCP client
web/               Recon console: React, Zustand (UI state), TanStack Query (API, polling)
data/checks.jsonl  the log both the MCP server and the console read (has the demo run in it)
```

### MCP surface

| Tool | What it does |
|---|---|
| `recon_check(question, services?)` | Checks a question or plan. Returns the reply plus structured output: `decision`, `open_requirements`, `questions`, `pages`, `check_id`. |
| `recon_reply(check_id, message)` | Continues a check with the person's answers or progress. Requirements are re-checked. |
| `recon_handbook(query)` | Searches the handbook. |
| resources `northwind://handbook/{id}` | Every page, so any AI tool can cite them. |

The server's `instructions` tell the host AI when to call Recon (before advising on releases,
merges, deploys, migrations, vendors) and not to override a hold.

## Run it

Needs Node 22 and a Google Cloud project with Vertex AI (`gcloud auth application-default login`).

```bash
cd server && npm install
npm test                                   # 16 tests, no network
GCP_PROJECT=your-project npm run demo      # Maya's Friday through MCP + Gemini
GCP_PROJECT=your-project npm run api       # console API on :8787

cd ../web && npm install && npm run dev    # console on http://localhost:5173
```

**Use it from Claude Code:** set `GCP_PROJECT` in [.mcp.json](.mcp.json) and open the repo in
Claude Code; the `recon` server is picked up. For Cursor or Claude Desktop, use the same command
in their MCP settings. `RECON_NOW=2026-12-11T15:30:00Z` pins the clock to replay a Friday.
Model: `RECON_MODEL` (default `gemini-3.8-flash`).

## Decisions

- **Gemini on Vertex, called over REST.** It was the model access I already had. The harness
  depends on a two-method `LLM` interface, so switching to Claude or a local model is one class.
- **Rules as data in the pages, not in a vector store.** Four short pages don't need
  embeddings, and a rule you can test beats one the model has to retrieve and remember. Search
  is plain term matching and is only used to give the model page text to quote.
- **A union for intent, not a vote.** The costly mistake is missing a Friday release, not
  over-checking a Tuesday one, so the keyword pass can only add.
- **One JSONL log shared by MCP and the console.** No database for a prototype; it also means
  the console shows checks made from anyone's own tool, which is the point.
- **beUI Pro.** Its components install only with a paid registry token, which I don't have. The two
  blocks this screen needs (Agent Traces runs list and trace waterfall) are written as stand-ins
  with the same props as beUI Pro's documented API, in
  [web/src/components/beui](web/src/components/beui), so swapping them in is mechanical.

## What I tried and dropped

- **Letting the model decide the verdict** (one prompt holding all the rules). Simplest to
  build, but a prompt can only make a rule likely, not certain, and the verdict is the one thing
  that has to be certain. I chose code for it before writing the harness.
- **Trusting the model's evidence reading.** The first run accepted "Priya reviewed it" as
  meeting *two reviewers, one from billing*. That bug is why signers, teams and minimum
  people are now in the rule files and checked in code.
- **Only the model reading intent.** "Invoice rounding" didn't register as billing until the
  handbook got service aliases, and Vertex occasionally stalled for minutes. The keyword reader
  and timeouts make both failures safe.
- **Blocking outright.** A hard "no" teaches nothing, and people route around it in another
  tool. Hold plus a reason plus a question keeps them talking to Recon.

## Learnings

- "Control" mostly means deciding **which parts the model is allowed to be wrong about**. Here
  it can be wrong about wording, never about the verdict, and every place it could be wrong
  about facts (quotes, names) is checked against the source.
- The best guardrails came from **data, not prompts**: the rota, the team list, service aliases.
  Most of the "intelligence" in catching Maya is knowing who is on call on 11 December.
- **Latency is a product problem.** One structured call took 140 s, then 3 s for the same input
  (trial-tier Vertex). Timeouts with fail-closed fallbacks matter more than prompt tuning.

## Next, with more time

1. MCP over HTTP behind SSO, so identity and role are real; deploy on Cloud Run.
2. A CI check driven by the same rule files, so Friday merges without sign-off fail.
3. Read the sign-off where it really happens (the `#releases` message via the Slack API)
   instead of trusting Maya's description.
4. Rule authoring: page owners edit rules in the console with a live "what would this catch"
   preview against past checks.
5. An eval set of real questions (Friday, Tuesday, migrations, freeze, tricky wording) run on
   every rule or prompt change, scoring the verdict and the output check separately.
6. Real beUI Pro components once a token is available.
