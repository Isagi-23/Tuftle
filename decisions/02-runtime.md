# 02 Runtime and agent loop

## 1. Decision

- **Language: TypeScript** on Node 26 LTS, for every core service. Python is allowed only behind a process boundary (an eval runner, a tool in a sandbox).
- **Loop: our own**, a few hundred lines. A model library makes one model call at a time and never runs tools. That call goes through domain 8's `ModelClient`, built on Vercel AI SDK provider packages.
- **Durability: a step log in our own database**, with no workflow engine in v1.
- **Storage: SQLite** (WAL mode, `synchronous=FULL`), reached through Kysely. Move to **Postgres** for a second worker machine or a second tenant.
- **Guarantee:** a step recorded as finished is never executed again. An external action interrupted before its result is saved is retried only when that is safe; otherwise the run stops and asks. We do not promise exactly-once external actions.

## 2. Options compared

### Language, across the ten domains

| Domain | TypeScript | Python | Edge |
|---|---|---|---|
| 1 Product scope | Neutral | Neutral | None |
| 2 Loop and durability | AI SDK, Mastra, LangGraph, eve; DBOS documents Postgres only | Pydantic AI integrates with ten durable engines; DBOS defaults to SQLite | Python |
| 3 Memory | Mem0 and Letta clients; plain SQL is enough for v1 | Also Graphiti and the Letta server | Python |
| 4 Multi-agent | Our own tables | Our own tables | None |
| 5 Tools, browser | MCP SDK, Playwright, Stagehand | MCP SDK, Playwright, browser-use | Even |
| 6 Sandbox | dockerode, E2B, Daytona, sandbox-runtime | docker, E2B, Daytona | Even |
| 7 Channels | Neutral | Neutral | None |
| 8 Models | AI SDK | LiteLLM, Pydantic AI | Even |
| 9 Evals | promptfoo, autoevals, Vitest | Inspect AI, DeepEval, Ragas | Python |
| 10 AG-UI, generated UI | AG-UI core and client, CopilotKit runtime, OpenUI's React package | AG-UI server types only; the web UI is TypeScript anyway | TypeScript, strongly |

Stated preferences from the other domains so far: 3, 4, 5, 7, 8 and 10 lean TypeScript; 9 leans slightly Python.

**Cost of rejecting Python:** no in-process Inspect AI, browser-use or Graphiti; a thinner eval ecosystem; and no DBOS on SQLite, which would otherwise have been a strong off-the-shelf option.

### Framework or own loop

| Option | Any provider | Pause for approval | Why not the core |
|---|---|---|---|
| LangGraph | Yes | `interrupt()` plus checkpointer | On resume the node restarts from its first line; graph concepts add little to a simple loop |
| Pydantic AI | Yes | Deferred tools | Best Python choice; loses on language |
| Mastra | Yes | Yes, stored snapshots | Overlaps domains 3, 4 and 10; its docs warn that a recovered tool call runs again; some `ee/` folders have a separate licence |
| Vercel AI SDK agent | Yes | Approval parts in messages | You supply the persistence. We use its model layer only |
| Vercel eve | Yes | Durable, survives restarts | Closest ready-made fit and self-hostable, but its workflow store would own our run state. It reached 1.0 this year |
| OpenAI Agents SDK | Through adapters (not checked in depth) | Serializable `RunState` | Long pauses may need two SDK versions side by side |
| Claude Agent SDK | No: runs the Claude Code binary | Yes | Fails the any-provider constraint. Fine as an optional specialist |
| **Own loop** | Yes | A database row | We own the crash tests |

### Durable execution

| Option | Extra parts | Limits |
|---|---|---|
| Temporal | Server plus workers | Workflow code must replay deterministically; heavy for one user |
| Restate | Server | Server is under Business Source License 1.1, not open source |
| DBOS (TypeScript) | Postgres | Lightest engine. Workflow code must be deterministic; by default recovery needs a matching application version |
| **Step log** | None | We write leases, recovery and tests |

## 3. Why this one

TypeScript wins because the UI is TypeScript either way, so Python would mean two languages and duplicated types for one developer. Python's advantages (evals, some memory tools) sit at edges that can run as separate processes.

An engine would not remove the hard part. Temporal, DBOS and Restate all run a step again if the process dies after the action but before recording it, so idempotency design is needed regardless. What engines add is replay of ordinary code, which an agent loop barely needs: its next move can be read from saved rows. This also means **no determinism rule**, so prompts and code can change while a run waits days for approval.

## 4. Borrowed concepts

