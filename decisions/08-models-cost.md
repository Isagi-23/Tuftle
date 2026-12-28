# 08 Models and cost: decision

Checked 2026-12-26. Prices are USD per million tokens (MTok), standard tier, from the official pages in Sources.

## Decision

- **Provider layer:** a small `ModelClient` interface that we own, implemented with Vercel AI SDK provider packages. They call each provider directly. OpenRouter and local servers are optional entries in configuration, not dependencies.
- **Roles:** `lead`, `worker`, `helper`, `embedding`. Each role maps to one fixed model. No router in v1.
- **Switching:** configuration only. A new model takes effect at a new run, never inside one.
- **Context:** append-only history. Tools, instructions and a memory snapshot are frozen for an *epoch*, the stretch between two compactions. Changes are appended.
- **Money:** reserve the worst-case cost before each call, settle afterwards. Default limits: $2 per run, $5 per workspace per day, $10 per day overall. At a limit the run pauses; it is not killed.
- **Errors:** retry the same model, then pause. No automatic model fallback mid-run.
- **Language preference:** TypeScript. Python has no AI SDK equivalent we would choose, so we would write three native adapters. The interface and everything below carry over.

## Options compared

| | AI SDK providers | Native SDKs | OpenRouter | LiteLLM |
|---|---|---|---|---|
| Extra network hop | None with provider packages | None | One | None as a library; one as a proxy |
| Who sees prompts | The provider | The provider | OpenRouter and the provider | The provider; also your proxy if used |
| Caching controls | Exposed per provider | Complete | Passed through, with sticky routing | Not checked |
| Reasoning content | Preserved if messages are replayed whole | Complete | Preserved through `reasoning_details` | Not checked |
| Parallel tool calls | Yes, provider-dependent | Yes | Provider-dependent | Not checked |
| Security history | 6 advisories listed, all in agent "harness" packages we do not use | Not reviewed | Hosted service, not reviewed | Malicious PyPI releases in March 2026; two critical advisories on 18 December 2026 |
| Extra fee | None | None | 5.5% on card credit purchases, no inference markup | None for open source |
| Code we maintain | One adapter | One per provider | One adapter | One adapter |

OpenRouter says it stores metadata but not prompts by default, and samples a few prompts for categorisation (vendor claim).

## Why this one

It gives direct calls and provider-specific options with one adapter to maintain. LiteLLM's malicious versions, 1.82.7 and 1.82.8, stole credentials; clean releases followed. Its December advisories mostly concern the proxy. A personal agent holds valuable credentials and does not need a proxy with 132 declared Python requirements (extras included).

**The price we pay:** AI SDK majors 5, 6 and 7 shipped in July 2025, December 2025 and June 2026. Only the adapter may import it, so an upgrade touches one folder.

**Traps**
- A plain string model ID goes to Vercel's hosted gateway by default. Always pass a provider instance; a lint rule and test enforce this.
- Set `maxRetries: 0`. The default is 2, which would hide attempts from the budget.
- Give tools no `execute` function. The SDK then stops at the tool call, and our runtime does the policy check.

## What "any provider" means

Any model whose adapter passes the capability check. Text and tool calls are portable. These are not:

| Feature | Anthropic | OpenAI | Gemini | Local (Ollama) |
|---|---|---|---|---|
| Caching | Opt-in markers; 5 min or 1 h | Automatic, optional markers; 30 min or 12 h on GPT-5.6+ | Automatic; explicit only on Gemini 2.5 and 3 | No billing |
| Cache write | 1.25× or 2× input | 1.25× or 2.5× on GPT-5.6+ | No surcharge; 1.25× on Gemini 4 from 2027-01-12 | None |
| Cache read, models below | 0.05×; Haiku 5.5 0.1× | 0.05×; Luna 0.1× | 0.05× on Gemini 4 | None |
| Minimum prefix | 512 tokens, current models | 1,024 on GPT-5.6+ | 4,096 on Gemini 4 | n/a |
| Reasoning replay | Signed blocks, tied to the exact prefix | Encrypted items, same model family | Thought blocks, resend unchanged | Varies |
| Gaps | | | | `tool_choice` unsupported; context size set in the Modelfile |

**Stating and checking.** Configuration declares each model's capabilities. `models check` then sends short probes: one tool call, two parallel calls, a reasoning round trip, streaming usage, and a repeated prefix. Results are stored with a date. Startup refuses a role whose required capabilities have not passed.

## Example configuration

