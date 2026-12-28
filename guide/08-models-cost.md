# 08 Models and cost: guide

## The model forgets everything between calls

A language model API is usually used statelessly: each call carries everything the model needs to know. When an agent reads a file, runs a test and then edits code, your program sends the instructions, tool descriptions and whole conversation again at every turn of that loop.

Text is billed in **tokens**, pieces of words. Input and output have separate prices, and output costs five times as much on the models in our example configuration.

So the tenth call pays for the first nine again. That is why cost grows faster than the number of steps.

## The arithmetic

Suppose the first prompt is 13,000 tokens and each call adds 1,500: a tool result plus the model's reply.

| Model calls | Last prompt | Total input sent | Cost, no caching | Cost, caching |
|---|---|---|---|---|
| 25 | 49,000 | 775,000 | $3.25 | $0.54 |
| 50 | 86,500 | 2,487,500 | $10.25 | $1.21 |
| 100 | 161,500 | 8,725,000 | $35.50 | $3.12 |

These are calculated with Claude Opus 5.6 prices on 2026-12-26 and 300 output tokens per call. Going from 25 to 100 calls is 4 times the work and 11 times the uncached cost.

The formula is `nP + g·n(n−1)/2`. The first part is the starting prompt *P*, sent *n* times. The second is the growth *g*, which piles up with roughly the square of *n*. Early on the first part dominates; in long runs the second does.

In this project a **step** is a model call or a tool call, so 25 model calls are about 50 steps.

## What caching does

Providers can keep the processed beginning of a prompt for a while. If the next request starts with exactly the same tokens, that part is billed at a much lower rate. This is **prompt caching**, and the matching beginning is the **prefix**.

Two details matter:

- **It matches from the start.** Change one word near the top and everything after it is new. A clock in the system prompt can disable caching completely.
- **It expires.** Claude's default lifetime is 5 minutes, refreshed by use. Current OpenAI models default to 30 minutes. Gemini's automatic cache makes no promise.

Writing to the cache can cost more than plain input: 1.25 times on Claude and on GPT-5.6 or later. So a broken cache is worse than none. In the 50-call example, rewriting the whole prompt every time costs about $12.74, against $10.25 without caching.

Caching flattens the curve but does not remove it. You still pay a small amount to reread everything.

## How one call works in our design

```mermaid
flowchart TD
  A[Build prompt: frozen prefix, then history, then new text] --> B{Over the working limit?}
  B -- yes --> C[Compact and start a new epoch]
  C --> A
  B -- no --> D[Estimate the worst-case cost]
  D --> E{Fits run, workspace and day limits?}
  E -- no --> F[Save and pause; ask the user]
  E -- yes --> G[Reserve the money]
  G --> H[Call the model for this role]
  H -- temporary error --> K[Settle or hold the reservation, wait]
  K --> D
  H -- done --> I[Record real usage, release the rest]
  I --> J{Tool calls?}
  J -- yes --> L[Policy check, run tools, append results]
  L --> A
  J -- no --> M[Finish the run]
```

**Why reserve first?** You only learn the exact cost after a call. If three workers each check "is there money left?" at once, all three can say yes and overspend together. A reservation sets the maximum aside before anyone calls.

**Why an epoch?** Memory, tools and instructions do change. If each change rewrote the top of the prompt, the cache would break. Some models also attach signed, hidden reasoning to earlier turns and can reject a conversation whose beginning changed. So the top stays frozen for a stretch, called an epoch, and updates go at the end. **Compaction**, replacing old history with a summary, starts the next epoch.

## What actually lowers the bill

In the 50-call example, starting from $1.21 with caching:

| Change | Result | Comment |
|---|---|---|
| Keep the prefix stable | $10.25 → $1.21 | By far the largest effect |
| Finish in 25 calls | $0.54 | Better tools and clearer instructions |
| Use a model at half the price | $0.61 | Only a saving if it still succeeds |
| Halve tool results to 600 tokens | $0.92 | Store the full output in a file |
| Compact once, halfway | $1.10 | Only 9% |

The last row surprises people. With cheap cache reads, compaction barely saves money. Its better purpose is keeping the prompt relevant and within the model's limits. Without caching, the same compaction saves about a third.

**The number to watch is cost per successful task.** A cheap model that fails twice and needs a retry may be the expensive choice.

## Do several agents cost more?

It depends on the total number of calls. Take a lead making 10 calls and two workers making 20 each, all on Opus: about $1.02. One agent making all 50 calls costs $1.21, because its single history grows longer. Put the workers on Sonnet and the team costs about $0.62.

That comparison is generous. Real workers often reread the same files and repeat searches. If that adds many calls, the saving disappears. Delegate when work is separable, not just to save money.

## If you choose X, you get Y

| If you choose | You get |
|---|---|
| Direct provider calls | Fewest parties see your data; full caching and reasoning features; one account per provider |
| A hosted gateway | One key for many models, plus another company in the path and a fee on credit |
| Your own proxy server | Central keys and logs, plus a sensitive service to patch and protect |
| A fixed model per role | Predictable cost and clean comparisons; some easy requests are overpaid |
| A router choosing per request | Possible savings; harder debugging and lost caches when it switches |
| Automatic fallback mid-run | Fewer interruptions; lost reasoning, a cache rewrite, and history sent to a second company |
| Pausing on failure | The user sometimes waits; behaviour stays explainable |
| Checking cost only afterwards | Simple code; one large call can pass the limit |
| Reserving before the call | Limits that hold with parallel workers; runs pause a little early |
| A local model | No token bill and private prompts; your hardware sets speed and quality |

## "Any provider" is a promise you must test

Most providers accept text and tools, and many copy OpenAI's request format. That makes switching look easier than it is. They differ in how they cache, return reasoning, run tools in parallel and report usage. Ollama's OpenAI-compatible chat endpoint, for example, documents no support for forcing a specific tool with `tool_choice`.

So the system declares what each model can do and then tests it with small real calls. Our code talks to one interface. Only the adapter behind it knows the provider.

A session moved to another model keeps its visible conversation but may lose hidden reasoning. That is why a switch happens between runs.

## Common failures and how to spot them

| Symptom | Likely cause | Check |
|---|---|---|
| Cache reads are zero from the second call | Something at the top changes, or the prompt is below the minimum length | Hash the prefix on every call and compare |
| Cost jumps after a coffee break or approval | The cache expired | Time between calls against the lifetime |
| "Bound to a different conversation" error | Old history, tools or instructions were edited | Compare the stored and sent messages |
| Price per token suddenly rises | The prompt passed a size threshold | Input size: 100K on Haiku 5.5, 272K on current OpenAI models |
| Bill exceeds your own total | Hidden retries, reasoning tokens or tool fees | Log every attempt; compare with the provider's bill |
| Answers stop mid-sentence | Output limit reached; reasoning counts too | Stop reason `length` |
| Local model forgets early instructions | Its context setting is too small | `num_ctx` in the Ollama Modelfile |
| Prompts go through an unexpected company | A plain model name used the SDK's default gateway | Assert the request host in a test |

## Try it with a fake model

Most of this needs no paid calls. A scripted `FakeModel` can return two tool calls, break a stream or report usage of your choice. Use it to prove three things: a run pauses at its limit, parallel workers cannot overspend, and the prefix stays identical for 25 calls.

## What to read next

- [Decision record for this chapter](../decisions/08-models-cost.md): prices, limits and interfaces
- Chapter 02 for pausing and resuming, 03 for memory, 04 for delegation, and 09 for measuring success
- [Anthropic on prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) and [OpenAI on prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- [Anthropic on append-only conversations](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/change-tools-or-instructions)
