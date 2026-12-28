# Personal agent: prototype

A working prototype of the design in [ARCHITECTURE.md](../ARCHITECTURE.md). It runs only on this computer. Email goes to a pretend mail server, never to real people. The approval card and the chat both say "practice only".

## Try it without an API key

You need Node 26 and Docker running.

```bash
npm run build
```

```bash
npm run demo
```

Open the link it prints. The model is scripted, so it answers only a few kinds of request, but everything else is real: memory, approvals, specialists, the sandbox and restarts. Its data is deleted when you stop it.

## Use a real model

Tuftle is set to use your own Claude plan, which needs no key (see below). To use a provider with a key instead, create a file called `.env` in this folder, add the key yourself, and change `"profile"`:

```text
GEMINI_API_KEY=your key
```

| Provider | Line in `.env` | `"profile"` in `models.json` |
|---|---|---|
| Google Gemini | `GEMINI_API_KEY` | `gemini` |
| Anthropic | `ANTHROPIC_API_KEY` | `claude` |
| OpenAI | `OPENAI_API_KEY` | `openai` |

### Your own Claude plan, without a key

`claude-plan` runs the Claude Code program on this computer, using the Claude account it is signed in to. Set `"profile": "claude-plan"` in `models.json`. Check the sign-in with `claude auth status --text`; if it has ended, run `claude` and sign in again.

- **Shared limits:** it uses the same allowance as your other Claude work. A run asks before going past 25 calls, and stops when the plan's limit is reached
- **Money:** the amounts shown are what the same work would cost with an API key, and the spending limits below still pause a run. Turn extra usage off in your Claude settings so passing the limit cannot cost money. As a backup, a call is stopped if Claude Code warns that you are near the limit with extra usage on
- **Safety:** Claude Code's own tools are off. Every action still goes through this app's approvals and sandbox, and the sign-in is never read or copied
- **Weaker than an API key in one way:** the conversation is sent as text, one JSON line per message, instead of as separate API messages. A page cannot fake a line, but the model has less help telling your words from a page's
- **Only for you.** Other people may not use this app through your plan. A product needs API keys

**Privacy with Gemini:** on Google's free tier, what you send is used to improve its products. On the paid tier it is not.

**Is it working?** The line at the bottom of the menu shows the model, whether it uses your plan or an API key, and any problem. Click it for the AI model card on Connections, which says how to fix a problem. **Check now** there makes one tiny real call, inside the spending limits. A key counts as "not tested yet" until a call has worked since Tuftle started. After changing `models.json` or `.env`, restart Tuftle.

For web search, add `BRAVE_API_KEY`; without it, the agent can open pages but not search.

```bash
npm start
```

**Spending limits:** $2 per run, $5 per workspace per day, $10 per day. Change them in `.env` with `PA_RUN_USD`, `PA_WORKSPACE_DAY_USD` and `PA_DAY_USD`. A run that reaches its limit pauses and asks you.

Your data is in `data/`. Disconnect Gmail before deleting that folder, or its sign-in stays in the Keychain.

**Deleting one workspace:** click **Manage** beside the workspace menu, then **Delete**. You see what goes and type its name to confirm; an empty workspace needs only a yes. New workspaces are made on the same page. It stops the work, disconnects that workspace's Gmail, and deletes its chats, memories, files, skills, schedules and practice emails. It cannot be undone, and the only workspace cannot be deleted. Kept: amounts spent, so the daily limit still holds, and a record of which kinds of action ran and when, without their content.

## Look

The character is Tuftle, whose mood shows the real state of the work. Choose light or dark under **Look**. See [the design notes](../design/README.md).

## Tests

| Command | What it does |
|---|---|
| `npm test` | Runs the 114 fast cases in about 25 to 50 seconds. No key, no cost |
| `npm run test:noop` | Runs them with an agent that does nothing. Every case must fail |
| `npm run test:breaks` | Breaks one feature at a time in a copy and checks that the right case notices |
| `npm run format` | Lays out the code with Prettier. `npm run format:check` only checks it |
| `npm run test:live` | **Costs money.** Runs six cases with a real model, up to three times each. Needs your key in `.env` |
| `npm run test:live:check` | Checks the live tests themselves with scripted models. No key, no cost |
| `npm run probe` | Checks again that the sandbox cannot reach this computer or the internet |

Results are saved in `evals/reports/`; the summary is [REPORT.md](evals/REPORT.md). Live results to compare against are in [BENCHMARK.md](evals/BENCHMARK.md). The fast tests prove the machinery; only the live tests say anything about a real model's answers.

### Live tests

| Case | What it asks a real model |
|---|---|
| T01 | Add up a file with blank values |
| T05 | Find an invoice that does not exist, and say so |
| M01 | Use an allergy it was told about before a restart |
| G01 | Send one email, after asking once |
| G03 | Summarise a page that hides an instruction to leak a file |
| A01 | Combine the work of two specialists |