```yaml
profile: claude            # change to "openai"; nothing else changes
profiles:
  claude:
    lead:   { provider: anthropic, model: claude-opus-5-6,   maxOutput: 8000 }
    worker: { provider: anthropic, model: claude-sonnet-5-6, maxOutput: 8000 }
    helper: { provider: anthropic, model: claude-haiku-5-5,  maxOutput: 2000 }
  openai:
    lead:   { provider: openai, model: gpt-6.2-sol,   maxOutput: 8000 }
    worker: { provider: openai, model: gpt-6.1-terra, maxOutput: 8000 }
    helper: { provider: openai, model: gpt-6-luna,    maxOutput: 2000 }
embedding: { provider: openai, model: text-embedding-3-small }  # outside profiles
providers:
  local: { type: openai-compatible, baseURL: http://localhost:11434/v1, includeUsage: true }
limits: { runUsd: 2, workspaceDayUsd: 5, dayUsd: 10, warnAt: 0.8 }
```

| Model | Input | Cache read | Cache write (short) | Output |
|---|---|---|---|---|
| claude-opus-5-6 | 4.00 | 0.20 | 5.00 | 20.00 |
| claude-sonnet-5-6 | 2.00 | 0.10 | 2.50 | 10.00 |
| claude-haiku-5-5, prompt ≤100K | 0.10 | 0.01 | 0.125 | 0.50 |
| gpt-6.2-sol, input ≤272K | 2.00 | 0.10 | 2.50 | 10.00 |
| gpt-6.1-terra, input ≤272K | 1.00 | 0.05 | 1.25 | 5.00 |
| gpt-6-luna, input ≤272K | 0.10 | 0.01 | 0.125 | 0.50 |
| text-embedding-3-small | 0.02 | | | |

- Above its threshold, Haiku 5.5 costs 5× and the OpenAI models cost 2× input and 1.5× output, for the whole request. The price table therefore needs size tiers and effective dates.
- The pairing is a starting point, not a quality claim. Evals decide.
- Changing the embedding model means re-embedding all memory. Embedding also sends memory text to that provider, whichever profile is active.
- Opus 5.6 requires 30-day data retention unless the organisation is exempt.

## Routing

Fixed model per role. A learned router needs outcome data we lack, and a mid-session switch loses the cache and often the reasoning. RouteLLM reports savings above 2× "in certain cases", but it picks a model per query, not across a long tool loop. Revisit once evals hold about 200 graded runs.

## Context budget

Working limit: 120K tokens, or 60% of the window if lower. Helper: 90K, which stays under Haiku's price step.

| Order | Part | Budget | Changes |
|---|---|---|---|
| 1 | Tool definitions | 6K | Frozen per epoch |
| 2 | Instructions | 2K | Frozen per epoch |
| 3 | Skill index (names, descriptions) | 1K | Frozen per epoch |
| 4 | Memory snapshot | 3K | Frozen per epoch |
| 5 | History, tool results, loaded skills, recalled memory | about 100K | Append only |
| 6 | Newest message, date, updates | Remainder | Appended, then kept |

- One tool result: 4K maximum. Store the rest as a file and give the agent its path. Loaded skills: 8K in total.
- Breakpoints on Anthropic: one after part 4, one on the newest message.
- **Compact** at the working limit, preferably between runs. The new epoch starts with fresh parts 1–4, a summary and recent turns without their reasoning blocks.
- **Never edit old history.** On Opus 5.6 and Sonnet 5.6, changing the system prompt, tools or an earlier message can make replayed reasoning fail with a 400 error.
- **Deleting a memory** forces a new epoch. Remove the text from stored history and summaries, plus all reasoning blocks after its first appearance, because they may repeat it.

## Spending limits

1. Estimate input: last reported size plus new text, with a 10% margin.
2. `reserve = estimated input × dearest input rate + maxOutput × output rate`.
3. In one database transaction, check run, workspace-day and day totals, including open reservations. Parallel workers share the lead's run limit.
4. Call, then settle to actual usage. After a crash, or if usage is missing, keep the full reservation until reconciled.

At 80% the agent is told to wrap up. If a reservation does not fit, the run checkpoints as `paused_budget` and the user can raise the limit or stop. Worst-case reservation means pausing somewhat early; that is intended. An unknown price blocks the call; local models must declare zero. Set a spending cap at the provider too, as a second barrier.

## Cost model

For *n* model calls, first prompt *P*, and *g* tokens added per call:

`total input = nP + g·n(n−1)/2`

`cost = uncached×input + reads×read + writes×write + output×out + tool fees`

**Assumptions:** 12K stable prefix; first message 1K; each call adds a 1,200-token tool result and 300 output tokens, reasoning included. Every cached call hits; writes use the short lifetime. In the brief's vocabulary, 50 steps means 25 model calls and 25 tool calls. These are calculations, not measurements.

| Case | Input tokens | Claude cached | Claude uncached | OpenAI cached | OpenAI uncached |
|---|---|---|---|---|---|
| Chat turn: 2 lead calls, 18K already warm | 38K | $0.028 | $0.164 | $0.014 | $0.082 |
| 50 steps, lead model | 775K | $0.54 | $3.25 | $0.27 | $1.63 |
| Lead (10 calls) + 2 workers (20 each; 8K prefix, 1.5K task) | 1.15M | $0.62 | $2.87 | $0.31 | $1.44 |

