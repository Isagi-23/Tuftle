# Architecture

**Status: red-teamed and revised. Approved 2026-12-26.** This file combines the ten decision records. Where it differs from a record, this file wins. Section 9 lists every difference, and section 10 the changes made after the [red team review](decisions/red-team.md).

## 1. The design in one minute

One TypeScript server on your machine runs a small agent loop of our own. Every step is saved to one SQLite database, so work survives a crash. The model only ever *asks* for an action. Code outside the model decides whether to allow it, ask you, or refuse. Agent-run code executes in a Docker container with no network by default. You watch and control everything from a local web page.

```mermaid
flowchart TB
    UI[Web app: chat, activity, approvals, memory] <-->|commands, numbered events| API[API server]
    CLK[Schedule ticker] --> LOOP
    API --> LOOP[Agent loop]
    LOOP <--> MC[ModelClient] --> LLM[Any model provider]
    LOOP --> GATE[Action gate: label, policy, approval, audit]
    GATE --> HOST[Host tools: files, web fetch, memory, delegate]
    GATE --> BRK[Credential broker] --> EXT[Connected accounts]
    GATE --> SBX[Docker sandbox: shell, code]
    SBX -.->|after the prototype| PRX[Allowlist proxy] --> NET[Internet]
    LOOP <--> DB[(SQLite: sessions, runs, steps, events, memory, approvals, audit, spend)]
    API <--> DB
```

**Five rules everything else follows**
1. The model proposes; code decides
2. Save before acting, save again after
3. If we cannot tell whether an outside action happened, check or ask. Never repeat blindly
4. The workspace is a hard boundary. Agents inside one are separated by permissions
5. Anything written by someone else stays marked as untrusted. So does anything whose origin we do not know

## 2. Locked choices

| Domain | Choice | Main alternative rejected |
|---|---|---|
| Language | TypeScript on Node 26 | Python: stronger evals and memory libraries, but two languages |
| Loop | Our own | Vercel eve, Mastra, LangGraph: they would own our run state |
| Durability | Step log in the database | DBOS, Temporal: extra parts, and the uncertain-action problem remains |
| Storage | SQLite, later Postgres | Postgres now: another service to run |
| Memory | SQLite rows, full-text search, `MEMORY.md` as a view | Vectors, Mem0, Letta, Graphiti: more to run, unproven gain at this scale |
| Skills | `SKILL.md`, proposed by the agent, approved by you | Automatic learning: reinforces bad habits |
| Agents | One by default; lead calls specialists as tools | Shared board, peer messages: loops and conflicting work |
| Tools | Own tool format shaped like MCP, with required risk metadata | Raw MCP: its safety hints are untrusted |
| Sandbox | One hardened Docker container per session | Docker Sandboxes (micro-VM): stronger, planned next |
| Policy | Plain code: allow, ask, deny | Cedar: later, if non-developers edit rules |
| Models | Own `ModelClient` over AI SDK provider packages | LiteLLM: malicious releases in March 2026. OpenRouter: optional |
| Triggers | Messages and time schedules | Webhooks: later |
| Interface | Local React web app, AG-UI event types, own resumable stream | CopilotKit, Electron, Tauri |
| Evals | Own runner that grades final state. See [EVALS.md](EVALS.md) | promptfoo, Inspect: neither handles kills and approvals for us |

## 3. Scope

| Prototype (now) | Rest of v1 | After v1, in order |
|---|---|---|
| The eight behaviours, plus one user-made schedule, spending cap and stop button. Added 2026-12-27: memory suggestions, and read-only Gmail against a pretend mailbox | A real mailbox (read-only Gmail is off by default; the user first connected a real account on 2026-12-27), sending real mail, calendar, allowlist proxy, MCP adapter, tool search, agent-proposed schedules, history compaction, quiet hours and digest | Interactive browser, Telegram, webhooks, micro-VM sandbox, generated UI (OpenUI, display-only first), shared sessions, other users, **a feature that decides when to use specialists** |