| Concept | Verdict | Reason |
|---|---|---|
| Checkpoint after each step (LangGraph, DBOS) | Adopt | Basis of recovery |
| Step ID as idempotency key (Temporal, Workflow SDK) | Adopt | Stable across retries |
| Consume a pending decision atomically (OpenAI Agents SDK) | Adopt | Stops a double resume |
| Resume by re-running a node (LangGraph) | Skip | Repeats code placed before the pause |
| Serialized run blob (OpenAI Agents SDK) | Skip | Hard to query, inspect and upgrade |

## 5. Libraries

Versions and dates come from the npm registry, 2026-12-26.

| Library | Version | Licence | Released |
|---|---|---|---|
| [ai](https://github.com/vercel/ai) (domain 8 may use only its provider packages) | 7.1.20 | Apache-2.0 | 2026-12-23 |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 13.2.0 | MIT | 2026-11-14 |
| [kysely](https://github.com/kysely-org/kysely) | 0.29.10 | MIT | 2026-12-17 |
| [zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT | 2026-10-12 |
| [pg](https://github.com/brianc/node-postgres) (later) | 8.23.1 | MIT | 2026-09-30 |

Node's built-in `node:sqlite` needs no install and suits the prototype, but is still marked release candidate.

Rejected but checked: @langchain/langgraph 1.8.2 (MIT), pydantic-ai 2.84.0 (MIT), @mastra/core 1.91.0 (Apache-2.0 outside `ee/`), eve 1.28.0 (Apache-2.0), @openai/agents 0.25.0 (MIT), @anthropic-ai/claude-agent-sdk 0.3.358 (Anthropic commercial terms), @dbos-inc/dbos-sdk 5.9.0 (MIT), @restatedev/restate-sdk 1.19.1 (MIT), @temporalio/workflow 1.28.0 (MIT).

## 6. Interfaces

### Tables

Times are integer milliseconds; IDs are UUIDv7 text. This schema was loaded into SQLite 3.54.1 without errors.

```sql
CREATE TABLE session (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  parent_session_id TEXT, status TEXT NOT NULL,        -- open | closed
  created_at INTEGER NOT NULL, closed_at INTEGER);
CREATE TABLE run (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  session_id TEXT NOT NULL REFERENCES session(id), agent_id TEXT NOT NULL,
  parent_step_id TEXT,                                 -- set when delegated
  trigger_type TEXT NOT NULL, trigger_key TEXT NOT NULL, -- dedupes webhooks, ticks
  status TEXT NOT NULL, status_reason TEXT, wake_at INTEGER,
  cancel_requested INTEGER NOT NULL DEFAULT 0, pause_requested INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT, lease_until INTEGER, lease_epoch INTEGER NOT NULL DEFAULT 0,
  recoveries INTEGER NOT NULL DEFAULT 0, config_json TEXT NOT NULL,
  created_at INTEGER NOT NULL, ended_at INTEGER,
  UNIQUE (workspace_id, trigger_key));
CREATE UNIQUE INDEX one_active_run ON run(session_id)
  WHERE status IN ('running','waiting_approval','waiting','paused');
CREATE TABLE step (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES run(id), seq INTEGER NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL,            -- kind: model | tool
  tool_name TEXT, tool_call_id TEXT, recovery TEXT,
  input_json TEXT, input_hash TEXT, output_json TEXT, error_json TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, usage_json TEXT,
  started_at INTEGER, ended_at INTEGER, UNIQUE (run_id, seq));
CREATE TABLE message (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  session_id TEXT NOT NULL REFERENCES session(id), seq INTEGER,
  run_id TEXT, step_id TEXT, role TEXT NOT NULL, parts_json TEXT NOT NULL,
  created_at INTEGER NOT NULL, UNIQUE (session_id, seq)); -- seq NULL = still in inbox
CREATE TABLE event (
  id INTEGER PRIMARY KEY, workspace_id TEXT NOT NULL, session_id TEXT NOT NULL,
  run_id TEXT, type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE context_summary (
  session_id TEXT NOT NULL REFERENCES session(id), through_seq INTEGER NOT NULL,
  workspace_id TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (session_id, through_seq));
```

- A session has at most one active run; later triggers stay `queued`.
- A delegated task gets a child session and run, so its transcript stays separate. The lead's `delegate` step stays `executing` and its run is `waiting` until the children finish; re-entering the step finds the existing tasks.
- `event` rows are written in the same transaction as the state change. The UI reconnects by asking for events after the last ID it saw.
- `config_json` freezes the model and the instruction, skill and tool versions used. It holds no secrets.

### Run states

| State | Meaning | Leaves when |
|---|---|---|
| `queued` | Waiting for a worker | Claimed → `running` |
| `running` | A worker holds the lease | Any state below |
| `waiting_approval` | A tool call needs a decision | Approved, denied or expired → `running` |
| `waiting` | Reason: `child_run`, `timer`, `user_input`, `uncertain_effect` | Event arrives → `running` |
| `paused` | Reason: `user`, `limit`, or `budget` (domain 8's `paused_budget`) | Resumed → `running` |
| `completed`, `failed`, `cancelled` | Final | Never; new work is a new run |

A resumed run becomes `running` with no lease owner, so any worker may claim it. Any non-final state can become `cancelled`.

**Step states:** `ready`, `awaiting_approval`, `executing`, `uncertain`, then final `succeeded`, `failed`, `denied`, `cancelled`.

### The loop

```text
work(run):                                  # after claiming: lease_epoch += 1
  loop:
    renew the lease, or stop if another worker has it
    if cancel_requested: finish(cancelled); return
    if pause_requested or a limit is reached: park(paused); return

    if there is an unfinished tool step:
      if status is executing or uncertain:  # a crash happened here
        if recover(step) parks the run: return
        continue
      decision = policy.check(step)         # sees any earlier approval
      if ask:  tx{ step=awaiting_approval, run=waiting_approval }; return
      if deny: tx{ step=denied, tool message }; continue
      tx{ step=executing, consume approval }           # save BEFORE acting
      result = tool.execute(input, ctx)                 # ctx.idempotencyKey = step.id
      tx{ step=succeeded, failed or uncertain, tool message, event }  # save AFTER
      continue

    move inbox messages into history
    reply = model.call(buildContext(session))
    tx{ model step, assistant message, one ready step per tool call,
        if no tool calls and inbox is empty: run=completed }
    if completed: return
```

Every write also checks `lease_epoch`, so a stalled worker that wakes up cannot overwrite its replacement. The lease lasts 60 seconds, renewed every 15. After three recoveries without a newly finished step, the run becomes `failed`.

### Side effects and crashes

An **idempotency key** is a unique ID sent with a request so the receiver can recognise a repeat and avoid acting twice. Ours is the step ID, saved before the call. It works only if the receiver honours it, and only while it remembers: Stripe API v1 may remove keys after 24 hours.

| Process dies | Saved state | On restart |
|---|---|---|
| Before `executing` is saved | `ready` | Run it; nothing had happened |
| After that, before the call | `executing` | Cannot be told apart from the next row |
| After the action succeeds, before the result is saved | `executing` | Follow the tool's `recovery` rule |
| After the result is saved | `succeeded` | Skip it |

Domain 5 gives each tool a `recovery` rule. `recover(step)` follows it:

| `recovery` | Example | What happens |
|---|---|---|
| `rerun` | Search | Run again |
| `same_key` | API that accepts a key | Resend with the same key inside its retention window; after that, treat as `ask_user` |
| `reconcile` | Calendar event with an ID derived from the key | Look it up. `done`: record success. `not_done`: run it. `unknown`: treat as `ask_user` |
| `ask_user` (default) | Browser click that submits a form | Mark `uncertain`, wait, ask "did this happen?" |

`reconcile` may answer `not_done` only when the lookup is conclusive, since a slow request can still land after an empty search. Writes to our own database are the exception to all this: the change and the step result commit together, so they happen exactly once there.

A timeout, or a tool result with status `unknown`, is treated like a crash. A model may also request the same action again under a new step ID, so a matching tool and `input_hash` in the same run forces an approval. A repeated model call costs money but duplicates no action: its tool steps are created only when its reply is saved.

### Contracts

Tools use domain 5's `ToolSpec`, `ToolCtx` and `ToolResult`; model calls use domain 8's `ModelClient`. This domain adds:

```ts
interface PolicyPort { check(step: Step): Promise<
  { type: "allow" } | { type: "deny"; reason: string } | { type: "ask"; approvalId: string }>; }
interface RunControl {
  start(sessionId: string, trigger: { type: string; key: string }): Promise<string>;
  postMessage(sessionId: string, clientMessageId: string, parts: Part[]): Promise<void>;
  cancel(runId: string): Promise<void>;
  pause(runId: string): Promise<void>;
  resume(runId: string): Promise<void>;
}
```

`clientMessageId` becomes `message.id`, so a repeated send is harmless.

### Long runs

- **Context growth:** history is never deleted. `buildContext` sends stable instructions, the latest summary, then recent turns. Large outputs are stored as files with a short preview. A cut never separates a tool call from its result.
- **Provider-specific data:** opaque reasoning blocks are kept with the provider's name and dropped when the provider changes. On Claude models with preserved thinking, a summary written by our code invalidates thinking in the turns kept after it, so remove those blocks or use the provider's own compaction.
- **Cancellation:** sets a flag, signals the active call and cancels child runs. Finished actions are not undone. An interrupted external action is recorded as `uncertain` in the final report.
- **Message mid-run:** saved to the inbox and read before the next model call. It never counts as approval. During `waiting_approval` it stays queued; the UI should offer "reject with this message". If it arrives as the run finishes, the final transaction sees it and the loop continues.

## 7. Needs from other domains

- **3:** memory writes in the same database, committed with their step
- **4:** its task row inserted in the same transaction as the lead's `delegate` step. Its one-child-session-per-task design matches this one
- **5:** a key retention time for `same_key` tools; `not_done` only from a conclusive lookup. Consider a `tell_model` rule for shell commands confined to the sandbox, because `ask_user` after every interrupted command will annoy people
- **6:** an approval table keyed by `step_id` and `input_hash`, single use, with expiry
- **7:** a stable `trigger_key` for each tick or webhook; time and iteration limits
- **8:** the compaction threshold and the summary model; confirm `paused` with reason `budget` replaces a separate state
- **9:** crash tests at each boundary; a cross-process route if Python graders are chosen
- **10:** map `event` rows to AG-UI; a screen for `uncertain_effect`

## 8. One user vs many

| | One user | Many |
|---|---|---|
| Database | One SQLite file | Postgres, row-level security on `workspace_id` |
| Workers | Same process as the web server | Separate pool; claim with `FOR UPDATE SKIP LOCKED` |
| UI updates | Poll or in-process notice | `LISTEN/NOTIFY` or a broker, with `event` as the record |
| Fairness | None | Per-tenant concurrency limits |

Every table already has `workspace_id`, so the move is a data migration plus SQL dialect work, not a redesign. SQLite allows one writer at a time, so no transaction may stay open during a model or tool call.

## 9. What would change this decision

- Domain 9 makes Inspect AI essential *inside* the core process: reconsider Python
- Recovery code outgrows roughly 500 lines, or crash tests keep failing: adopt DBOS when moving to Postgres
- Reaching a product quickly matters more than understanding the internals: trial eve first
- Workflows need long fixed business processes across services: Temporal

## 10. Success criteria

1. In 100 forced kills spread across every boundary, zero finished steps run again
2. Against a test server that honours keys, zero duplicate effects; for `ask_user` tools, every interrupted call ends in `uncertain`, with zero silent retries
3. A run waiting for approval survives a restart and continues within 5 seconds of the decision
4. Changing provider needs no change to loop code

## 11. Confidence and unverified points

**High:** language, step log, crash model. **Medium:** own loop over eve; SQLite throughput with many background agents.

A throwaway simulation killed a process (SIGKILL) at three points for two recovery rules, one run each. `same_key` calls were sent twice after a late kill but carried the same key; `ask_user` calls were never resent; saved steps were skipped. It did not test approvals, multiple steps, live lease contention or power loss.

**Unverified:**
- better-sqlite3 on Node 26: its package declares Node 22 or later; not installed here
- SQLite support in DBOS TypeScript: the configuration page mentions only Postgres
- LangGraph, Mastra and eve were judged from documentation, not run
- Lease times and the 500-line threshold are starting judgements, not measurements

## 12. Sources

- Loops: [AI SDK loop control](https://ai-sdk.dev/docs/agents/loop-control), [AI SDK tools](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling), [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts), [LangGraph checkpointers](https://docs.langchain.com/oss/javascript/langgraph/checkpointers), [Mastra approval](https://mastra.ai/docs/agents/agent-approval), [Mastra licence](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md), [Pydantic AI durability](https://pydantic.dev/docs/ai/integrations/durable_execution/overview/), [OpenAI Agents approvals](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/), [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)
- eve: [self-hosting](https://eve.dev/docs/guides/deployment/self-hosting), [approvals](https://eve.dev/docs/human-in-the-loop), [release](https://vercel.com/blog/eve-is-now-generally-available.md)
- Durability: [Temporal activities](https://docs.temporal.io/activity-definition), [DBOS workflows](https://docs.dbos.dev/typescript/tutorials/workflow-tutorial), [DBOS upgrades](https://docs.dbos.dev/typescript/tutorials/upgrading-workflows), [DBOS configuration](https://docs.dbos.dev/typescript/reference/configuration), [DBOS Python database](https://docs.dbos.dev/python/tutorials/database-connection), [Restate steps](https://docs.restate.dev/develop/ts/durable-steps), [Restate licence](https://github.com/restatedev/restate/blob/main/LICENSE), [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests)
- Storage: [SQLite uses](https://www.sqlite.org/whentouse.html), [SQLite synchronous](https://www.sqlite.org/pragma.html), [Node SQLite](https://nodejs.org/api/sqlite.html), [Postgres SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html)
- Context: [Claude compaction and thinking](https://platform.claude.com/docs/en/build-with-claude/compaction-thinking-blocks)
