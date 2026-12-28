# 10. Workspaces, sessions and UI

## 1. Decision

- **Surface:** a local web app, React + Vite, served by the agent server. No Electron or Tauri in v1.
- **Protocol:** AG-UI 1.0 *event types*, sent over our own resumable server-sent events (SSE) endpoint. No CopilotKit packages.
- **Reconnection:** every event is saved with a per-session number before it is sent. A browser loads a snapshot, then asks for events after that number.
- **Closing a tab never stops work.** Only an explicit Stop does.
- **Generated UI:** the agent fills a fixed set of display-only cards with validated data. OpenUI, A2UI and MCP Apps are out of v1.
- **Approvals:** drawn by our own code from the stored policy record, never from model-written layout or text.
- **Workspace:** a hard boundary. Nothing crosses it without an explicit user copy.

## 2. Options compared

**Protocol** (SSE is a one-way HTTP stream that browsers can reopen automatically)

| Option | Gives us | Missing or costly |
|---|---|---|
| Plain SSE, own events | Smallest; native `Last-Event-ID` on reconnect | We invent every event name and approval shape |
| **AG-UI events + own SSE endpoint** | 31 defined types: text, tools, state, subagents, interrupts; TypeScript, Python and .NET SDKs | We write the reconnect endpoint and a small reducer |
| AG-UI standard HTTP binding | Works with any AG-UI client | Spec tells clients to ignore SSE `id:` and has **no stream resumption** |
| AG-UI + CopilotKit React | Ready-made chat | Needs its server runtime; its docs attribute persistence and reconnect to the separately licensed Intelligence product |
| Vercel AI SDK stream | Good React hooks; approval parts | Documented resume uses Redis and `resumable-stream`; centred on one chat reply, not background work |

**Generated UI**

| Option | How it works | Risk |
|---|---|---|
| **Fixed cards** | Model supplies JSON; we own layout | Misleading data, but no new controls |
| OpenUI | Model writes OpenUI Lang using registered components | If we connect tools through its optional `toolProvider`, generated UI can call them without the model. Without that, it has no tools to call |
| A2UI 1.0 | Declarative JSON from an approved catalog | Safer than code, but adds actions, functions and a renderer |
| MCP Apps | Tool ships HTML, shown in a sandboxed iframe | Third-party code; needs a second origin and strict content policy |

**Shell**

| Option | Outcome |
|---|---|
| **Web** | One codebase, usable from a second device, nothing to sign or update |
| Electron 45 | Bundled Chromium and desktop integration, plus packaging and a long security checklist |
| Tauri 2 | Small (vendor: minimal app under 600 KB), but adds Rust and different system webviews |

## 3. Why this one

AG-UI already names what we must show, including subagents and interrupts, so we avoid designing a vocabulary. Its transport cannot meet the reconnect requirement, so we replace only that part. If AG-UI fades, we keep the events in our log and lose little.

A web app is enough because the server, not the window, owns the work. A desktop shell can wrap it later.

## 4. Borrowed concepts

| Concept | Verdict | What we take or change |
|---|---|---|
| MausBot workspaces | **Adapt** | It has no formal workspace in its README. The nearest unit is a channel: transcript, instructions, working folder and bot roster. We make that a security boundary and add memory and accounts. We reject its full-access default |
| MausBot event replay | **Adapt** | It numbers events, replays short gaps from a bounded memory buffer and falls back to a snapshot. Ours reads a durable log |
| Nuphos sessions | **Adapt** | Work outlives the window; adding a person shares the whole history; the owner approves. Unlike Nuphos, we support real deletion, and archive keeps files |
| AG-UI | **Adopt events, adapt transport** | See section 3 |
| OpenUI | **After v1, by the user's choice** | Start display-only. See the note below |

**OpenUI correction, 2026-12-26.** The first version of this record overstated the safety risk. OpenUI's [renderer documentation](https://www.openui.com/docs/openui-lang/renderer) and source show that tool access is optional, that the model can only use components we register, and that clicks reach our code first. The user reviewed this and chose to add it after v1. Rules for then:
- Register only our own display components
- Do not pass `toolProvider`; our code decides what a click does
- Never use it for approvals or settings
- Check what its bundled `@openuidev/observability` package sends, and turn off anything that leaves the machine
- Test hostile and broken output first. None of this has been run yet

