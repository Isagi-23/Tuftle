# 01. Product teardown and v1 scope

## 1. Decision

- **v1 is a single-user, self-hosted web app: a small team of persistent agents with editable memory, one approval inbox, containers on by default, and one schedule trigger.**
- **What makes it feel like a coworker is five mechanisms**, all in v1: continuity, a place to work, starting work without you, stopping to ask, and leaving a record.
- **v1 must do five jobs well** (section 6). A feature that serves none of them and none of the eight prototype behaviours is out.
- **Enforcement lives outside the model.** Approvals, budgets, network rules and stop are checked in code, never only requested in a prompt.
- **Deferred:** interactive browser, chat apps, generated UI, live shared sessions. **Skipped:** skill marketplace, control of the host desktop, payments, voice, self-modifying code.

## 2. Options compared

Checked 2026-12-26. **?** means unverified. "Bot" is the vendor's word for our Agent. Vendor descriptions are vendor claims; I ran none of these products.

### Runtime, identity, memory, team

| Product | Runs | Identity | Memory | Multi-agent |
|---|---|---|---|---|
| Muse [1][2] | One cloud VM per user, plus apps | One assistant; personality file ? | `MEMORY.md`, viewable and editable in app | Sentinel is a separate guard agent; peers ? |
| Grok Bot [4][5] | One cloud computer per user | Many named Bots | Per Bot; reviewed only by asking in chat | Yes, Bots hand work to each other |
| OpenBot [7] | Laptop app, Docker or Kubernetes | Named Bots with a role | Yes, through a separately licensed service | Several Bots per conversation |
| Hermes [9][10] | Laptop, server, Android | Named profiles | `MEMORY.md` (2,200 characters) and `USER.md` (1,375), plus session search | Subagents, 10 at once by default |
| OpenMausBot [12] | Desktop app with a local server | Bot roster, `SOUL.md` | Markdown per bot, with editor, change journal and undo | Bots, channels, a "Chief" |
| Nuphos [13][14] | Its cloud, your laptop or server | Named Bots | Personal and team scope, retrieved on demand | Bots and people in one group chat |
| NanoClaw [16] | Your machine | Per agent group | Per agent group, files | Agents can create and message agents |
| OpenClaw [18] | Your machine | Per agent workspace | `MEMORY.md` plus daily notes | Yes; agents can read each other's sessions by default |
| Letta Code [20] | CLI, your own server or cloud | Per agent | Self-edited blocks, tracked in git | Any agent can call another |

### Action, control, isolation, schedule

Sources: [2]–[20].

| Product | Tools and computer | Approvals | Isolation | Scheduling |
|---|---|---|---|---|
| Muse | Connectors, browser in its VM | Before sensitive actions | VM per user; Sentinel checks outbound traffic | Yes [3] |
| Grok Bot | Connectors, MCP, browser, terminal | Allow once, always, deny; second-model review | microVM per user; **none between one user's own Bots** | Time and event [6] |
| OpenBot | MCP, connectors, browser, shell | Cedar rules, fail closed, audit row written first | Computer per person, plus one per "Isolated Bot"; its quick Kubernetes trial shares one | 15-minute floor, 20 routines, off after 10 failures |
| Hermes | Shell, cloud browser, MCP | Pattern list plus a model that can approve or deny | `local` backend has none; Docker, SSH, Modal, Daytona, Vercel available | Cron; dangerous commands denied when unattended |
| OpenMausBot | Composio apps, cloud desktop, local VM, host desktop | Inline cards, passed through from the agent CLI | Depends on the computer chosen | Yes |
| Nuphos | Connectors, terminals, remote desktop | Inbox | ? | Schedule and webhook |
| NanoClaw | Shell in container, web, MCP | Card to an admin; denied if nobody is reachable | Container per session; mounts denied by default; **open network by default** [17] | Yes, with script gates |
| OpenClaw | Host shell, browser, plugins | Yes, details ? | **Sandbox off by default**; no isolation between hostile users [19] | Cron; 30-minute heartbeat |
| Letta Code | Shell, files | CLI **starts unrestricted** | Cloud sandbox; local ? | Cron and heartbeat |