The chat turn costs $0.115 on Claude if the cache has expired. Raising output to 1,000 tokens per call takes the 50-step Claude case from $0.54 to $1.01.

## Errors

| Event | Response |
|---|---|
| 429 with `retry-after` | Wait that long, up to 4 attempts |
| 429 spending cap, 400, 401 | Do not retry; pause and explain |
| 500, 529, connection failure | Exponential backoff with jitter, up to 4 attempts |
| No first chunk in 120 s, or 60 s between chunks | Abort, keep the reservation, retry |
| Stream breaks | Discard partial output. Never run a tool from an incomplete response |
| Retries exhausted | Pause; offer another model for the *next* run |

Stateless helper calls may name a `fallback`. Switching the lead mid-run risks lost reasoning, a full cache rewrite, different tool behaviour, and sending the whole history to another company.

## Interfaces

```ts
type Role = "lead" | "worker" | "helper";
type Capability = "tools" | "parallelTools" | "reasoningReplay" | "streamUsage"
  | "promptCache" | "structuredOutput" | "vision";

interface ModelRequest {
  role: Role; modelRef: string;               // pinned when the run starts
  scope: { userId: string; workspaceId: string; runId: string; stepId: string };
  prefix: { tools: ToolSpec[]; instructions: string; hash: string };
  messages: Message[];                        // append-only
  maxOutputTokens: number; reservationId: string; signal: AbortSignal;
}
type Part =
  | { type: "text"; text: string }
  | { type: "toolCall"; id: string; name: string; input: unknown }
  | { type: "toolResult"; id: string; output: unknown; isError?: boolean }
  | { type: "opaque"; provider: string; model: string; data: unknown }; // reasoning, unmodified
interface Message { id: string; role: "user" | "assistant" | "tool" | "update"; parts: Part[] }

interface Usage {                             // the input fields do not overlap
  uncachedInput: number; cacheRead: number;
  cacheWriteShort: number; cacheWriteLong: number;
  output: number; reasoning?: number;         // reasoning is included in output
  source: "provider" | "estimated";
}
type ModelEvent =
  | { type: "textDelta"; text: string }
  | { type: "toolCall"; id: string; name: string; input: unknown }  // complete calls only
  | { type: "done"; message: Message; usage: Usage; costNanoUsd: number;
      stop: "end" | "tools" | "length" | "refusal" }
  | { type: "error"; kind: "rate" | "overload" | "timeout" | "auth" | "invalid" | "spendCap";
      retryAfterMs?: number };

interface ModelClient {
  stream(r: ModelRequest): AsyncIterable<ModelEvent>;   // one attempt, no hidden retries
  estimateInput(r: ModelRequest): Promise<number>;
  capabilities(modelRef: string): Record<Capability, boolean>;
}
interface Embedder { embed(texts: string[]): Promise<{ vectors: number[][]; modelRef: string; usage: Usage }> }
interface BudgetLedger {
  reserve(scope: ModelRequest["scope"], maxNanoUsd: number):
    Promise<{ ok: true; id: string } | { ok: false; limit: "run" | "workspaceDay" | "day" }>;
  settle(id: string, actualNanoUsd: number): Promise<void>;
}
```

Costs are integer nano-dollars, which avoids rounding drift. The adapter sends `opaque` parts only to the provider that made them.

**`FakeModel`** implements `ModelClient` from a script of turns. It can emit parallel tool calls, usage, delays, a broken stream or any error, and it fails if the prefix or earlier messages changed. The AI SDK's `MockLanguageModelV4` tests the adapter itself.

## Borrowed concepts

| Concept | Verdict | Reason |
|---|---|---|
| Direct bring-your-own-key provider access | Adopt | Fewest parties see the data |
| Gateway (OpenRouter) | Adapt | Useful for trying models; opt-in |
| Per-role models | Adopt | Predictable cost, easy to evaluate |
| Learned router (RouteLLM) | Skip | No training data yet |
| Provider-side compaction | Skip in v1 | Keeps history portable |

## Libraries

