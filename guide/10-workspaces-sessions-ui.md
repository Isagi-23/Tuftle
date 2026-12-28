# Workspaces, sessions and the interface

## Why an agent needs more than a chat box

A chatbot answers. If the answer is wrong, you read it and move on.

An agent acts. It may work for 20 minutes, hand jobs to other agents, change files and send email. A chat box hides most of that. An agent's interface has three jobs:

1. **Visible work.** What is it doing now, and what has it already done?
2. **Control.** Can I stop it, correct it or say no?
3. **Trust.** Does the screen show what will really happen, or only what the model says will happen?

The third is easy to miss. "I'll send a quick note to Alex" is the model's description. The recipient, account and full message are facts held by the system. Approve the facts, not the description.

## Workspace, session, run

Think of a **workspace** as a locked office. It holds files, agents, memory and connected accounts. "Personal" and "Client work" should be two offices, so a fact or file from one does not appear in the other.

A **session** is one ongoing conversation or job in that office. A **run** is one burst of work inside a session.

Memory belongs to the workspace, not the session. That has a consequence people often miss: deleting a conversation does not automatically delete what the agent learned from it. Our delete screen offers both choices.

Branching has a similar catch. A branch copies the conversation, but it cannot rewind the world. An email sent before the branch point is still sent.

## The window is not the worker

In a simple chat app, the reply travels down one connection. Close the tab and the reply may be lost.

Our server does the work and writes each event to a numbered log. An **event** is a small record such as "text added", "tool started" or "approval requested". The browser is only a viewer. It can disappear, return and ask, "What happened after event 41?"

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant L as Event log
    participant A as Agent run
    B->>S: Send message
    S->>A: Start run
    A->>L: Save events 1 to 41
    L-->>B: Show events 1 to 41
    Note over B: Laptop closes
    A->>L: Save events 42 to 57
    A->>L: Save 58, approval needed
    Note over A: Run waits
    B->>S: Load snapshot
    S-->>B: Current view, up to event 58
    B->>S: Send events after 58
    B->>S: Approve exact action
    S->>A: Check approval and continue
    A->>L: Save event 59 onward
    L-->>B: Show new events
```

A **snapshot** is the current state in one response. It saves the browser from replaying a long history. Three rules make this reliable:

- Save before sending, so a crash cannot lose something the user already saw.
- Number every event, so gaps and duplicates are obvious.
- Ignore any number already seen.

## What AG-UI does, and does not do

**AG-UI** is an open protocol that names the events passing between an agent and an interface. It covers text, tool calls, shared state, subagents and pauses for human input. Using it saves us from inventing those names.

It is not a user interface. CopilotKit makes React components that use it, but the protocol works without them.

It also does not solve reconnection. AG-UI 1.0's standard web transport says a broken stream cannot be re-entered. We keep its events and send them through our own numbered stream, using **server-sent events (SSE)**: a normal web response that stays open while the server adds messages.

## Can the agent design its own screens?

AG-UI and OpenUI sound alike but do different jobs. **AG-UI carries news**: "a tool started", "approval needed". **OpenUI describes a picture**: "a table here, a chart there". You can use either without the other. This project uses AG-UI's event names now and plans OpenUI for after v1.


It can, and this is called **generated UI**. There are three levels of freedom:

1. **Fill in our card.** The model supplies table rows. We control the table.
2. **Arrange approved parts.** The model combines charts, forms and buttons from a catalog. OpenUI and A2UI work this way.
3. **Supply a web page.** MCP Apps lets a tool provide HTML, isolated inside a restricted frame.

More freedom gives richer results and more ways to mislead. A model that has read a malicious web page could draw a convincing "Session expired, enter your password" form without running any code. A catalog limits *what* can be drawn, not whether it is honest.

We start at level one, with display-only cards. The approval screen stays outside the model's control permanently.

## What a good approval shows

Bad:

> The agent wants to use `email_tool`. Allow?

Better:

> **Send email** to **alex@example.com** from your **personal** account.
> Subject and full message are shown below.
> **This cannot be undone.**

The second lets you catch a wrong recipient. Behind it, the system stores a fingerprint, or **hash**, of the exact arguments. If anything changes after you approve, the fingerprint no longer matches and the action is refused.

Approvals also need restraint. If you see 40 a day, you will stop reading them. The policy check should allow harmless work and save questions for actions that matter.

Finally, the agent must not be able to open its own approval page. If its browser can reach that page while signed in as you, it can approve itself.

## If you choose X, you get Y

| If you choose | You get | You pay with |
|---|---|---|
| Work tied to the open tab | Very little code | Closing a laptop can lose the job |
| A numbered, saved event log | Reliable catch-up and a history to debug | Storage and cleanup rules |
| Replay from server memory only | Quick recovery from short drops | A server restart loses the replay |
| AG-UI events with your own screen | Standard names and a small interface | You build the components |
| CopilotKit components | A chat screen sooner | More packages and its server runtime; its documented persistence uses a separate product |
| Fixed cards | Predictable, testable screens | New layouts need code |
| Model-written interfaces | Flexible results | A larger security and testing burden |
| A web app | Any device with a browser | Fewer desktop features |
| Electron | Desktop integration and one browser engine | Packaging, updates and larger downloads |
| Tauri | A smaller desktop app | Rust, and different browser engines by system |
| One big workspace | Everything is easy to find | Personal and work context mix |
| Many workspaces | Clear separation | Accounts and skills must be added to each |

## Common failures and how to spot them

| What you see | Likely cause | Check |
|---|---|---|
| Text repeats after reconnecting | The browser applied an event twice | Compare event numbers |
| Work disappears after a refresh | Events were sent but not saved | Restart during a run and compare the log |
| "Working" never ends | The final event was missed | Compare the screen with the stored run status |
| The same message starts two runs | A retry had no unique message ID | Send the same request twice |
| The seventh tab will not load | Browser connection limit | Count open streams |
| Approved action differs from the card | The card showed a summary, or arguments changed | Compare displayed and executed hashes |
| The agent approves itself | Its browser can reach the UI | Try opening the UI from the sandbox |
| A deleted chat still influences answers | A memory was kept | Open the memory viewer and check its source |
| Facts appear in the wrong workspace | A query lacks its workspace filter | Store a unique fact in each and search the other |

## Try this first

Build the plain version before polishing it. Start a run that counts to 100, one number per second. Close the tab at 20 and reopen it at 60. You should see every number once, then live updates. If that fails, a prettier chat screen will only hide the problem.

## What to read next

- Chapter 2, runtime: how a run pauses and survives a crash
- Chapter 6, security: who decides when approval is needed
- Chapter 3, memory: how facts are corrected and forgotten
- [AG-UI event types](https://docs.ag-ui.com/concepts/events)
- [How SSE reconnects](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [Nuphos on tasks](https://docs.nuphos.ai/use/tasks.md), a real example of sharing and archiving