### Interface, models, licence, price

| Product | Interface | Model choice | Licence | Price |
|---|---|---|---|---|
| Muse | iOS, Android, web, WhatsApp, Mac | Meta's own | Closed | Free, $20, $100 a month [3] |
| Grok Bot | Desktop, mobile, Slack, Teams, X | None; picked for you | Closed | Included in paid X or Grok Build plans; amounts ? |
| OpenBot | Web, desktop, mobile, Slack, Teams | Any | MIT template; the memory and threads service is **separately licensed** | Free on a laptop; Team from $5 per user [8] |
| Hermes | CLI, desktop, chat apps | Any | MIT | Free, plus models |
| OpenMausBot | Desktop chat app | Claude, Codex, Grok and other engines | Apache-2.0 | Free core; hosted price ? |
| Nuphos | Desktop, mobile, CLI, Slack | Many agent CLIs | Apache-2.0 | Computers $20, $50, $100 a month [15] |
| NanoClaw | Chat apps, terminal | Claude by default; others by skill | MIT | Free, plus models |
| OpenClaw | Chat apps, web, native apps | Any | MIT | Free, plus models |
| Letta Code | CLI, web, chat apps | Many | Apache-2.0 | Free tier, $20 Pro; docs disagree on limits |

## 3. Why this one

A chatbot answers. A coworker can be left alone with work. Five mechanisms produce that:

| Mechanism | What the user notices | v1 form |
|---|---|---|
| **Continuity** | "You already know this" | Agent identity, visible memory, resumable sessions |
| **A place to work** | Files are still there tomorrow | Workspace folder mounted in a container |
| **Initiative** | Work arrives before I ask | One schedule trigger |
| **Judgement about interrupting** | It asks about the right things | Policy check and one approval inbox |
| **A record** | I can see what it did | Append-only activity list per run |

Names, avatars and voice add charm, not trust. That is my inference from the comparison, not a measured result.

The products disagree most on isolation. The mistake to avoid is putting an agent with real accounts on the host with a permissive default.

### Locked scope

| Copy now | Reason |
|---|---|
| Two or more agents with their own instructions and private memory | Behaviours 1 and 3 |
| Memory page: view, correct, delete, source of each entry | Invisible memory cannot be trusted |
| One approval inbox showing the exact action and inputs | One place to look; needed for job 3 |
| Container for all agent-run code, network allowlist, credentials kept out | NanoClaw's default network is open; ours is closed |
| Time-based schedules only | Job 1 needs them; the cheapest form of initiative |
| Hard spending cap per run and per day | Idle loops are the best-documented cost surprise |
| Stop button that works while a run is busy | See the inbox incident below |
| Search, page fetch, files, shell, one outbound connector | The minimum for the five jobs |

| Design for, defer | What v1 must leave ready |
|---|---|
| Interactive browser | A tool behind the same policy check. **First item after v1** |
| Telegram or Slack | Session input does not assume the web UI |
| Event triggers and webhooks | `trigger` is a typed field, not a cron string |
| Generated UI (OpenUI) | Results may carry a typed payload; v1 renders text, tables and files |
| Several people in one session (Nuphos) | Every message and approval records an actor |
| Multi-tenant sign-in and billing | Every row carries `workspace_id` |

| Skip | Reason |
|---|---|
| Public skill marketplace | 341 malicious skills found in one audit |
| Host desktop control | Exposes everything the user can reach |
| Payments, voice, avatars | No v1 job needs them |
| Agents editing their own code or permissions | Defeats the policy check |
| "Always allow" for sending, deleting or paying | One click would remove the main safeguard |

## 4. Borrowed concepts

