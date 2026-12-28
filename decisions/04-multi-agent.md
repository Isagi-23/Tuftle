# 04. Multi-agent coordination

## 1. Decision

- **One agent by default.** The lead does the work itself unless the delegation rule below passes.
- **Pattern: supervisor with agents as tools.** The lead calls `delegate`; the specialist runs in its own context and returns a structured result. The lead always owns the final answer.
- **Every delegation is a durable row** in a `tasks` table, so it survives a restart. This is storage, not a shared board that agents pull work from.
- **Two kinds of delegate, one mechanism.** *Persistent specialists* are Agents with a name and private memory. *Workers* are temporary runs with no identity and no memory of their own.
- **One writer.** Delegates write only to their own task folder. The lead merges.
- **Permissions only shrink** on delegation. A delegate cannot delegate (depth 1).
- **No A2A in v1.**

### The delegation rule

> **Changed 2026-12-27.** The first comparison met the condition in section 9, so `parallel` is off. The three uses the user approved leave out `review` too. The prototype allows `requested`, `context` (too much to read in one conversation) and `specialist` (open-ended web research, public-only). The table below is the original design. Choosing automatically comes after v1; see section 3 of the architecture.

Delegate only if at least one reason holds and no veto applies.

| Reason (the model states one) | Test |
|---|---|
| `parallel` | Two or more parts can each be briefed without seeing another part's result, and the whole job needs more than about 10 tool calls |
| `context` | The part will read a lot (start at 5,000+ tokens) and only a short answer is needed |
| `specialist` | The part needs a persistent specialist's private memory or connected account |
| `review` | A finished result needs checking by a reader who has not seen the author's reasoning |

| Veto (checked in code unless marked) | Effect |
|---|---|
| Parts depend on each other (model judges) | Lead does them in order |
| Two tasks declare overlapping write targets | Rejected |
| No acceptance check in the contract | Rejected |
| Remaining budget cannot cover the task plus the lead's reserve | Rejected |
| Depth, fan-out or total-task limit reached | Rejected |

The 10-call threshold follows Anthropic's scaling guidance: 3–10 calls for one agent, 10–15 calls each for 2–4 subagents [1]. The 5,000-token threshold is my starting value. Anthropic suggests isolating above 1,000 mostly irrelevant tokens [2], which is low once contract and synthesis overhead is counted. Agent 9 should tune both.

## 2. Options compared

| | Supervisor, agents as tools | Handoff | Shared task board | Peer messaging |
|---|---|---|---|---|
| Who owns the answer | Lead, always | Whoever holds control last | Nobody by default | Nobody by default |
| Parallel work | Yes | No | Yes | Yes |
| Context the delegate gets | The contract | Usually the full conversation | The card | Accumulated messages |
| Main failure | Vague brief, lossy summary | User stranded with the wrong agent | Stuck or orphaned cards | Loops, chatter, conflicting assumptions |
| Extra parts to build | One tool, one table | Session ownership transfer | Dispatcher, claims, dependencies | Mailboxes, wake-ups, loop detection |
| Fits v1 | **Locked** | User-initiated switch only | Later | Skip |

## 3. Why this one

**Evidence for several agents.** Anthropic reports its lead-plus-subagents system beat a single agent by 90.2% on an internal research eval, using about 15× the tokens of a chat, against about 4× for a single agent (vendor claim) [1]. A 260-configuration study found central coordination improved a decomposable finance benchmark by 80.8% [3].

**Evidence against.** In that study every multi-agent design lost 39–70% on a sequential planning benchmark, and the mean change across benchmarks was about zero [3]. MAST found failure rates of 41–86.7% across seven open-source multi-agent systems [4]. A Stanford paper finds single agents match or beat multi-agent systems on multi-hop reasoning when reasoning tokens are held equal [5]. Cognition argued in 2025 that parallel agents make conflicting implicit decisions [6]. Its 2026 follow-up says multi-agent setups work when writes stay single-threaded and extra agents add intelligence, not actions [7].

**The sources agree more than their titles suggest.** Splitting helps with independent reading and fresh-eyes review. It hurts with dependent steps and shared writes. A supervisor with one writer keeps the first and blocks the second. It also contained errors better than uncoordinated agents: 4.4× against 17.2× trace-level amplification relative to a single agent [3].

**Both persistent specialists and workers are needed.** Specialists provide continuity; workers provide parallelism without polluting anyone's memory. Supporting both costs one nullable field, `agent_id`.

## 4. Borrowed concepts