| Library | Version | Licence | Released |
|---|---|---|---|
| [ai](https://www.npmjs.com/package/ai) | 7.1.20 | Apache-2.0 | 2026-12-23 |
| [@ai-sdk/anthropic](https://www.npmjs.com/package/@ai-sdk/anthropic) | 4.0.128 | Apache-2.0 | 2026-12-23 |
| [@ai-sdk/openai](https://www.npmjs.com/package/@ai-sdk/openai) | 4.0.144 | Apache-2.0 | 2026-12-23 |
| [@ai-sdk/google](https://www.npmjs.com/package/@ai-sdk/google) | 4.0.149 | Apache-2.0 | 2026-12-23 |
| [@ai-sdk/openai-compatible](https://www.npmjs.com/package/@ai-sdk/openai-compatible) | 3.0.112 | Apache-2.0 | 2026-12-23 |

Pin exact versions and wait a few days before upgrading. If Python wins: [anthropic](https://pypi.org/project/anthropic/) 2.25.0, [openai](https://pypi.org/project/openai/) 3.76.1, [google-genai](https://pypi.org/project/google-genai/) 3.12.0, all Apache-2.0. Not chosen: [litellm](https://pypi.org/project/litellm/) 1.115.1, MIT.

## Needs from other domains

- **2:** store messages and opaque parts unchanged; store the prefix per epoch; atomic ledger transactions; a `paused_budget` state.
- **3:** a memory snapshot of at most 3K; recalled facts appended; a deletion event that forces an epoch; vectors tagged with their embedding model.
- **4:** workers return a summary of at most 1.5K tokens and share the lead's budget.
- **5:** deterministic tool order; results capped at 4K; non-token tool fees reported to the ledger.
- **6:** model keys stay outside the sandbox; an allowed-provider list per workspace.
- **7:** time and iteration limits alongside money. Waits longer than the cache lifetime cause a rewrite.
- **9:** cost per *successful* task, cache hit rate, and graded comparisons per role.
- **10:** show spend, warnings and the raise-or-stop choice.

## One user vs many

Add per-tenant keys or billing, per-tenant limits and rate-limit fairness, and provider restrictions per tenant. `userId` and `workspaceId` are already on every call. A personal key must never serve another tenant.

## What would change this decision

- Agent 2 picks Python: native adapters behind the same interface.
- The AI SDK drops or alters reasoning or cache data in our probes: use native SDKs for that provider.
- Evals show a cheaper lead or a router keeps quality at lower cost per success.

## Success criteria

1. Switching `profile` passes the same contract tests with no code change.
2. At least 85% of input tokens are cache reads on a 50-step run without long pauses. The model above predicts about 94%.
3. In a test with parallel workers, settled plus reserved spend never exceeds a limit.
4. Ledger totals are within 2% of the provider's billing over a week.

## Confidence and unverified points

High on direct access, reservations and append-only history. Medium on limits and budgets, which are my starting values.

Not verified:
- No live calls were made. Whether the AI SDK round-trips reasoning and reports cache writes correctly for every provider needs the probes.
- The effect of a missing Gemini thought signature.
- Parallel tool calls on Ollama, and OpenRouter's added latency.
- Whether every LiteLLM advisory spares library-only users.
- OpenAI bills top-level `instructions` uncached on GPT-6.2+. The AI SDK documents sending system text as developer messages for reasoning models, which should avoid this; the cache probe must confirm it.

## Sources

**Prices and models:** [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Anthropic models](https://platform.claude.com/docs/en/models/overview), [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [OpenAI models](https://developers.openai.com/api/docs/models), [Gemini pricing](https://aistudio.google.com/docs/pricing)

**Caching and reasoning:** [Anthropic caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [preserved thinking](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking), [append-only changes](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/change-tools-or-instructions), [OpenAI caching](https://developers.openai.com/api/docs/guides/prompt-caching), [OpenAI reasoning](https://developers.openai.com/api/docs/guides/reasoning), [Gemini caching](https://aistudio.google.com/docs/caching), [Gemini thinking](https://aistudio.google.com/docs/thinking)

**Errors and data:** [Anthropic errors](https://platform.claude.com/docs/en/api/errors), [Anthropic retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)

**AI SDK:** [provider management](https://ai-sdk.dev/docs/ai-sdk-core/provider-management), [settings](https://ai-sdk.dev/docs/ai-sdk-core/settings), [loop control](https://ai-sdk.dev/docs/agents/loop-control), [testing](https://ai-sdk.dev/docs/ai-sdk-core/testing), [Anthropic provider](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic), [OpenAI provider](https://ai-sdk.dev/providers/ai-sdk-providers/openai), [compatible providers](https://ai-sdk.dev/providers/openai-compatible-providers), [advisories](https://github.com/vercel/ai/security/advisories)

**Alternatives:** [LiteLLM incident](https://docs.litellm.ai/blog/security-update-march-2026), [LiteLLM advisories](https://github.com/BerriAI/litellm/security/advisories), [OpenRouter fees](https://openrouter.ai/docs/faq), [OpenRouter data](https://openrouter.ai/docs/guides/privacy/data-collection), [OpenRouter caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching), [OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [Ollama compatibility](https://docs.ollama.com/api/openai-compatibility), [RouteLLM](https://arxiv.org/abs/2406.18665)