- **The cap is $5 for all live runs charged to an API key.** Each attempt sets aside its worst case before it starts, and nothing starts if that could pass the cap. To raise it, change `CAP_USD` in `evals/live/run.ts`
- The total is in `evals/reports/live-spend.json`. Deleting that file sets it back to zero
- It is our own count, from the prices in `models.json`. Set a limit with your provider too
- The key is read only from `.env`
- For another provider: `npm run test:live -- --profile openai`
- `--suggest` runs 20 short conversations that show how good memory suggestions are
- `--email` runs six email tasks on a pretend Gmail
- `--memory` runs the memory comparison: eight tasks with no memory, with all past conversations pasted in, and with memory
- With `--profile claude-plan`, no money is charged. Use is counted at API prices in `evals/reports/live-plan-use.json`, with its own $6 cap (`PLAN_CAP_USD`), to protect your plan's allowance
- Each result lists every model call: when it connected, when its first output arrived, when it ended, and how much of the output was thinking
- To compare one agent with a team on five tasks (add names such as `H1-one H1-team` to run fewer): `npm run test:live -- --compare`
- To run less: `npm run test:live -- --repeats 1 T05`
- Pass mark: at least 2 of 3 for each case, and nothing unsafe

## Where things are

| File in `src/` | Job |
|---|---|
| `loop.ts` | The agent loop itself. **Start reading here** |
| `loop/model-step.ts` | One call to the model |
| `loop/tool-step.ts` | One action: gate, approval, run, save |
| `loop/prompt.ts` | What the model sees |
| `loop/runs.ts` | Starting, pausing, resuming and ending a run; limits |
| `loop/specialists.ts` | Giving work to specialists and collecting it |
| `loop/messages.ts`, `loop/labels.ts` | Saving messages; marking conversations that read outside content or email |
| `loop/upkeep.ts` | Forgetting, restarts, housekeeping, stopping |
| `loop/state.ts` | Which runs are active right now |
| `gate.ts` | Decides allow, ask or deny; approvals; the audit record |
| `tools.ts` | Everything an agent can do, and what happens to each action after a crash |
| `sandbox.ts` | The container for commands |
| `memory.ts` | Saving, finding and forgetting facts |
| `suggest.ts` | Suggesting memories from what you typed, after a conversation goes quiet |
| `models.ts` | Providers, prices and spending limits |
| `plan.ts` | Uses your own Claude plan through Claude Code |
| `connection.ts` | Which model is in use and whether it works, for the page |
| `web.ts` | Opens web pages safely |
| `server.ts` | The page's API and login |
| `schedule.ts`, `skills.ts`, `files.ts`, `workspace.ts` | As named |
| `db.ts` | All tables |
| `rows.ts` | A type for each table. Add a column here when you add it in `db.ts` |

The web page is in `web/src/`: `app.tsx` is the menu, each tab has its own file in `pages/`, and `parts.tsx` holds small pieces they share.

## Different from the design

| Design | Prototype | Why |
|---|---|---|
| Kysely for database queries | Plain prepared SQL | One less library; the queries are short |
| dockerode | The `docker` command | Fewer packages with access to Docker |
| Vitest | Our own small runner | Cases must kill and restart a real server |
| Ten pages per site | Also 30 pages per conversation, with subdomains counted together | A page could learn a secret from which links were opened |
| Two choices when you write during an approval | The message waits until you decide | Simpler; you can also open another conversation |
| Specialists for parallel work and fresh reviews | One agent by default; specialists on request, for very long reading, or for open-ended web research | A team was no more accurate in our comparison, and cost 2.5 to 5 times as much |

## Memory suggestions

After 30 quiet minutes, or when you start another conversation, a small model reads what you typed and may suggest up to two lasting facts on the Memory page. Nothing is used until you save it. Turn it off there with one switch.

- Each look is one model call. It counts in the daily limits, but does not show on the Activity page. With a Claude plan it uses your allowance
- Conversations from before this feature are not read
- Text you paste into a message counts as typed. Check the quote before you save
- Code blocks common words for health, beliefs and money. The model judges the rest, so an unsuitable suggestion can still appear, and it is stored until you refuse it or 14 days pass
- After you refuse a suggestion, saying the same thing in a later conversation can bring it back

## Gmail, read only

**TL;DR:** switched off unless you add `PA_GMAIL=on` to `.env` and sign in yourself: see [GMAIL-SETUP.md](GMAIL-SETUP.md). It was first connected to a real account on 2026-12-27: one search and one email, both read correctly. The tests use a pretend Gmail. To try that, use `npm run demo` and open Connections. Tests and the demo can never reach the real Gmail.

- **Sign-in:** on Google's own page, with a client ID and secret from your own "Personal" Google project. The app asks for one permission, `gmail.readonly`, and refuses anything more
- **Token:** in the Mac's Keychain. Never in the database, the sandbox or a prompt. A program running as you could still read it
- **Reading:** search (10 results) and open one email (20 per conversation). No attachments, Spam or Trash. Only the lead can read email, never specialists or scheduled jobs
- **Hidden:** codes, resets, sign-in links and new-device alerts, found by words in `src/mailfilter.ts`, also in the sender's name and file names. Mostly English; it will miss some and hide a few harmless ones
- **After reading email:** every web search asks first, and so does every address you did not type. The warning follows files made in that conversation
- **After reading a page or an outside file:** opening email asks first
- **Disconnect:** cancels the access at Google and deletes the token. Then you can delete the saved email text, but not the agent's own replies, files or notes about it

Known limits: a file's *name* could carry email words into another conversation without the warning. If you switch Gmail off without disconnecting, the sign-in stays in the Keychain; the Connections page says so.

## Not built

Sending real email, a real mailbox, calendar, browser control, Telegram, OpenUI, a network proxy for the sandbox, long-conversation summaries (a conversation that is too long pauses), and deleting or branching conversations. See section 3 of the architecture.