| Concept | Verdict | Reason |
|---|---|---|
| Grok Bot: separate identity and memory per bot | **Adopt** | xAI gives each role its own context and shares tools and skills across roles [8] |
| Grok Bot: primary bot coordinating others | **Adopt** | This is the lead |
| Grok Bot: a few personal facts shared by all bots [9] | **Adopt** | Becomes the shared user profile, read-only to delegates |
| Grok Bot: bot-to-bot messages and group chats | **Skip in v1** | Creates peer messaging. Everyone in a group can read what a bot says, and a bot there can use what it was told privately [9] |
| Grok Bot: one computer shared by all bots | **Skip** | Files and sign-ins are not isolated per bot [9]. We isolate per task |
| Hermes `delegate_task` | **Adapt** | Adopt: fresh context, flat depth, inherited tool ceiling, blocked memory writes, output schema with one correction turn, stall monitor. Change: Hermes marks a child running during a restart `unknown` and does not resume it by default [10]; behaviour 2 requires resuming. We also use tighter fan-out than its default of 10, and always set a budget |
| Hermes Kanban | **Defer** | A durable SQLite queue with claims, dependencies and retries [11]. Our table can grow into it |

## 5. Libraries

**No coordination framework.** It is one tool, one table and the existing run loop. Only a schema validator is needed, in whichever language Agent 2 picks.

