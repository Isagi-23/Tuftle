# How the agent loop works

## The simple version

A language model cannot do anything by itself. It reads text and produces text. An agent is a program that calls the model repeatedly and carries out what it asks for:

```text
history = [user message]
repeat:
  reply = ask the model (history + list of available tools)
  add reply to history
  if reply asks for no tools: stop, the reply is the answer
  run each requested tool
  add the results to history
```

Suppose you ask, "Book a table for Friday and email Sam."

1. The model asks for your calendar. Your program reads it and adds the result.
2. The model asks to book 7 pm. Your program books it and adds the confirmation.
3. The model asks to send the email. Your program sends it.
4. The model replies "Done", with no tool request. The loop ends.

Each full trip through this process is a **run**. Each model call or tool call inside it is a **step**. That is the whole idea; everything else keeps it reliable.

## What breaks in real use

The simple loop keeps `history` in the program's memory. Close the laptop during step 3 and everything is gone. If you start again, it may book a second table.

| Problem | What production adds |
|---|---|
| The program crashes | Save every step in a database |
| An action might happen twice | Record the intention first, and send a unique key |
| A risky action needs your consent | Save the run as waiting, and stop |
| Two workers pick up the same run | A lease: temporary ownership that expires |
| The conversation outgrows the model | Send a summary plus recent turns |
| You change your mind midway | An inbox, plus a cancel flag |

## The loop with those additions

```mermaid
flowchart TD
  A[Worker claims run] --> B{Cancelled, paused or over a limit?}
  B -- yes --> Z[Save state and stop]
  B -- no --> C{Unfinished tool step?}
  C -- no --> D[Read inbox, call model]
  D --> E[Save reply and requested steps]
  E --> F{Any tools requested, or new messages?}
  F -- no --> G[Completed]
  F -- yes --> B
  C -- yes --> R{Was it interrupted?}
  R -- yes --> S{Safe to retry or check?}
  S -- no --> U[Ask the user what happened]
  S -- yes --> V[Recover it and save the result]
  V --> B
  R -- no --> H{Policy check}
  H -- ask --> I[Save as waiting for approval]
  H -- deny --> J[Save the refusal for the model]
  J --> B
  H -- allow --> K[Save 'executing']
  K --> L[Do the action]
  L --> M[Save the result]
  M --> B
```

A waiting run uses no processor time. It is a row in a database. When you approve on Tuesday something requested on Sunday, a worker loads the row and continues.

## The gap you cannot close

Look at the last three boxes: save "executing", do the action, save the result. What if the power fails after the email goes out but before the result is saved?

On restart, the database says "executing". That is also what it would say if the crash came just *before* the email was sent. The two cases look identical from inside your program. No database or framework can fix this, because the email server and your database cannot commit together.

So ask what the outside service can do for you:

- **It accepts an idempotency key.** This is a unique ID sent with a request. Send the same ID again and the service recognises the repeat instead of acting twice. Retry with the same ID, while the service still remembers it.
- **It lets you look.** Tag a calendar event with the step's ID, then search for that tag. If it is there, record success.
- **Neither.** Stop and ask: "I may have sent this email. Did it arrive?"

Be suspicious of "exactly once" claims. They usually mean a *result* is recorded once. The action itself may still have run twice. Inside a single database it is achievable, because the change and the record are saved together.

## Long runs

**Context growth.** Every step makes the history longer, and models accept a limited amount. Keep the full history in the database, but send only a selection: instructions, a summary of older turns, and recent turns in full. Put large results in files and show the model a preview. Summaries lose details, so anything that must survive belongs in a file or in memory.

**Cancelling.** Cancel means "do nothing more", not "undo". A sent email stays sent. The final report should list what was finished and what is uncertain.

**New messages.** If you write "make it 8 pm instead" during a run, the message goes to an inbox and is read before the next model call. If the 7 pm booking has already been made, the model sees both facts and must change the booking. A message never counts as approval, even "yes, sounds good". Approval belongs to one exact action.

## If you choose X, you get Y

| If you choose | You get | You pay with |
|---|---|---|
| History in memory | A working demo in an afternoon | Everything is lost on restart |
| Your own loop and a step log | Every state visible in a table; prompts can change while a run waits | You write and test recovery |
| A framework such as LangGraph or Mastra | Approvals and storage ready-made | Its rules: in LangGraph, code before a pause runs again on resume |
| A durable engine such as DBOS or Temporal | Tested recovery, timers and queues | Another service or Postgres, and code that must replay identically |
| Always retrying after a crash | Runs rarely get stuck | Occasional duplicate emails or payments |
| Never retrying after a crash | No duplicates caused by retries | Harmless searches also stop and wait for you |
| SQLite | One file, easy to back up, no server | One writer at a time, one machine |
| Postgres | Many workers and customers | A server to run |
| TypeScript | One language for agent and web screen | Fewer evaluation and research libraries |
| Python | The widest choice of evaluation tools | Two languages once you build the web screen |

For this project: TypeScript, our own loop, a step log and SQLite, with Postgres later.

## Common failures and how to spot them

| Symptom | Likely cause | Check |
|---|---|---|
| Same email sent twice | Retried without a key, or the model asked twice | Two steps with the same tool and input |
| Run stuck in `running` | Worker died and nothing reclaimed it | Lease expired but owner unchanged |
| Run restarts forever | One step crashes the worker each time | Recovery count rises, no new finished steps |
| Provider rejects the history | A tool call lost its result during trimming | Tool call IDs without a matching result |
| Approved one thing, another happened | Input changed after approval | Approved input hash differs from the executed one |
| Agent forgets an early instruction | Lost in a summary | Compare the summary with the full history |
| Your message was ignored | It arrived as the run finished | Inbox message left behind a completed run |
| "Database is locked" errors | A transaction stayed open during a slow call | Model or tool calls inside a transaction |

The best single test is blunt: kill the process at every arrow around "do the action", restart, and count what the outside world received.

## What to read next

- **Decision record:** [02-runtime](../decisions/02-runtime.md) has the tables, states and tool contract
- **Tools (chapter 5)** for how each tool declares whether it is safe to repeat
- **Security (chapter 6)** for who decides that approval is needed
- **Models (chapter 8)** for how much context to send, and when to summarise
- [Temporal on activities](https://docs.temporal.io/activity-definition): a clear account of the crash gap
- [Stripe on idempotent requests](https://docs.stripe.com/api/idempotent_requests): how a real service handles keys
- [LangGraph on interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts): the re-run behaviour in detail
