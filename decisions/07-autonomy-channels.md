# 07. Autonomy and channels

## 1. Decision

- **Triggers:** v1 has user messages, cron schedules and one-time schedules. A heartbeat (a regular "anything to do?" wake-up) is an ordinary schedule, off by default, with a free code check before any model call. Incoming webhooks wait until after v1; the trigger shape already allows them.
- **Scheduler:** our own 30-second ticker over the database. Croner only calculates the next time.
- **Brakes:** every run has time, step, repeat and no-progress limits enforced by code, not by the prompt.
- **Unattended runs** may read, draft and write inside their workspace. Anything the policy marks "ask" parks the run.
- **Self-scheduling:** an agent may propose a schedule; the user approves it.
- **Channels:** the web app is the control surface. Telegram private chat is the one chat channel, using long polling (we ask Telegram for messages, so no public address is needed). Chat can deny or stop, never approve.
- **Hosting:** prototype on the laptop; daily use on one small Linux server.
- **Language preference:** TypeScript. Python would lose Croner and grammY, but croniter and aiogram cover the same jobs, so this domain should not decide the language.

All numeric limits below are our starting values, to be tuned with evals, unless a source is named.

## 2. Options compared

**What starts a run**

| Option | Idle cost | Reaction time | Main risk | v1 |
|---|---|---|---|---|
| Schedule | None between runs | Up to one period | Missed or duplicate runs | Yes |
| Heartbeat | Paid on every wake | Up to one interval | Cost, noise | As a schedule, off |
| Webhook | None | Seconds | Public endpoint, forged or hostile content | Later |

**Idle cost**

`monthly cost = wakes/day × 30 × pass rate × steps × (input tokens × input price + output tokens × output price) ÷ 1,000,000`

Pass rate is the share of wakes that reach a model. Prices are Anthropic list prices used as an example [1], uncached. Token counts are assumptions.

| Setup | Assumptions | Per month |
|---|---|---|
| Heartbeat in the main session | 48 wakes, 100%, 1 step, 30k in, 500 out, $2/$10 | $93.60 |
| Fresh session, small model | 48 wakes, 100%, 1 step, 6k in, 500 out, $0.10/$0.50 | $1.22 |
| Code check first, then a mid-size model | 32 wakes, 10%, 5 steps, 12k in, 500 out, $2/$10 | $13.92 |
| Code check, nothing changed | 0% pass | $0 |

Context size and model matter more than the interval. The third row costs more than the second because it does real work.

**Chat channel**

| Option | Sender check | Public address | Problem | v1 |
|---|---|---|---|---|
| Web only | App login | No, on a private network | Nothing reaches the user's phone | Always present |
| Telegram | Numeric user ID | No | Provider can hold the content; not a secret chat | Yes |
| Slack | Workspace and user ID | No, with Socket Mode [2] | Needs a workspace and app setup | Later |
| Email | DMARC (proof that a domain sent the mail) plus allowlist | No, with IMAP | Hostile content, slow conversation | Later |

**Hosting**

| Option | For | Against |
|---|---|---|
| Laptop | Free, local files | Sleeps, travels |
| Home machine | Private; an M4 Mac mini idles at about 4 W [3], roughly 35 kWh a year | Purchase, home network and power |
| Small server | Always on, closest to a product | Personal data and credentials live off-site; about €5.49 a month and up before VAT at Hetzner [4], size to be chosen |

## 3. Why this one

Schedules cover most personal jobs and are easy to replay in a test. OpenClaw reached a similar place: its heartbeat has been **migrated into ordinary automation jobs**. A new install has one 30-minute "Proactive check", turned off [5].

**Scheduling rules**

