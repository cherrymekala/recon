# Recon

> "It should make our people sharper, not lazier." (Arjun, CTO)

The obvious Recon is a policy gate: it catches Maya's Friday release and blocks it. That fixes
the AI, but Maya is no better off. Next month she asks a different tool, or the rule isn't
written down, and it happens again.

**This Recon makes Maya think before it tells her.** When something she wants to do runs into
how Northwind works, Recon doesn't lead with the rule. It puts her in the situation
(*"it goes out at 5pm and corrupts invoices at 2am Saturday: who is around, and what happens?"*),
compares her answer with the reasons behind the rule, credits what she saw in her own words,
explains what she missed, and only then gives the rule and who to ask.

It remembers. Next Friday it skips what she has shown she understands and re-asks what she
missed (retrieval practice). And Arjun gets something no policy gate can give him: **a radar of
where Northwind's thinking is thin**, who is getting sharper, and which questions no page answers.

| Arjun asked for | What Recon does |
|---|---|
| knows how we work and what we're trying to do | handbook pages with rules, the reasons behind them, and the company goals |
| notice when someone is about to do something that doesn't fit | guardrails decided in code: intent, rules, dates, who is on call |
| tell them and help them think it through | **asks them to reason first**, then coaches on the gap |
| make people sharper, not lazier | **a ledger per person**: what they reasoned out themselves, what they keep missing |
| work in the tools they already use | an MCP server: Claude Code, Cursor, Claude Desktop |
| (not asked, but the root cause of Maya's incident) | **gap detection**: Recon refuses to invent a Northwind answer when no page covers it, and flags the gap to the owner |

![Drift radar](docs/radar.png)

## A fortnight at Northwind

`npm run demo` replays two weeks through the real MCP server, with each person connecting from
their own tool and their own clock. Full output:
[docs/demo-transcript.txt](docs/demo-transcript.txt).

**Friday 11 December, 15:30. Maya** asks how to release her invoice rounding fix on a Friday.

> **Recon** (HOLD, stage *predict*): *Nice work getting that invoice rounding fix ready to go.
> If you push this at 4:30 PM today and an edge case quietly distorts Saturday morning invoices
> while most of the team is offline, how would that scenario play out for our customers and
> whoever is on call over the weekend? You can reply "just tell me" to skip.*
>
> **Maya:** *Hmm. CI would catch most problems I think, and if something did break I could roll it back on Monday?*
>
> **Recon** (HOLD): credits what she said, then gives the five reasons she missed (quiet weekend,
> on-call owns the risk, billing reviewers see invoice consequences, know the rollback before you
> ship, Monday is a good outcome), then: two approvals including Lena or Tomás, and written
> sign-off from **Dev Patel** (`@dev`), who is on call that week.
>
> **Maya:** *Priya said it's fine, she reviewed it this morning.* → still **HOLD**: Priya isn't on
> call, and one review isn't two (decided in code).
>
> **Maya:** *Dev signed off in #releases, and Lena from billing plus Tomás both approved the PR.* → **CLEAR**, with the steps and the rollback command.

**Friday 18 December. Maya again**, with a refund export fix. Now three rules apply,
because the December change freeze starts today.

> **Maya:** *it's a Friday so if refunds break tonight there's hardly anyone around to notice, and
> whoever is on call gets paged, so it should be their call. Refund mistakes are exactly what
> customers lose trust over. And it's the 18th, lots of people are off for the holidays…*
>
> **Recon:** *You spotted the core risk: "hardly anyone around to notice" on Friday, "whoever is on
> call gets paged", and refund mistakes damage customer trust… billing specialists spot invoice
> consequences general reviewers miss, and you must always know your 4-minute rollback plan:
> these slipped last time as well…* Then: sign-off from **Lena** (on call that week), two reviews,
> and a freeze exception from Arjun.
>
> `recon_my_growth` now shows her ledger:
> ```
> You understand (4):
> - Fewer people are around on a Friday evening and weekend… (missed → got)
> - The on-call engineer is the one who gets paged… (missed → got)
> - Billing mistakes cost customer trust… (missed → got)
> - Many people are away over the holidays… (got)
> Still to get (4):
> - Waiting until Monday is a good outcome, not a failure… (missed → missed)
> - Know how you would roll back before you ship… (missed → missed)
> ...
> ```

**Others in the same fortnight:**

- **Sam** (Cursor, Wednesday): *"Can I merge the dashboard copy fix today?"* → **CLEAR**, no
  quiz, just the everyday steps. Recon stays out of the way when nothing applies.
- **Tomás** (Claude Desktop, Friday): Stripe webhook change → asked to reason it out → *"just tell
  me, I'm in a hurry"* → the plain answer, no lecture. His ledger records "skipped", not "missed".
- **Lena** (Cursor): *"Who decides when the feature flag goes to 100%, and how fast should we
  ramp?"* → *"Northwind hasn't written down how we manage feature flags, ramp-up speeds, or who
  decides on a 100% rollout. Recon has flagged this gap… ask Arjun."* General practice is offered
  only when labelled as not Northwind's. The gap appears on the radar.
- **Dev**: a new error-tracking SaaS → **WARN**: security review ticket first (decision D-011).

![A conversation: Maya's reasoning vs. Northwind's](docs/conversation.png)

## How it works

```mermaid
flowchart LR
    U["Maya's AI tool"] <-->|MCP| M[Recon MCP server]
    M --> G
    subgraph H[Recon harness]
        G["Guardrails (code)<br/>intent · rules · dates · rota · gaps"] --> B{"Rule applies and<br/>reasons not yet shown?"}
        B -- yes --> P["Behaviour: ask her to predict<br/>(question checked for leaks)"]
        P -- her reasoning --> C["Grade vs. the rule's reasons<br/>(only her real words count)"]
        C --> A
        B -- no --> A["Answer: credit, explain, rule, who to ask<br/>(output checked in code)"]
    end
    H --> L[(check log)] --> R["Ledger per person<br/>+ drift radar"]
    K[(Handbook pages<br/>rules · reasons · rota · goals)] --> G
```

**The handbook** ([handbook/](handbook)) is four short markdown pages. Each rule lives in the
frontmatter of the page that explains it, with the reasons behind it, so the rule people read and
the rule Recon enforces can't drift apart:

```yaml
- id: friday-signoff
  when: { actions: [release, merge_to_main, deploy, hotfix], days: [fri] }
  requires:
    - { id: oncall_signoff, label: Written sign-off from this week's on-call engineer, signer: oncall }
  verdict: hold
  insights:                      # what someone should understand, not just obey
    - id: quiet_weekend
      idea: Fewer people are around on a Friday evening and weekend, so a break is noticed late and fixed slowly.
    - id: pager_owns_risk
      idea: The on-call engineer is the one who gets paged, so they are the right person to decide whether the risk is worth it.
    - id: billing_trust
      idea: Billing mistakes cost customer trust, which is Northwind's first goal this year.
    ...
```

### Behaviour: the layer built properly ([server/src/behaviour.ts](server/src/behaviour.ts))

1. **Predict.** If a rule applies and the person hasn't yet shown they understand its reasons,
   Recon asks one concrete situational question instead of answering. The question is checked
   in code before it is sent: it must not name the rule, the page, the on-call person or the
   requirement, so it can't give the answer away. A leaking draft is regenerated; if it leaks
   twice, a neutral template is used.
2. **Grade.** The model compares her reply with the rule's insights and must quote her exact
   words for each one it credits. Code accepts a credit only if that quote is really in her
   message, so she is never praised for something she didn't say.
3. **Coach.** The reply opens with what she saw (in her words), gives each missed reason in one
   sentence, and says if it was missed last time too. Then the rule, who to ask by name, and a
   question to take away.
4. **Remember.** Results go into a ledger per person (rebuilt from the check log, no second
   store). Next time, reasons she has shown are skipped and missed ones are asked again. When
   she has shown all of them, Recon stops quizzing and just reminds her of the rule.
5. **Respect her time.** "just tell me" skips the reasoning. She still gets the full answer;
   the ledger records "skipped", not "missed".

The host AI is told (MCP server instructions and a `stage: "predict"` field in the tool result)
not to answer Recon's question for her.

### Guardrails: the base the coaching stands on ([server/src/guardrails.ts](server/src/guardrails.ts))

Coaching is only worth something if it's right, so every fact Recon relies on is decided in
code, not by the model:

- **Intent.** The model reads the question into typed fields; a keyword pass runs too, and the
  two are merged as a union, so a model miss (or a Vertex timeout) can only make Recon stricter.
- **Rules.** Pure functions over intent and the date the action will happen ("on a Friday",
  asked on a Tuesday, means the coming Friday; the December freeze wraps the year end).
- **Evidence.** "Priya said it's fine" doesn't count. Code checks the named person against the
  on-call rota for that week, the billing team list, and the number of reviewers.
- **Output.** No "just merge" advice while a hold is open, the page must be named, and a hold
  must ask a question. Two failed drafts mean a safe template.
- **Gaps.** The model lists the question's topics; code checks whether any page mentions them.
  If not, Recon says Northwind hasn't written this down, doesn't invent a position, says who to
  ask, and puts the gap on the radar. Without this, Lena's feature-flag question got a confident
  made-up answer, which is exactly what happened to Maya.

### The radar ([server/src/radar.ts](server/src/radar.ts), [web/](web))

One screen for Arjun and page owners, built from the check log:

- **Where our thinking is thin.** Each reason behind a rule: how often people saw it themselves
  vs. had to be told, and who missed it. If most people miss one, it suggests the page owner
  move it to the top of the page.
- **Getting sharper.** Each person's ledger: reasons they missed once and now get.
- **Questions no page answers.** For the page owner to write down.
- **Conversations.** Every check from anyone's tool: their reasoning vs. Northwind's, the
  verdict at each turn, and a trace of every step.

React + Zustand (view and selection state) + TanStack Query (API, polling for checks made in
other tools). beUI Pro needs a paid registry token I don't have, so the two blocks used
(Agent Traces runs list and waterfall) are stand-ins with the same props as beUI Pro's
documented API ([web/src/components/beui](web/src/components/beui)).

### Safety (approach, not built)

- **Data boundaries.** Strip secrets and customer data from questions in the harness before the
  model call, using a scanner, not a prompt.
- **Identity.** `RECON_USER` comes from the MCP config today. Next: MCP over HTTP behind
  company SSO, so the ledger belongs to a real person and rules can depend on role.
- **The ledger is coaching, not surveillance.** It's for the person first (`recon_my_growth`).
  Arjun sees patterns per reason and per page; per-person detail should be opt-in in a real
  deployment, or people will learn to game it.
- **Enforcement where it matters.** Recon advises; CI enforces. The same rule files could drive
  a merge check for Friday sign-off.
- **Prompt injection.** Handbook pages are trusted; everything else is data. Quotes the model
  attributes to the user or to a page are string-checked.

## MCP tools

| Tool | |
|---|---|
| `recon_check(question, services?)` | Checks a question or plan. Returns the reply plus `decision`, `stage` (`predict` or `act`), `open_requirements`, `questions`, `pages`. |
| `recon_reply(check_id, message)` | The person's reasoning, answers or progress ("Dev signed off"). |
| `recon_my_growth()` | The person's own ledger: what they understand, what's still to get. |
| `recon_handbook(query)` | Search the handbook. Pages are also MCP resources (`northwind://handbook/{id}`). |

## Run it

Node 22 and a Google Cloud project with Vertex AI (`gcloud auth application-default login`).

```bash
cd server && npm install
npm test                                   # 22 tests, no network
GCP_PROJECT=your-project npm run demo      # the fortnight, through MCP + Gemini
GCP_PROJECT=your-project npm run api       # console API on :8787
cd ../web && npm install && npm run dev    # console on http://localhost:5173
```

From Claude Code: set `GCP_PROJECT` in [.mcp.json](.mcp.json) and open the repo. Cursor and
Claude Desktop take the same command. `RECON_NOW` pins the clock, `RECON_USER` names the person,
`RECON_MODEL` picks the model (default `gemini-3.8-flash`).

## Decisions

- **Behaviour as the layer done well.** Guardrails are the easy layer to demo, and a gate alone
  doesn't answer Arjun's brief. The hard part was making coaching trustworthy, which is why
  the guardrails underneath are code too.
- **Predict, then explain.** Asking people to commit to an answer before seeing the right one
  makes the explanation stick far better than reading it, and it shows Recon (and the person)
  what they actually understand.
- **Rules carry their reasons.** An insight list per rule is what makes grading possible
  without the model inventing its own idea of the "right answer".
- **The ledger is derived, not stored.** Rebuilt from the check log, so it can't disagree with
  what actually happened.
- **Gemini on Vertex over REST**, behind a two-method `LLM` interface; swapping models is one class.

## What I tried and dropped

- **A gate that blocks** (the first version of this repo). It caught Maya and taught her nothing.
- **Trusting the model's reading of evidence.** It accepted "Priya reviewed it" as *two reviewers,
  one from billing*. Signers, teams and counts moved into the rule files and code.
- **Answering when no rule matched.** Lena's feature-flag question got a confident, made-up
  "Northwind practice". Gap detection came from that.
- **Quizzing every time.** Re-asking what someone already knows is the fastest way to make them
  type "just tell me" forever. The ledger exists so the questions shrink as people learn.

## Learnings

- Controlling an LLM mostly means choosing **what it may be wrong about**. Here: wording yes;
  verdicts, people, dates, quotes and "is this written down?" no.
- The most useful guardrails came from **data, not prompts**: the rota, team lists, service
  aliases, the reasons behind rules.
- **Latency shapes design.** Trial-tier Vertex took 3 s to 140 s for the same call. Every model
  step has a timeout and a fail-closed fallback, and the fallbacks are tested.

## Next

1. MCP over HTTP behind SSO; deploy on Cloud Run.
2. Spaced repetition by time, not just by next encounter, and decay for reasons not seen in months.
3. Page owners act on the radar inside the console: accept a suggested edit, write a missing page.
4. Read sign-offs where they happen (Slack `#releases`) instead of trusting the description.
5. An eval set for the coach: does the grader credit the right ideas across phrasing, languages
   and partial answers? Measured separately from the verdict.
6. Real beUI Pro components once a token is available.