**Nuphos licence: Apache-2.0**, copyright Zeabur, Inc., confirmed in the repository's `LICENSE`. Its documentation is CC BY 4.0, and trademarks are excluded. **OpenMausBot** is Apache-2.0 except `enterprise/`, which has its own licence. No code was copied.

## 5. Libraries

Checked against npm and PyPI on 2026-12-26.

| Library | Version | Licence | Released | Use |
|---|---|---|---|---|
| [@ag-ui/core](https://www.npmjs.com/package/@ag-ui/core) | 1.0.8 | MIT | 2026-12-24 | Event types and schemas |
| [ag-ui-protocol](https://pypi.org/project/ag-ui-protocol/) | 1.0.0 | MIT | 2026-09-17 | Only if the server is Python |
| [react](https://www.npmjs.com/package/react) | 19.3.1 | MIT | 2026-10-14 | UI |
| [vite](https://www.npmjs.com/package/vite) | 8.4.6 | MIT | 2026-12-24 | Build |
| [react-markdown](https://www.npmjs.com/package/react-markdown) | 10.1.0 | MIT | 2025-03-07 | Agent text; quiet for 21 months, so keep it replaceable |

Deferred: `@openuidev/react-lang` 1.4.2 (MIT), `@a2ui/react` 0.17.3 (Apache-2.0), `@modelcontextprotocol/ext-apps` 2.2.0 (MIT).

**Language preference:** TypeScript, to share event, card and approval types with the browser. Python would cost a schema-generation step, not a feature.

## 6. Interfaces

### Workspace layout

```text
data/
  <database>                 # events, sessions, approvals, memory: Agents 2 and 3
  workspaces/<workspace_id>/
    workspace.yaml           # name, defaults; no secrets
    agents/<agent_id>/       # agent.yaml, instructions.md
    skills/<name>/SKILL.md
    files/                   # shared by sessions in this workspace
    sessions/<session_id>/
      scratch/               # temporary working files
      artifacts/             # results shown to the user
```

| Shared across workspaces | Separate per workspace |
|---|---|
| Login, UI preferences, installed tool code, model provider setup, global spending cap | Files, agents, memory, skills, sessions, schedules, policies, account grants, audit view |

Using an agent or skill elsewhere makes a copy. A sandbox may mount `files/` and its own session folders, never configuration, the database or another session.

### Session lifecycle

| Action | History | Files | Running work | Memory |
|---|---|---|---|---|
| Create | Empty | Empty session folders | None until a message or trigger | Workspace memory available |
| Close / resume | Kept; view catches up | Kept | Continues | Unchanged |
| Rename | Title only; ID is stable | Unchanged | Continues | Unchanged |
| Branch | Copied up to a chosen finished run; parent recorded | `scratch/` and `artifacts/` copied **as they are now**; `files/` shared | Source must be idle; approvals and schedules not copied | Shared; later facts are visible to both |
| Archive | Read-only, searchable | Kept | User confirms stop; approvals cancelled; session schedules paused | Kept |
| Unarchive | Writable | Same files | Schedules stay paused | Unchanged |
| Delete | Hidden now, purged after 7 days | Session folders purged; `files/` kept | Stopped; approvals cancelled | Kept unless the user selects "also forget facts learned only here" |

Delete does not undo external actions. A minimal audit record stays, without message content. Branching shows completed actions as history and never repeats them.

**Another device:** in v1, open the same server from another browser over a private network. Nothing moves. Moving the *server* means stop, export the workspace, import it, then reconnect accounts. Secrets are never exported.

### HTTP and events

```ts
GET  /api/sessions/:id/snapshot            // { session, messages, state, approvals, lastSeq }
GET  /api/sessions/:id/events?after=<seq>  // SSE; id: <seq>, data: <AG-UI event>
POST /api/sessions/:id/messages            // { clientMessageId, text } -> 202 { runId }
POST /api/runs/:id/stop
GET  /api/workspaces/:id/approvals?status=pending
POST /api/approvals/:id/decision           // ApprovalDecision

type StoredEvent = {
  sessionId: string; seq: number;          // unique, increasing by 1
  runId?: string; at: string; event: AGUIEvent;
};
```

**Reconnect rules**

1. The server commits an event, then publishes it.
2. On connect it subscribes first, reads the log after the cursor, then sends live events, skipping any already sent. `Last-Event-ID` overrides `after`.
3. The browser ignores `seq <= lastSeq`. If it sees a gap, it reloads the snapshot.
4. If old text fragments have been compacted, the server sends `CUSTOM resync_required`.
5. `EventSource` does not retry after an HTTP error, so the browser refetches the snapshot with backoff.
6. `clientMessageId` makes a repeated send harmless.

Use one stream per tab. Browsers allow about six HTTP/1.1 connections per site, so the approval list uses polling in v1.

**Interrupt mapping.** AG-UI ends a run at an interrupt and resumes under a new run ID. Our run stays the same and becomes `waiting_approval`. The adapter therefore gives each segment its own wire ID, linked by `parentRunId`. While another specialist is still working, we send `CUSTOM approval_requested`; the interrupt outcome is sent only when nothing can proceed. The database, not the stream, is the authority.

### Approval record

```ts
type ApprovalCard = {
  id: string; workspaceId: string; sessionId: string; runId: string;
  toolCallId: string; agentName: string;
  action: string;                 // from the tool registry
  target: string;                 // resolved account, path, host or recipient
  args: unknown; argsHash: string; // exact values to execute
  consequence: string;            // from tool or policy text, not the model
  reversible: "yes" | "no" | "unknown";
  policyReason: string; expiresAt: string;
  agentExplanation?: string;      // labelled as unverified
  status: "pending" | "approved" | "denied" | "expired" | "cancelled";
};
type ApprovalDecision = { decision: "approve" | "deny"; argsHash: string; note?: string };
```

Execution must recheck the hash. Changed arguments need a new approval. Unknown or expired means no.

### Display cards

`show_card({ type, data })` accepts `table`, `key_value`, `checklist`, `file_list` or `source_list`. Data is schema-checked and size-limited. Cards have no buttons, forms or tool calls. Invalid data appears as plain text.

### Screens

**Chat**
```text
[Workspace v] | Trip planning             [Stop] [...]
Sessions      | You: Compare three hotels
> Trip        | Lead: Two specialists are working
  Taxes       |  > Research: searched 4 sites
[+ New]       |  > Budget: waiting for approval [Review]
              | [Message........................] [Send]
```

**Activity**
```text
Run 18  WAITING   02:14   $0.08
10:02 Lead      delegated to Research    done
10:03 Research  web.search "hotels..."   done [details]
10:04 Budget    email.send               needs approval
[Filter: agent v] [Only errors]          Live / Catching up
```

**Approval**
```text
Budget wants to: SEND EMAIL
Target       alex@example.com, from: personal account
Arguments    subject: "Room rate"
             body: "Could you confirm..." [full text shown]
Consequence  Sends one message. Cannot be undone.
Why asked    External messages require approval
Agent says   (unverified) "Needed to confirm the price"
             [Deny]     [Approve this once]    Expires 10:34
```

**Memory viewer**
```text
[Search........] [Type v] [Agent v]
"Prefers aisle seats"   source: Trip, 12 Dec
[Correct] [Forget] [Open source]
```

Long arguments expand before Approve is enabled. Hidden and direction-changing characters are made visible.

### Security rules for rendered content

- Render no model HTML or scripts. Block remote images, which can leak data through their addresses.
- Text can still lie. Keep agent content visually separate from system controls.
- The agent's browser and sandbox must not reach the UI's address. Otherwise an agent could click Approve.
- Bind to `127.0.0.1` by default. Require login, and check `Host` and `Origin` on every change.

## 7. Needs from other domains

- **2:** ordered durable events, atomic numbering, snapshots, stop and pause, atomic branching, and a stable internal run across approval.
- **3:** a source session on every memory; correct and forget calls.
- **4:** agent and parent-run IDs on every event.
- **5:** action labels, resolved targets and consequence text in each tool definition.
- **6:** approval expiry, hash enforcement, audit retention, and the UI-address block.
- **7:** what a paused schedule does when a session is archived or deleted.
- **8:** cost per step.
- **9:** the reconnect and approval-fidelity tests below.

## 8. One user vs many

Add `tenantId` to every row and lookup, object storage for files, real roles, and HTTP/2.

**Shared live sessions (later):** the numbered log already supports many viewers. Add viewer, contributor and owner roles; presence; and an author on each message. Queue messages in server order. Warn that joining reveals full history. Only the owner approves, and joining never grants the owner's accounts.

## 9. What would change this decision

- AG-UI adds stream resumption: use its transport directly.
- Local notifications, global shortcuts or offline packaging become essential: wrap the web app, comparing Electron and Tauri then.
- At least three real tasks need layouts the cards cannot show: trial A2UI and OpenUI with actions disabled.
- We need third-party MCP interfaces: support MCP Apps on a separate origin.

## 10. Success criteria

These are targets, not measurements.

1. Across 100 forced disconnects, final transcripts match the log with zero missing or duplicate events.
2. In 100 approval tests, executed arguments match displayed arguments every time; changed, expired and replayed approvals never execute.
3. Two-workspace tests show zero leaked files, memories, sessions or account grants.
4. Catch-up on a 10,000-event session takes under 1 second at p95 on the local machine.

## 11. Confidence and unverified points

**High:** web first, durable event numbers, code-owned approvals. **Medium:** AG-UI's long-term adoption; the 7-day deletion window is a product choice.

Not verified:

- MausBot's exact archive and delete behaviour, and its non-code workspace definition.
- The contents of Nuphos's `TRADEMARK.md`. Nuphos documentation calls the user-facing unit a "Task", while its README says "session".
- An independent test of OpenUI. Its "up to 67% fewer tokens" figure is a vendor claim.
- OpenUI's handling of hostile model output. `SECURITY.md` covers reporting only.
- GitHub commit dates, because its API refused our requests. Package dates come from the registries.

## 12. Sources

- AG-UI: [events](https://docs.ag-ui.com/concepts/events), [SSE transport](https://docs.ag-ui.com/spec/1.0/basic/transports/http-sse.md), [interrupts](https://docs.ag-ui.com/spec/1.0/basic/patterns/interrupt-resume.md), [repository](https://github.com/ag-ui-protocol/ag-ui)
- CopilotKit: [threads](https://docs.copilotkit.ai/threads), [repository](https://github.com/CopilotKit/CopilotKit), [OpenBot README](https://github.com/CopilotKit/OpenBot)
- Vercel AI SDK: [stream protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol), [resuming](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams)
- SSE: [WHATWG standard](https://html.spec.whatwg.org/multipage/server-sent-events.html), [MDN connection limits](https://developer.mozilla.org/en-US/docs/Web/API/EventSource)
- MausBot: [site](https://mausbot.com/), [repository](https://github.com/milind-soni/OpenMausBot), [replay source](https://github.com/milind-soni/OpenMausBot/blob/main/server/host/sse-replay.ts)
- Nuphos: [licence](https://github.com/nuphos/nuphos/blob/main/LICENSE), [README](https://github.com/nuphos/nuphos), [tasks](https://docs.nuphos.ai/use/tasks.md), [history](https://docs.nuphos.ai/team/history-and-files.md), [approvals](https://docs.nuphos.ai/use/approvals.md)
- Generated UI: [OpenUI](https://github.com/thesysdev/openui), [OpenUI queries](https://www.openui.com/docs/openui-lang/queries-mutations), [A2UI 1.0](https://a2ui.org/specification/v1.0-a2ui/), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx)
- Desktop: [Electron security](https://www.electronjs.org/docs/latest/tutorial/security), [Tauri](https://v2.tauri.app/start/), [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