| Case | Rule |
|---|---|
| Time zone | Store an IANA zone (`Europe/Paris`) and the cron text; store `next_run_at` in UTC |
| Daylight saving | A daily job at a skipped time runs at the first valid time after the gap; at a repeated time it runs once. Use Croner with `fixedTimeRule: "no-wildcard"` so `30 2,14 * * *` counts as fixed-time too [6] |
| Missed recurring run | Run once if lateness is under half the period, clamped to 2 minutes–2 hours (Hermes's rule [7]); otherwise record it as missed |
| Missed one-time run | Run late, labelled late, for up to 24 hours; then notify |
| Overlap | Skip the new occurrence and record it |
| Duplicate | Unique key on `(schedule_id, scheduled_for)`. Insert the run and advance `next_run_at` in one transaction |
| Restart | Resume the same `run_id`; never create a second run |

OpenClaw's docs warn that tool actions can happen twice when a crashed scheduled turn is retried [8]. The database key prevents duplicate *runs*; domain 2's step records must prevent duplicate *actions*.

**Stop conditions**

| Limit | Attended | Unattended |
|---|---|---|
| Active time, excluding approval waits | 60 min | 15 min |
| Steps, including delegated runs | 100 | 40 |
| Same tool, arguments and result in a row | Warn at 3, block at 5 | Same |
| Same tool failing with different arguments | Warn at 3 | Stop at 8 |
| Steps without progress | Notify at 8 | Stop at 8 |

- Progress means a new result hash, a changed file or a completed plan item. The model saying "progressing" does not count.
- Two blocked calls end the run. Declared polling tools are exempt from the repeat rule but not from time or steps.
- At a limit, the agent gets one final call without tools to summarise, then the run ends as `stopped`, not `completed`. We give no earlier warning: Hermes removed its 70% and 90% warnings because models abandoned tasks early [9].
- The user can grant one run up to 4 hours and 300 steps.

**Background control:** the run page shows the current step, elapsed time, limits left and last result. Steer, pause and cancel take effect at the next step boundary. Cancel also aborts a model call in progress. Completed outside actions are listed, not claimed as undone.

**When to interrupt**

```
if approval_needed or user_set_reminder or failed_or_stopped or security_event: NOW
elif seen(dedup_key, 7 days): SILENT
elif deadline and deadline < next_digest and user_can_act: NOW
elif changed_since_last_report: DIGEST
else: SILENT
```

- Quiet hours (22:00–08:00 local) hold `NOW` items, except security events, user-set reminders and items whose deadline falls before quiet hours end.
- At most 3 deadline interruptions a day, 30 minutes apart; the rest join the daily digest. Approvals are grouped into one notice.
- The model may suggest a deadline but must point to its source. Code makes the decision. Silent results are still logged.
- Each message has "useful" and "should have waited" buttons, which make the rule measurable.

**Unattended authority (request to domain 6)**

| Action | Attended | Unattended |
|---|---|---|
| Read approved sources, write in workspace | Allow | Allow |
| Create a draft | Allow | Allow |
| Send, publish, buy, delete outside workspace | Ask | Park and ask |
| Create or widen a schedule | Ask | Park and ask |
| Change policy, credentials or own limits | Deny | Deny |

What started the run sets the mode; an open browser tab does not. An unanswered approval expires as denied after 24 hours. Hermes instead denies dangerous commands in scheduled runs immediately by default [10]; parking is better here because our runs can be resumed.

**Self-scheduling limits**

- 5 active agent-proposed schedules per workspace, at least 15 minutes apart, expiring after 30 days.
- The approval shows the task, permissions and next three times.
- A run may postpone its own unfinished work with `continueLater`: at least 15 minutes ahead, at most 3 times per original trigger. The count passes to child runs.
- 50 unattended runs per workspace per day, across all causes.
- One switch pauses all unattended work.

**Chat approvals:** a chat account can be taken over, a card can hide details, and a phone may be unlocked. The bot therefore sends a short notice with a link to the web approval. Deny, pause and cancel are allowed in chat because they only reduce what happens.

## 4. Borrowed concepts

| Concept | Choice | Reason |
|---|---|---|
| OpenClaw heartbeat | Adapt | Now a normal job there; we add a code check first |
| OpenClaw quiet reply (`NO_REPLY`) | Adapt | We use a structured result, not a magic word |
| Hermes catch-up window | Adopt | Avoids a burst of stale runs |
| Hermes pre-check (`wakeAgent: false`) | Adopt | Idle checks cost no tokens |
| Hermes ban on scheduling from scheduled runs | Adapt | Allow a proposal, not creation |
| Hermes execution backends | Adapt | Keep one replaceable interface; v1 has Docker only. Hermes also lists local, SSH, Modal, Daytona, Vercel and plugins [9] |
| Hermes unlimited steps by default | Skip | Unattended work needs a ceiling |

## 5. Libraries

| Library | Version | Licence | Released | Use |
|---|---|---|---|---|
| [Croner](https://github.com/Hexagon/croner) | 11.2.1 | MIT | 2026-12-24 | Next-time calculation |
| [grammY](https://github.com/grammyjs/grammY) | 1.48.1 | MIT | 2026-12-25 | Telegram |
| [croniter](https://github.com/pallets-eco/croniter) (if Python) | 8.0.1 | MIT | 2026-12-20 | Same as Croner; its daylight-saving behaviour needs testing |
| [aiogram](https://github.com/aiogram/aiogram) (if Python) | 3.34.0 | MIT | 2026-11-22 | Same as grammY |

Versions come from npm and PyPI. Pin them; the first two were released within the last two days.

## 6. Interfaces

```ts
type Trigger = {
  id: string; tenantId: string; workspaceId: string; agentId: string;
  sessionId?: string; userId: string;
  kind: "message" | "schedule" | "event" | "continuation";
  dedupKey: string; scheduledFor?: string;   // UTC
  rootTriggerId: string; continuationCount: number;
  mode: "attended" | "unattended";
};
type Schedule = {
  id: string; workspaceId: string; agentId: string; task: string;
  when: { cron: string; timeZone: string } | { at: string };
  createdBy: "user" | "agent"; approvedBy: string;
  precheck?: string; expiresAt?: string; enabled: boolean;
};
type RunLimits = { activeMs: number; steps: number; noProgressSteps: number };
type RunControl =
  | { type: "steer"; text: string }
  | { type: "pause" } | { type: "resume" } | { type: "cancel" };
type StopReason = "done" | "time" | "steps" | "repeat" | "no_progress"
  | "budget" | "cancelled" | "error";
type RunReport = {
  outcome: "nothing" | "update" | "failure"; summary: string;
  dedupKey: string; deadline?: { at: string; sourceRef: string };
};

interface Channel {
  id: string;
  start(accept: (m: InboundMessage) => Promise<void>): Promise<void>;
  send(to: ChannelIdentity, m: OutboundMessage):
    Promise<"sent" | "failed" | "unknown">;
  stop(): Promise<void>;
}
type ChannelIdentity = { channel: string; externalUserId: string;
  externalChatId: string; userId: string; tenantId: string };
type InboundMessage = { dedupKey: string; externalUserId: string;
  externalChatId: string; isPrivate: boolean; text: string;
  containsForwarded: boolean; receivedAt: string };
type OutboundMessage = { text: string; link?: string;
  safeActions?: ("deny" | "pause" | "cancel")[] };
```

**Message path:** save to an inbox → drop duplicates → require a private chat and a paired numeric ID → load that chat's selected workspace and session → start or steer a run. `/workspace` and `/new` change the selection. Replies always name the workspace. Unknown senders get no reply.

**Pairing:** the signed-in web app shows a single-use code that lasts 10 minutes; the user sends it to the bot. Five wrong tries block that sender for an hour. Usernames are never used as identity. Forwarded text is treated as untrusted content.

Telegram keeps undelivered messages for at most 24 hours [11]. grammY's built-in polling processes each update at least once and can repeat up to 100 after a crash [12], hence the inbox key.

## 7. Needs from other domains

- **1:** confirm Telegram belongs in v1, after the eight prototype behaviours.
- **2:** atomic trigger-to-run insert, step-boundary controls, parked runs, no repeated actions.
- **4:** delegated runs inherit the parent's remaining time, steps and continuation count.
- **5:** mark tools as polling or outside-effect; return stable results for hashing.
- **6:** the unattended table; tighter rules after reading untrusted content; permissions checked again when a schedule fires; storage for the bot token.
- **8:** a cheap model for checks; a `budget` stop signal; daily unattended spending cap.
- **9:** a controllable clock, plus trace fields for trigger, stop reason and interruption decision.
- **10:** run page, digest, schedule list, global pause, and private access from a phone so links work.

## 8. One user vs many

Tenant and user IDs already sit on each record. A product adds several scheduler workers claiming rows with a lease, fair queues, per-tenant limits, signed webhooks and possibly one bot per tenant.

## 9. What would change this decision

- Jobs that need a reaction within a minute: add signed webhooks.
- The user already lives in Slack, or objects to Telegram holding messages: switch the adapter.
- Desktop control or local files are central: use a home machine.
- Domain 2 picks a workflow engine with durable timers: drop our ticker.

## 10. Success criteria

1. In 1,000 simulated restarts and clock changes: no duplicate runs, and every missed occurrence recorded.
2. All seeded loops stop within the limits; under 2% of healthy test tasks are stopped wrongly.
3. At least 80% of rated deadline interruptions are "useful", with no missed deadline in the labelled test set.
4. No unattended run completes an "ask" action without a recorded web approval.

## 11. Confidence and unverified points

High confidence: schedules, database keys, code-enforced limits, no chat approval. Medium: numeric limits, Telegram, server over home machine.

Unverified:
- Recent repository commits; GitHub's API refused the requests. Registry release dates were checked instead.
- Croner's daylight-saving behaviour comes from its README, not from a test.
- grammY's support for Bot API 10.5, the current version.
- Which server size is enough, and its exact price.
- Hermes's docs state both that scheduling tools are disabled in scheduled runs and that an opt-in exists. We did not test which applies.

## 12. Sources

1. [Claude model prices](https://platform.claude.com/docs/en/models/haiku-5-5/overview)
2. [Slack Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/) (read through search results)
3. [Mac mini power use](https://support.apple.com/en-us/103253) (read through search results)
4. [Hetzner Cloud](https://www.hetzner.com/cloud/)
5. [OpenClaw heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
6. [Croner README](https://github.com/Hexagon/croner)
7. [Hermes scheduled tasks](https://hermesagent.com/docs/user-guide/features/cron) (the older nousresearch.com address redirects here)
8. [OpenClaw: how automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
9. [Hermes configuration](https://hermesagent.com/docs/user-guide/configuration)
10. [Hermes security](https://hermesagent.com/docs/user-guide/security)
11. [Telegram Bot API](https://core.telegram.org/bots/api)
12. [grammY reliability](https://grammy.dev/advanced/reliability)

Also read: [OpenClaw schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules), [OpenClaw loop detection](https://docs.openclaw.ai/tools/loop-detection), [OpenClaw email trigger](https://docs.openclaw.ai/automation/imap), [Telegram FAQ](https://telegram.org/faq).