**Deciding when to use specialists (after v1, by the user's choice, 2026-12-27).** Until then one agent is the default, and a specialist is used only when you ask, when there is too much to read in one conversation, or for open-ended web research kept away from private files.
- **Why wait:** in our first comparison a team was never more accurate on five tasks, and cost 2.5 to 5 times as much. See [BENCHMARK.md](prototype/evals/BENCHMARK.md)
- **What it would do:** estimate the size and shape of a job before starting, then choose one agent or specialists, and show why
- **Needed first:** tasks where one agent starts to make mistakes, such as work too long for one conversation. Today's tasks cannot show when a team is worth it
- **Keep it if** it beats always using one agent at the same budget, and rarely picks a team for a job one agent can do

Skipped: skill marketplace, control of your actual desktop, payments, voice, agents changing their own code or permissions.

**Kept simple in the prototype**
- The sandbox has **no network at all**. Search and page fetching run on the host, through the gate
- One server process with a lock file, so no worker leases
- AG-UI event names, but one plain approval event in place of its pause-and-resume mapping
- The audit table is append-only, without a hash chain
- A session that reaches the history limit pauses and offers a new one
- **Mail goes only to a fake local mail server**

## 4. One action, start to finish

1. The model asks for a tool call. The step is saved as `ready`
2. The gate works out the real target and updates the session's labels
3. Policy returns allow, ask or deny. Unknown tools are denied
4. If "ask", the run parks. The approval card is built by code from the real arguments. Attached files are first copied to storage the agent cannot touch, then hashed
5. In one transaction: approval marked used **by this step**, audit row written, step marked `executing`
6. The tool runs, using the step ID as its idempotency key
7. In one transaction: result, message, event and audit outcome saved

| Tool's recovery rule | After a crash in step 6 |
|---|---|
| `rerun` | Run again; it only reads |
| `same_key` | Send again with the same key |
| `reconcile` | Look up whether it happened |
| `tell_model` | Sandbox only: report "interrupted" and let the model inspect the files |
| `ask_user` (default) | Park and ask you "did this happen?" |

**Restart order**
1. Destroy and recreate every sandbox, so no old command is still running. Commands also have a time limit inside the container
2. Settle interrupted spending at estimated input cost plus full output, and show it
3. Apply the recovery rules. Every retry goes through policy again
4. A retry may reuse its approval only if it is the same step, the action hash matches, policy still permits it and the approval has not expired. Otherwise ask again

## 5. Data model

All tables carry `tenant_id` (always `local` for now) and `workspace_id`. Base definitions are in [02-runtime](decisions/02-runtime.md); this table shows what the combined design adds.

| Table | Purpose | Added or changed |
|---|---|---|
| `workspace`, `agent` | Boundary; identity, instructions, model role, tools | |
| `session` | A conversation or job | `title`, `labels`, `last_seq`, `epoch`, `archived_at`, `purge_after` |
| `run` | One execution of the loop | `mode` (attended or unattended), `root_trigger_id` |
| `step` | One model or tool call | `tell_model` recovery rule |
| `message` | History and inbox | `origin`, `actor_id`. The browser's message ID is unique per session, not globally |
| `event` | Numbered stream for the UI | `seq` per session, in place of a global number |
| `context_summary` | Compacted history | `labels`; source message range, needed by "forget" |
| `task` | A delegation | `labels`, `public_only` |
| `memory`, `memory_fts` | Facts and their search index | `user_id`, `labels` |
| `skill_version`, `skill_use` | Skills and their record | `labels` |
| `approval` | One exact action | `consumed_by_step`; one hash definition, from domain 6 |
| `audit` | Append-only | Targets stored as keyed hashes, so nothing needs editing later |
| `spend` | Reservations and actual cost | |
| `schedule` | Time triggers | `labels`, approved URL list. Each occurrence opens its own session, which **inherits the labels** |
| `file_origin` | Path, hash, labels | **New.** A missing row or changed hash means untrusted |
| `session_url` | Exact URLs seen by the host | **New.** See section 7 |

**Run states:** `queued`, `running`, `waiting_approval`, `waiting`, `paused`, `completed`, `failed`, `cancelled`.

**Limits.** A main run that hits a limit pauses with a reason: `time`, `calls`, `repeat`, `no_progress`, `budget` or `context`. You can extend it or stop it; after 7 days it is cancelled. A **delegate** never pauses on a limit. It ends as `partial`, with a summary written by code, so its lead can continue.

**While a run waits for you,** a new message offers two choices: "deny and continue", or "open another session".

### Files

```text
data/                          # never mounted in a sandbox
  app.db   agent settings   outbox/        # frozen copies of approved attachments
  workspaces/<id>/files/       # shared by the workspace; written by the host only
  workspaces/<id>/skills/      # approved skills, for this workspace only
  workspaces/<id>/MEMORY.md    # exported view
  workspaces/<id>/sessions/<id>/scratch, artifacts
```

| In the sandbox | Points to | Access |
|---|---|---|
| `/workspace` | This session's or task's folder | Read and write |
| `/inputs` | Copies of only the shared files named in the command | Read only |
| `/skills` | This workspace's approved skills | Read only |

- Shared files change only through `fs_write` and `fs_edit`, and the previous version is kept
- The host reads `/workspace` **through the container**, so a planted link cannot lead it to other files
- Artifacts are download-only. HTML and SVG never open inside the app

## 6. Tool contract

One type replaces `ToolMeta` (domain 5) and `ToolSecurity` (domain 6).

```ts
type ToolMeta = {
  effect: "read" | "write_internal" | "write_external" | "delete" | "spend";
  risk: "low" | "medium" | "high";
  reversible: "yes" | "with_effort" | "no";
  recovery: "rerun" | "same_key" | "reconcile" | "tell_model" | "ask_user";
  readsPrivate: boolean;
  returnsUntrusted: boolean;
  sendsData: boolean;
  runsIn: "host" | "sandbox" | "remote";
  connectionId?: string;
  polling?: boolean;
  timeoutMs: number;
  maxInlineChars: number;
};
// plus: resolveTarget(args), consequence(args), execute(args, ctx), reconcile?(call)
// shell_exec(argv, inputs[]): naming the inputs decides which labels apply
```

**Always loaded (12):** `fs_read`, `fs_write`, `fs_edit`, `shell_exec`, `web_search`, `web_fetch`, `tool_search`, `memory_search`, `memory_propose`, `skill_load`, `delegate`, `ask_user`. Others, such as `show_card`, `skill_propose`, `memory_correct`, `memory_forget_request`, `schedule_propose` and connectors, load on demand. The prototype has few tools, so it loads them all and skips `tool_search`. A generic session-search tool waits until results can carry their labels.

## 7. Safety rules

**Labels.** A session becomes `private` when it reads memory, files or accounts, and `untrusted` when it reads anything written by someone else. Labels never clear within a session. They travel with everything made from it: branches, delegates, files, summaries, memories, skills and schedules. Unknown origin counts as untrusted. Only text you type in the app counts as your own words.

Because the memory snapshot is in every prompt, nearly every normal session is `private` from its first message. In practice: **once a session has read outside content, it cannot send, post or fetch a new address without your approval.** Two narrow leaks remain: search queries go to the search company, and model providers see the conversation.

| Action | Normal | After reading outside content |
|---|---|---|
| Read, search, write in the session folder | Allow | Allow |
| Create a shared file | Allow | Allow, labelled |
| Overwrite a shared file | Allow; old version kept | **Ask** |
| Fetch a URL you typed, or one the host recorded | Allow | Allow, up to 10 per site |
| Fetch any other URL | Ask | Ask |
| Send, post, edit an outside record | Ask | Ask |
| Delete, or spend money | Ask every time | Ask every time |
| Save a memory you explicitly asked for | Allow, storing **your exact words** | One-click approval |
| Save any other memory, or a skill | Pending review | Pending review |
| Change policy, permissions or credentials | Deny | Deny |

- **Recorded URLs** come only from `web_search` and `web_fetch` results, saved by the host. A URL printed by a command, read from a file or written in a delegate's summary does not count
- `web_search` is marked as sending data. Long queries and known secrets are blocked
- **No standing approvals** for outside actions in v1
- Unattended runs follow the same table; "ask" parks the run. URLs listed in a schedule you approved count as typed
- Approvals expire after 24 hours and match one exact action, for one step
- `granted = what the original run may do ∩ the specialist's policy ∩ what was requested`

**Research without constant approvals.** A *public-only* specialist gets its instructions and a brief, but no profile, memory, files or accounts. It has nothing private to leak, so it may open any public page. The lead can start one freely before reading outside content. Afterwards, you approve the brief once, not each address.

**The agent must not approve itself.** Four separate blocks:
1. The sandbox has no network
2. `web_fetch` refuses private, local and shared-network addresses and the app's own names. It connects to the exact address it checked, and repeats the check on every redirect
3. The page needs a login token that no tool can read
4. Files the agent makes cannot run inside the app

**Forgetting.** The workspace's runs pause first, and replies started before the deletion are discarded. One function then removes the fact from memory, index, old versions, summaries, steps, events, trace text, artifacts and open prompts, and cancels approvals that contain it. Removing it from your original messages is preselected, and you can untick it. The receipt lists what remains, including shared files that mention it. Backups expire after 14 days. Model providers and sent messages are beyond our reach.

## 8. Limits to start with

Starting values unless noted. The evals tune them.

| Limit | Value |
|---|---|
| Spend | $2 per run including delegates, $5 per workspace per day, $10 per day |
| Attended run | 60 active minutes, 50 model calls |
| Unattended run | 15 active minutes, 20 model calls, 50 runs a day |
| Each delegate, on top of the above | 20 model calls attended, 10 unattended |
| Stuck detection | Same call and result 5 times, or 8 model calls without progress |
| Delegation | Depth 1, 3 at once, 6 tasks per run, 30% of budget kept for the lead |
| Lead's final answer | 2,000 output tokens reserved, so it fits the 30% |
| Delegate summary | 1,000 tokens |
| Tool result in prompt | 16,000 characters, about 4,000 tokens; the rest saved as a file |
| Memory in every prompt | 1,000 tokens |
| Skill index / loaded skills | 800 / 5,000 tokens |
| History limit | 120,000 tokens |
| Sandbox | 2 CPUs, 2 GB memory, 256 processes, 120 s per command |

**These will sometimes stop real work.** A 50-call run with large results costs about $2.56 on Opus 5.6 (calculated), so it pauses at $2 and asks you. That is intended.

SQLite runs with `synchronous=FULL` and `fullfsync=ON`. The second matters only on a Mac, where a power cut could otherwise lose a record we believed was saved.

## 9. How conflicts were settled

| # | Conflict | Resolution |
|---|---|---|
| 1 | Domain 5 includes a browser; domain 1 defers it | **Deferred**, first after v1. Domain 1 holds scope. Case C04 moves with it |
| 2 | Domain 7 includes Telegram; domain 1 defers it | **Deferred.** Its rule stands for later: chat can deny, never approve |
| 3 | Domain 6 allows session grants for repeat sends; domain 1 does not | **None in v1.** Simpler and safer; revisit if approvals become tiring |
| 4 | Unreviewed MCP tools: "ask" (5) or "deny" (6) | **Deny** until reviewed. Domain 6 holds permissions |
| 5 | Two tool metadata types | Merged, section 6 |
| 6 | At a limit: pause (2, 8) or end as `stopped` (7) | **Pause** with a reason. Budget stops use a summary written by code, since a final model call would exceed the limit |
| 7 | A parked daily job would block the next one | Each occurrence has its own session. Only a run that is *working* counts as overlap |
| 8 | Domain 6 asks before any memory write after outside content; domain 3 saves explicit requests | Domain 6's rule. A draft exception for quoted words was **withdrawn**: it checked that the quote was real, not that the saved text matched it |
| 9 | Session search versus true deletion | One redaction function covering more stores than any single record listed |
| 10 | Domain 10 saves every event before sending; streamed text would mean a write per word | Text fragments are sent live, unnumbered and unsaved. The finished message is saved and numbered. A failed attempt sends `message_discarded`, also during recovery |
| 11 | Global event number (2) or per-session (10) | Per session |
| 12 | Sandbox sees all shared files (10) or only chosen inputs (6) | Chosen inputs, as read-only copies |
| 13 | More than 12 always-loaded tools once domains are added up | Listed in section 6 |
| 14 | Result, memory, skill and summary sizes differ | The smaller number each time |
| 15 | Shell commands always ask after a crash | New `tell_model` rule, only for a sandbox without network |
| 16 | Delegation rule would refuse a small job you asked to split | Fifth reason added: `requested` |
| 17 | Skill testing needs many live runs | Tests are shown at review if they were run; otherwise the skill is marked "untested". Your approval is always required |
| 18 | Untrusted text could be saved to a file and read back clean | `file_origin` table. A command that uses an untrusted input also sets the label |
| 19 | A "step" counts model and tool calls, so 40 steps is only 20 model calls | Limits count model calls |

## 10. What the red team changed

It found 5 blockers, 13 major and 6 minor problems. Details and attacks are in [red-team.md](decisions/red-team.md).

| Blocker | Answer |
|---|---|
| RT-01 Private data could leave inside a URL the agent printed | Only URLs the host recorded count as safe |
| RT-02 A web page could plant a trusted memory | Exception withdrawn |
| RT-03 Labels lost through schedules, files and search | Labels on every stored item; unknown origin is untrusted |
| RT-04 A stuck delegate could strand its lead for days | Delegates end as `partial`; only main runs pause |
| RT-05 A crash after approval had no defined outcome | Approval tied to its step, with a rule for reuse |

**All 13 major and 6 minor findings are accepted** and included above or in EVALS.md. Showing the full address before opening unknown links (RT-23) is part of the prototype.

**Cuts accepted:** sandbox proxy, worker leases, AG-UI pause mapping, audit hash chain, history compaction, `MEMORY.md` import, `show_card`, branching, archiving, automatic skill suspension, public benchmarks.

**Cut rejected:** the memory, skill and specialist comparisons. Measuring performance is one of your requirements. They run after the live cases pass, within a limit you set.

**Accepted risks**
- Search queries can reveal a topic to the search company
- An attacker's page can offer several links and learn which one was opened
- A plain container shares Docker's Linux system with other containers. Acceptable for your own use, not for strangers' code or other users
- You can still approve something harmful. Fewer, clearer requests are the defence

## 11. Libraries

Versions confirmed against npm or Git tags on 2026-12-26. Pin exact versions.

| Library | Version | Licence | For |
|---|---|---|---|
| ai, @ai-sdk/anthropic, @ai-sdk/openai | 7.1.20, 4.0.128, 4.0.144 | Apache-2.0 | Model calls, inside one adapter only |
| better-sqlite3, kysely | 13.2.0, 0.29.10 | MIT | Database |
| zod | 4.6.7 | MIT | Checking inputs |
| croner | 11.2.1 | MIT | Next schedule time |
| dockerode | 5.0.1 | Apache-2.0 | Sandbox control |
| @ag-ui/core, react, vite | 1.0.8, 19.3.1, 8.4.6 | MIT | Interface |
| vitest | 5.1.2 | MIT | Tests |
| Later: Smokescreen, @modelcontextprotocol/client, @napi-rs/keyring | 1.0.1, 2.6.0, 2.1.3 | MIT, Apache-2.0, MIT | Proxy; MCP; Keychain |

## 12. From one user to many

Ready now: tenant and workspace on every row, a user on every memory, message and approval, replaceable sandbox, search and secure deletion behind one interface, no shared agent state, credentials behind a broker.

Required before anyone else uses it: a micro-VM per tenant, Postgres with row-level security, real sign-in and roles, a separate credential service, an external audit copy, fair queues, tenant deletion and an independent security test.

## 13. What we do not know yet

| Unknown | How we find out |
|---|---|
| Does a container without network really have no route to the host, DNS or the Docker Engine on this Mac? | **First prototype task** |
| Does the allowlist proxy hold on this Mac? | Test before adding it in v1. If not, use Docker Sandboxes |
| Do reasoning and cache data survive the AI SDK for each provider? | Live probe, needs your key |
| Is word search good enough for memory? | 50 paraphrased questions |
| Do specialists beat one agent for your tasks? | Same-budget comparison |
| Which mail and calendar provider do you use? | You |
| Real cost per task | First live baseline |