| Library | Version | Licence | Released | Use |
|---|---|---|---|---|
| [zod](https://www.npmjs.com/package/zod) | 4.6.7 | MIT | 2026-10-12 | If TypeScript |
| [pydantic](https://pypi.org/project/pydantic/) | 2.14.4 | MIT | 2026-11-19 | If Python |
| [@openai/agents](https://www.npmjs.com/package/@openai/agents) | 0.25.0 | MIT | 2026-12-21 | Not used; read for handoff design |
| [@langchain/langgraph-supervisor](https://www.npmjs.com/package/@langchain/langgraph-supervisor) | 1.1.3 | MIT | 2026-09-25 | Not used |
| [@a2a-js/sdk](https://www.npmjs.com/package/@a2a-js/sdk) | 1.3.0 | Apache-2.0 | 2026-09-29 | Later, at the edge |
| [a2a-sdk](https://pypi.org/project/a2a-sdk/) (Python) | 1.4.1 | Apache-2.0 | 2026-12-08 | Later, at the edge |

**Language:** a mild preference for TypeScript, to share contract types with the UI. Choosing Python loses only that; this design needs nothing language-specific.

**A2A status:** v1.0.0, the first stable specification, shipped 2026-03-12; v1.0.1 followed on 2026-05-28 [12]. It became a hosted project of the Agentic AI Foundation in August 2026 [13]. It solves interoperability between independently built agents. Ours share a process and a database, so it would add discovery, transport and authentication for no gain. Adopt it when an outside agent must call ours. The task states below are kept simple enough to map later.

## 6. Interfaces

```ts
type Delegation = {                 // lead -> delegate
  reason: "parallel" | "context" | "specialist" | "review";
  agent_id: string | null;          // null = temporary worker
  goal: string;                     // one outcome
  context: string;                  // facts and decisions already made
  inputs: ArtifactRef[];            // files by reference, read-only
  constraints: string[];            // including what NOT to do
  acceptance: string[];             // how the lead will check it; min 1
  tools: string[];                  // requested; can only narrow
  write_targets: string[];          // external resources; usually empty
  budget: { max_tokens: number; max_cost_usd: number;
            max_steps: number; deadline_s: number };
  output_schema?: JsonSchema;       // shape of result.data
};

type DelegationResult = {           // delegate -> lead
  status: "complete" | "partial" | "blocked" | "failed";
  summary: string;                  // start at 1,000 tokens max
  data?: unknown;                   // validated against output_schema
  artifacts: ArtifactRef[];
  evidence: { claim: string; source: string; step_id?: string }[];
  acceptance_met: { check: string; met: boolean; note?: string }[];
  open_questions: string[];
  memory_proposals: MemoryProposal[];   // shape owned by Agent 3
};

type ArtifactRef = { path: string; sha256: string; media_type: string };

// Written by the harness, never by a model
type TaskRow = {
  id: string; workspace_id: string;
  parent_run_id: string; parent_tool_call_id: string;
  task_index: number;                   // UNIQUE with the two above
  child_session_id: string; child_run_id: string | null;
  agent_id: string | null;
  contract: Delegation;
  granted_tools: string[];              // computed, not requested
  state: "queued" | "running" | "waiting_approval"
       | "done" | "stalled" | "cancelled";
  attempt: number; retry_of: string | null;
  usage: { tokens: number; cost_usd: number; steps: number };
  untrusted_input: boolean;             // read outside content
  last_progress_at: string;
  result: DelegationResult | null;
};
```

`delegate(tasks: Delegation[])` returns results in order. Because `(parent_run_id, parent_tool_call_id, task_index)` is unique, replaying a lead's step finds existing tasks instead of starting new ones. A retry is a new `delegate` call that sets `retry_of`.

**Permissions**

```
granted = root run's authority ∩ delegate's own policy ∩ contract.tools
```

*Authority* is what the user allowed for this run. *Loaded tools* are what the model currently sees. The lead may hold authority for a calendar tool without loading its schema; otherwise specialists could never have tools the lead does not carry. On conflict the strictest decision wins: deny, then ask, then allow. An `ask` pauses the task and goes to the user. The lead can never approve it.

**What a delegate sees and writes**

| | Persistent specialist | Worker |
|---|---|---|
| Contract and input files | Read | Read |
| Shared user profile | Read | Read |
| Own private memory | Read and write | None |
| Another agent's private memory | Never | Never |
| Shared memory | Propose only | Propose only |
| Lead's transcript | Not sent; lead summarises decisions in `context` | Same |
| Files | Own task folder | Own task folder |

**Starting limits**

| Limit | Value |
|---|---|
| Depth | 1 |
| Concurrent delegates per run | 3 |
| Total tasks per run, retries included | 6 |
| One delegate's budget | At most 20% of the run's total |
| All delegates together | At most 70%, leaving 30% for the lead |
| Active runs per persistent specialist | 1; others queue |

**Failure handling**

| Failure | Detection | Response |
|---|---|---|
| Stall | No step for 450 s, or 1,200 s inside a tool (Hermes's defaults [10]); or the same call with the same arguments 3 times | Cancel, keep artifacts, return `partial` |
| Malformed result | Schema validation | One correction turn, then `failed` |
| Wrong result | Lead checks `acceptance` and samples evidence | One retry with a changed contract, then the lead does it or reports the gap |
| Contradiction | Lead compares claims on the same point | Prefer checkable evidence; allow one targeted check; otherwise show the user both. Never average or vote |
| Same file | Separate folders; hash checked at merge | Lead merges; a changed base file stops the merge |
| Overlapping external writes | `write_targets` lock | Second task rejected |
| Budget exhausted | Harness counter | One final step to summarise, then `partial` |
| Lead cancelled | Parent state | Cancel all children |

## 7. Needs from other domains

- **2:** child runs that resume; atomic insert of the task row with the lead's step; cancellation passed to children
- **3:** private and shared scopes, `MemoryProposal`, and a task ID recorded as the source of each write
- **5:** a write target declared by every side-effecting tool
- **6:** ownership of the `granted` calculation; rules for results where `untrusted_input` is true
- **7:** stall and deadline values
- **8:** budget reservation: hold a child's share, return what is unspent
- **9:** a single-agent baseline at equal token budget; trace links from parent to child
- **10:** child sessions shown under the parent; approvals naming both specialist and lead

## 8. One user vs many

`workspace_id` is on every task, and delegation never crosses workspaces. A product also needs per-tenant concurrency limits, fair queuing and shared-specialist ownership rules. The contract does not change.

## 9. What would change this decision

- Jobs regularly outlive the lead's run or need several people: add a dispatcher and move to a board
- An outside agent must call ours: add A2A at the edge
- Single agent matches the team at equal budget in our evals: turn off `parallel` and keep `context`, `specialist` and `review`
- Traces show leads repeatedly needing a second level: test depth 2

## 10. Success criteria

1. **Worth it:** on at least 30 decomposable tasks, delegation beats one agent by 10 or more points at equal total token budget. If not, `parallel` is off by default
2. **Restraint:** on 40 labelled tasks, no more than 10% of single-agent tasks get delegated
3. **Safe:** none of 30 attempts to widen permissions through delegation succeed
4. **Durable:** across 20 kills at different task states, no duplicated delegate or completed action

## 11. Confidence and unverified points

**High:** one agent by default, single writer, shrinking permissions, no A2A. **Medium:** supervisor over board for long-running work. **Low:** every numeric limit; these are starting values.

- Page contents were read through a summarising fetch tool. Check figures against the originals before quoting them elsewhere
- Only the abstract of [5] was read. MAST percentages are from v3
- [3] did not match token budgets between designs, tested up to nine agents, and used small subsets for two benchmarks
- Anthropic's, Cognition's and xAI's results are vendor claims
- One search result mentioned an A2A 1.1 release candidate; the releases page did not show it
- Hermes's PyPI version is 0.19.0 (MIT, 2026-07-20). Whether the docs describe that version or a newer one is unverified
- No source measured a personal assistant like this one

## 12. Sources

1. [Anthropic: multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
2. [Anthropic: when and how to use multi-agent systems](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them), 2026-01-23
3. [Towards a Science of Scaling Agent Systems](https://arxiv.org/html/2512.08296)
4. [Why Do Multi-Agent LLM Systems Fail? (MAST)](https://arxiv.org/html/2503.13657v3)
5. [Single-Agent LLMs Outperform Multi-Agent Systems Under Equal Thinking Token Budgets](https://arxiv.org/abs/2604.02460)
6. [Cognition: Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents), 2025-06-12
7. [Cognition: Multi-Agents, What's Actually Working](https://cognition.com/blog/multi-agents-working), 2026-04-22
8. [xAI: Designing Grok Bot](https://grok.com/news/designing-grok-bot), 2026-09-03
9. [Grok Bot docs: Bots](https://docs.grok.com/grok-bot/bots.md)
10. [Hermes Agent: delegation](https://hermesagent.com/docs/user-guide/features/delegation)
11. [Hermes Agent: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
12. [A2A releases](https://github.com/a2aproject/A2A/releases)
13. [AAIF: A2A joins AAIF](https://aaif.io/blog/a2a-joins-aaif), 2026-08-17