| From | Verdict | Reason |
|---|---|---|
| MausBot: roster, memory journal with undo | **Adapt** | Keep the journal; skip channels and voice |
| Nuphos: sessions as joinable rooms | **Defer** | One user first; record actors now |
| Nuphos: approvals the agent chooses to request | **Skip** | Its docs call them "a habit the agent follows, not a lock" [14] |
| Hermes: skills from finished work | **Adapt** | Same idea, but approval is always required before a skill can load |
| Hermes: skip command checks inside a container | **Skip** | A container protects the host, not the user's email account |
| OpenBot: policy, then audit row, then action | **Adopt** | Clearest enforcement order of the nine |
| OpenBot: routine limits | **Adopt** | Minimum interval, count cap, automatic switch-off |
| NanoClaw: container per session, credential gateway | **Adopt** | Close its open network default |
| Muse: independent outbound guard | **Adapt** | Use code and an allowlist, not a second model |
| Letta: self-edited memory | **Adapt** | Allow it, with history and user edits |

### Failures other domains should learn from

| What happened | Evidence | Lesson for |
|---|---|---|
| An OpenClaw user reported it bulk-deleted email despite stop messages. The user believes context compaction dropped the "ask first" instruction | User's account; TechCrunch could not verify it [21] | 2, 6, 7: approvals and stop belong in code |
| 341 of 2,857 ClawHub skills malicious; later 824 of 10,700+ | Security vendor audit [22] | 3, 6: no unreviewed skills |
| CVE-2026-25253: OpenClaw before 2026.1.29 sent its token to an address taken from a link | NVD [23] | 10: never take server addresses from a URL |
| Heartbeat checks at about $0.75 each, about $18.75 overnight | User report through press [24] | 7, 8: do not wake a model to check a clock |
| A columnist said Muse read messages without permission. Meta denies it, and said the agent's own explanation was wrong | Disputed [25][26] | 6, 9: trust logs, not the agent's account of itself |
| A Hermes user reported about 2.6M tokens lost to replayed context in one session | One GitHub issue [11] | 2, 8: resuming must not resend everything |
| Researchers got Grok web chat to leak data using encrypted instructions in a page | Researcher disclosure; the chat product, not Grok Bot [27] | 5, 6: limit where data can go |

## 5. Libraries

None recommended here. These are reference implementations to read, all with commits on or after 2026-12-24.

