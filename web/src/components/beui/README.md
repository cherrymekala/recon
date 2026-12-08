# Stand-ins for beUI Pro blocks

beUI Pro installs only with a paid `BEUI_PRO_TOKEN`, which this project does not have.
These two components copy the **public prop API** of the beUI Pro blocks
(from https://pro.beui.dev/components/agent-traces.md) so they can be swapped one for one:

| Here | beUI Pro | Install |
|---|---|---|
| `AgentRunsList` | Agent Traces · Runs list | `bunx --bun shadcn add @beui-pro/agent-traces-runs` |
| `AgentTraceWaterfall` | Agent Traces · Trace waterfall | `bunx --bun shadcn add @beui-pro/agent-traces-waterfall` |

Only the props this screen uses are implemented.
