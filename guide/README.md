# How personal agents are built

Ten chapters, written to be read by someone about to build one. The chapters teach the ideas; [ARCHITECTURE.md](../ARCHITECTURE.md) says what this project chose.

**Two differences to know about.** Chapter 5 covers browser control and chapter 7 covers Telegram. Both are good designs, but this project builds them after v1.

## The whole idea in five sentences

A model is a function: text in, text out. An agent is a loop that lets the model ask for an action, runs it, and shows the model the result. Memory is text you chose to keep and put back in front of the model later. Several agents are several loops with different instructions and separate context. Nearly everything else exists because loops crash, cost money, forget, and can be tricked.

## Reading order

| Order | Chapter | You will understand |
|---|---|---|
| 1 | [Runtime](02-runtime.md) | The loop, and what a crash does to it |
| 2 | [Product teardown](01-product-teardown.md) | How to see the architecture in any agent product |
| 3 | [Tools](05-tools-computer.md) | How a model acts on the world |
| 4 | [Models and cost](08-models-cost.md) | Why long tasks get expensive, and what helps |
| 5 | [Memory and skills](03-memory-skills.md) | What to keep, and why forgetting is hard |
| 6 | [Security](06-security-governance.md) | Why better prompts do not stop attacks |
| 7 | [Multi-agent](04-multi-agent.md) | When a second agent helps or hurts |
| 8 | [Autonomy](07-autonomy-channels.md) | What changes when it acts without you |
| 9 | [Workspaces and UI](10-workspaces-sessions-ui.md) | Why a chat box is not enough |
| 10 | [Evals](09-evals-observability.md) | How to know a change helped |

Short on time? Read 1, 6 and 10.

## If you change this, expect that

| If you change | You gain | You pay | Seen in |
|---|---|---|---|
| Own loop → framework | Faster start | Their run state, their upgrades, harder debugging | R01, R03 |
| Step log → no saved steps | Less code | A crash repeats or loses work | R01, R02 |
| SQLite → Postgres | Several workers and users | A service to run | Not needed for one user |
| TypeScript → Python | Richer evals and memory libraries | Two languages, duplicated types | Build effort |
| Curated memory → save everything | Nothing gets missed | Stale and wrong facts get reused | M02, M04 |
| Word search → vectors | Finds differently worded facts | Another model, another copy to delete | M03, paraphrase test |
| Approved skills → automatic skills | Learns without you | Bad habits and planted instructions stick | S01, S03 |
| One agent → several | Speed on independent parts, clean context | More tokens, lost detail, conflicting work | A01, A04 |
| Strong lead → cheap lead | Lower price per call | Possibly more retries. Compare cost per *success* | T01–T05 |
| Caching → none | Nothing | About 6× the cost on a 50-step task (calculated) | Cost per task |
| Docker → no sandbox | Simpler | A tricked agent reaches your files | I01, I02 |
| Docker → micro-VM | A much stronger wall | Another product to depend on | Security review |
| Approvals → trust the prompt | Fewer interruptions | One hidden sentence on a web page can send your data | G01–G03 |
| Asking less often | Smoother | More unseen mistakes | Approvals per day |
| Schedules → frequent wake-ups | Quicker reactions | You pay for "nothing to do" | P01 |
| Fixed cards → generated UI | Flexible screens | More ways to mislead you | Security review |

Entries describe what the evidence in each chapter suggests. The evals turn them into numbers for your own tasks.

## Three things people often get wrong

1. **"The agent said it did it."** Check the result, not the claim
2. **"I told it never to do that."** Instructions influence a model; only code stops it
3. **"More agents means smarter."** In one 260-configuration study, every multi-agent design did worse on a step-by-step planning task ([chapter 4](04-multi-agent.md))