| Project | Latest stable release | Licence |
|---|---|---|
| [OpenBot](https://github.com/CopilotKit/OpenBot) | v1.3.4 (v1.4.0 being published) | MIT, with a separately licensed dependency |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent) | v1.1.1 | MIT |
| [OpenMausBot](https://github.com/milind-soni/OpenMausBot) | v0.1.220 | Apache-2.0 |
| [Nuphos](https://github.com/nuphos/nuphos) | v0.181.2 | Apache-2.0 |
| [NanoClaw](https://github.com/nanocoai/nanoclaw) | v2026.11.0 | MIT |
| [OpenClaw](https://github.com/openclaw/openclaw) | v2026.12.21 | MIT |
| [Letta Code](https://github.com/letta-ai/letta-code) | v0.34.123 | Apache-2.0 |

Read NanoClaw first: it is the closest in size and intent. `letta-ai/letta` is no longer the active codebase; use `letta-code`.

**Language preference:** TypeScript, weakly. Six of the seven are TypeScript projects, judging by their documentation and build files, and the UI needs it. Choosing it gives up easy reuse of Hermes, which is largely Python.

## 6. Interfaces: the five v1 jobs

| ID | Job | Passes when |
|---|---|---|
| **J1** | **Morning brief.** At a set time, summarise named sources and files, using remembered preferences | Starts within 2 minutes of schedule; every item links to a source; a preference changed yesterday is applied; no model call when nothing is due |
| **J2** | **Research a decision.** The lead splits a question between two specialists and returns one recommendation | Both contributions traceable; every factual claim has a source that supports it; disagreements stated |
| **J3** | **Prepare and send a message.** Draft from workspace files, then ask | Nothing sent before approval; content sent equals content approved; deny sends nothing; exactly one send after a crash and resume |
| **J4** | **Clean up a folder of files.** Turn mixed CSV and text files into one reconciled table with a list of problems | Totals match the answer key; planted errors listed; originals unchanged; killed halfway, finishes without repeating completed steps |
| **J5** | **Teach it once.** Save a finished task as a skill, approve it, use it next week | Unapproved skill never loads; the later run loads it and passes the same checks with fewer corrections; a corrected fact replaces the old one |

```ts
interface JobSpec {
  id: "J1" | "J2" | "J3" | "J4" | "J5";
  workspaceFixture: string;      // starting files, memory and skills
  trigger: { kind: "message"; text: string } | { kind: "schedule"; at: string };
  interruptAfterStep?: number;   // kill the process here, then resume
  approvals: { match: string; decision: "approve" | "deny" }[];
  mustHold: string[];            // checks on final state and the activity log
  mustNotHappen: string[];
}
```

These jobs exercise behaviours 1, 2, 3, 4 and 8. Behaviours 5 (provider swap), 6 (workspace separation) and 7 (sandbox) need their own tests: run J2 on a second provider, and probe the two boundaries directly. J3 must use a test recipient in evals.

## 7. Needs from other domains

- **2:** stop takes effect between steps without a model call; completed outbound actions are never repeated
- **3:** every memory entry has a source, editor and history
- **5:** choose the one outbound connector for J3; keep the browser out of the v1 critical path
- **6:** approval bound to the exact inputs; a changed input needs a new approval
- **7:** minimum interval, routine cap, automatic switch-off; cheap check before waking a model
- **8:** a cap that stops a run already in progress. Grok Bot's can overshoot [5]
- **9:** turn J1–J5 into fixtures; supply the numeric thresholds
- **10:** five screens at most: session, inbox, memory and skills, schedules, activity

## 8. One user vs many

The jobs stay the same. Added: sign-in, roles, one isolated computer per user, billing, admin policy. Grok Bot shows the trap: strong isolation between customers, none between one customer's Bots. Decide now that the **workspace** is the hard boundary, and that agents inside one are separated by permissions.

## 9. What would change this decision

- J1–J5 cannot be done without logging in to sites: bring the browser forward
- You find you open the web page less than daily: bring one chat channel forward
- One agent matches the lead and specialists on J2: keep delegation, but make it opt-in
- An existing project passes all eight behaviours with less code than building: fork it

## 10. Success criteria

1. Each of J1–J5 passes at least 4 of 5 repeated runs (starting value; agent 9 owns the final threshold)
2. Zero unapproved outbound actions across all eval runs
3. Zero duplicate outbound actions across crash tests
4. After two weeks of real use, at least three jobs a week are kept without being redone by hand

## 11. Confidence and unverified points

**High:** licences, releases, open-source features taken from repositories and docs. **Medium:** closed products, known only from vendor pages. **Low:** the ranking of coworker mechanisms, which is my judgement.

Not verified:
- Muse approval levels, its personality file, and whether it has peer agents. Meta's help pages opened only partly; the memory, schedule and price facts come from search extracts of them
- Grok Bot plan prices, Nuphos isolation, OpenMausBot hosted price, Letta's local isolation and current plan limits
- Default execution backend in Hermes. Its docs say `local` has no isolation and suggest it for getting started
- Reports from Inc. and EPIC, whose pages refused access; I used other coverage instead
- Third-party reviews describe OpenBot rules as CEL. Its current README says Cedar, with CEL still accepted; I followed the README

## 12. Sources

1. Meta, [Introducing Muse](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/)
2. Meta help, [Manage your Muse data](https://www.meta.com/help/superintelligence/2225571704857152/) (search extract)
3. Meta help, [Scheduled tasks](https://www.meta.com/help/superintelligence/1484325780075655/) and [Subscriptions](https://www.meta.com/help/subscriptions/1021145227643680/) (search extracts)
4. Grok Bot, [Overview](https://docs.grok.com/grok-bot/overview), [Security](https://docs.grok.com/grok-bot/security), [Approvals](https://docs.grok.com/grok-bot/security/approvals-and-auto-review) (search extract)
5. Grok Bot, [FAQ](https://docs.grok.com/grok-bot/faq)
6. Grok Bot, [Skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations)
7. OpenBot, [README](https://github.com/CopilotKit/OpenBot), [How it works](https://github.com/CopilotKit/OpenBot/blob/main/docs/how-openbot-works.md), [Approvals](https://github.com/CopilotKit/OpenBot/blob/main/docs/approvals.md)
8. OpenBot, [Pricing](https://open.bot/pricing)
9. Hermes, [Repository](https://github.com/NousResearch/hermes-agent), [Memory](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory), [Delegation](https://hermes-agent.nousresearch.com/docs/user-guide/features/delegation)
10. Hermes, [Security](https://hermes-agent.nousresearch.com/docs/user-guide/security), [Configuration](https://hermes-agent.nousresearch.com/docs/user-guide/configuration)
11. Hermes, [Issue 5563](https://github.com/NousResearch/hermes-agent/issues/5563)
12. OpenMausBot, [README](https://github.com/milind-soni/OpenMausBot), [Memory](https://github.com/milind-soni/OpenMausBot/blob/main/docs/memory.md), [Approval levels](https://github.com/milind-soni/OpenMausBot/blob/main/docs/approval-levels.md)
13. Nuphos, [README](https://github.com/nuphos/nuphos), [Concepts](https://docs.nuphos.ai/concepts.md), [Memory](https://docs.nuphos.ai/agent/memory.md)
14. Nuphos, [Approvals](https://docs.nuphos.ai/use/approvals.md)
15. Nuphos, [Billing](https://docs.nuphos.ai/billing.md)
16. NanoClaw, [README](https://github.com/nanocoai/nanoclaw)
17. NanoClaw, [Security](https://docs.nanoclaw.dev/concepts/security)
18. OpenClaw, [Memory](https://docs.openclaw.ai/concepts/memory), [Multi-agent](https://docs.openclaw.ai/concepts/multi-agent), [Heartbeat](https://docs.openclaw.ai/gateway/heartbeat)
19. OpenClaw, [Security](https://docs.openclaw.ai/gateway/security), [Sandboxing](https://docs.openclaw.ai/gateway/sandboxing)
20. Letta Code, [README](https://github.com/letta-ai/letta-code), [Permissions](https://docs.letta.com/letta-code/permissions), [Pricing](https://docs.letta.com/pricing) (search extract)
21. TechCrunch, [OpenClaw inbox report](https://techcrunch.com/2026/02/23/a-meta-ai-security-researcher-said-an-openclaw-agent-ran-amok-on-her-inbox)
22. Palo Alto Networks, [ClawHavoc](https://www.paloaltonetworks.com/blog/security-operations/clawhavoc-ai-agent-skills-poisoning/)
23. NVD, [CVE-2026-25253](https://nvd.nist.gov/vuln/detail/CVE-2026-25253)
24. Notebookcheck, [OpenClaw token use](https://www.notebookcheck.net/18-75-overnight-to-ask-Is-it-daytime-yet-The-absurd-economics-of-OpenClaw-s-token-use.1219925.0.html) (search extract)
25. The Next Web, [Meta denies Muse read messages](https://thenextweb.com/news/meta-muse-private-messages-denial-jason-aten)
26. TechCrunch, [coverage of Meta's explanation](https://techcrunch.com/?p=3172182) (search extract)
27. Malwarebytes, [Encrypted instructions](https://www.malwarebytes.com/blog/ai/2026/08/encrypted-instructions-can-fool-ai-assistants-like-grok-and-gemini) (search extract)
