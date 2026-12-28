# When one agent becomes several

## The short version

Adding an agent buys a second context window. It costs tokens, and it creates a gap where information gets lost. It pays off when parts of a job can be done without knowing about each other. It backfires when each step depends on the last.

Start with one agent. Add another for a reason you can name.

## What actually happens when an agent delegates

A model sees only its **context window**: the instructions, messages and tool results sent with each call. As a job grows, that window fills with old search results and dead ends, and quality can drop.

Delegating starts a second agent loop with an empty window. The first agent, the **lead**, writes a brief. The second, the **specialist**, works from that brief and returns a short result. The lead never sees the specialist's 40 page reads, only the conclusion.

That is the benefit and the danger. The specialist knows *only* what the brief says. If the user said "nothing before March" ten messages ago and the lead forgot to pass it on, the specialist will confidently return February.

```mermaid
sequenceDiagram
    actor U as User
    participant L as Lead
    participant H as Harness (our code)
    participant A as Specialist A
    participant B as Specialist B
    U->>L: Compare two suppliers
    L->>H: delegate(contract A, contract B)
    H->>H: Check limits, budget and permissions; save tasks
    par Independent work
        H->>A: Contract A only
        A-->>H: Result, evidence, open questions
    and
        H->>B: Contract B only
        B-->>H: Result, evidence, open questions
    end
    H-->>L: Both results, validated
    L->>L: Check evidence, resolve conflicts, combine
    L-->>U: One answer
```

The **harness** is ordinary code around the model. It enforces the limits, because a model can be talked out of a rule and code cannot.

## Four ways to connect agents

- **Supervisor:** the lead calls specialists like tools and keeps control. Like a manager who asks for a report and writes the final document.
- **Handoff:** control moves to another agent, which now talks to the user. Like being transferred on a support call.
- **Task board:** agents pick up cards from a shared list. Like a team's ticket queue.
- **Peer messaging:** agents write to each other freely. Like a group chat, with a group chat's problems.

We use the supervisor. One agent is always responsible for the answer, and there is one place to look when it goes wrong.

## What the numbers say

**When it helped**

- Anthropic's lead with parallel subagents scored 90.2% higher than a single agent on its internal research eval [1]. This is a vendor's own test.
- A study of 260 configurations found a supervised team did 80.8% better on a finance task that splits cleanly [2].

**When it hurt**

- In the same study, every team design did worse on a step-by-step planning task, by 39% to 70% [2].
- Averaged over all six benchmarks, teams gained almost nothing. The type of task mattered more than the number of agents [2].
- Once a single agent already succeeded about 45% of the time, adding agents tended to lower the score [2].

**What it cost**

- Anthropic puts multi-agent systems at 3–10× the tokens of one agent on equivalent work [3].
- The study measured supervised teams at 285% extra tokens, or about 3.9× in total [2]. A job that uses 100,000 tokens alone would use roughly 385,000.

**A caution about the wins.** A team usually spends more tokens, and more tokens alone improve results. Anthropic found token use explained 80% of the variation on one browsing benchmark [1]. A Stanford paper found that with equal reasoning tokens, a single agent matched or beat teams on multi-hop questions [4]. So always compare a team against one agent *given the same budget*. Otherwise you may be crediting the org chart for money you spent.

## Predict it before you build it

Ask these in order. Stop at the first match.

1. **Would one agent finish in about 10 tool calls?** Use one agent.
2. **Does part B need the result of part A?** Use one agent, in order.
3. **Would two agents change the same thing?** Let one write. Others may research or review.
4. **Can you write each part's brief, and how you would check it, right now?** If not, the job is not ready to split.
5. **Otherwise,** delegate, and measure whether it helped.

| Request | Prediction | Why |
|---|---|---|
| "What time is my flight?" | One agent | One or two calls |
| "Compare these four laptops" | Several | Four independent lookups, one merge |
| "Plan a trip, then book within what is left of the budget" | One agent | Each choice limits the next |
| "Build this feature" | One writer | Hidden decisions must match |
| "Check this report before I send it" | Add a reviewer | Fresh eyes, no writes |
| "Find the one email about the refund" | One worker | Heavy reading, tiny answer |

The reviewer case surprises people. Cognition, which had argued against multi-agents, reports that its review agent finds about two bugs per change written by its coding agent, and works best when it shares *no* context with the author [5]. A reader who has not seen the reasoning is not persuaded by it.

## Coworkers and temps

A **persistent specialist** has a name, a role and its own memory. Your finance agent remembers how you categorise expenses. Create one when a role recurs and benefits from remembering.

A **worker** exists for one task and then disappears. Use workers for parallel lookups.

If you are unsure, use a worker. Each persistent agent is something you must maintain, and its memory can go stale.

## If you choose X, you get Y

| If you choose | You get |
|---|---|
| One agent for everything | The cheapest and easiest system to debug; quality drops on long, reading-heavy jobs |
| Supervisor | One accountable answer; quality depends on how well the lead writes briefs |
| Handoffs | A natural conversation with an expert; no parallel work, and users can get stuck with the wrong one |
| Task board | Work that survives for days and can include people; you must build claiming, retries and cleanup |
| Free messaging | Flexible demos; loops and cost that is hard to predict |
| Sending the full transcript to specialists | Fewer missed details; much higher cost, and the specialist inherits the clutter |
| Sending only a brief | Low cost and focus; anything left out is lost |
| One shared memory | Everyone knows everything; one bad write misleads every agent |
| Private memory plus a shared profile | Clean roles; useful facts must be deliberately promoted |
| Two agents editing one file | Lost edits, or work that conflicts without an error |
| Specialists with more access than the user granted the lead | A back door: anyone who can influence the lead can borrow the specialist's access |

## Common failures and how to spot them

An analysis of more than 1,600 multi-agent traces grouped failures into system design (about 44%), misalignment between agents (about 32%) and weak verification (about 24%) [6]. Many are not model weakness. They come from briefs, stopping rules and checks, which you control.

| You see in the trace | Likely cause | Fix |
|---|---|---|
| Two specialists ran nearly the same searches | Overlapping briefs | Give each a boundary, including what *not* to cover |
| A good result that answers the wrong question | Missing context | Pass the user's constraints and earlier decisions |
| Many tasks for a simple question | No restraint rule | Enforce limits in code; add easy tasks to the evals |
| The same call repeated with the same arguments | No stop condition | Detect repeats; cancel and return partial work |
| "Done", but nothing was checked | Status accepted on trust | Require evidence and test it against the acceptance checks |
| Specialists disagree and the lead picks one silently | No conflict rule | Compare evidence, check once, then show the user both |
| The task ran twice after a restart | Delegation was not saved | Save the task before starting it, under a unique key |
| Cost jumps with no quality change | Splitting that does not help | Compare with one agent at the same budget |

One repair deserves emphasis: **do not retry with the same brief.** If a specialist failed because of a vague instruction, a second attempt reproduces the failure and doubles the cost. Change the brief, retry once, then have the lead take over or say what is missing.

## A good brief

**Weak:** "Research supplier A."

**Better:** "Find supplier A's current price, minimum order and delivery time to Leeds. Use its own site first. Another specialist covers supplier B. The user has ruled out orders over 500 units. Return three values, each with a link and date. If a value is not public, say so instead of estimating. Stop after 15 steps."

The second states the goal, boundary, known decisions, output, check and stopping point. Those are the fields in our delegation contract.

## What to read next

- `decisions/04-multi-agent.md`: the schema, limits and permission rule
- `03-memory-skills`: how private and shared memory are stored
- `06-security-governance`: why permissions can only shrink
- `09-evals-observability`: how to run the equal-budget comparison
- Cognition's [2025](https://cognition.com/blog/dont-build-multi-agents) and [2026](https://cognition.com/blog/multi-agents-working) posts, in that order, to see how one team's view changed

## Sources

Figures from [1], [3] and [5] are vendor claims. For [4], only the abstract was read.

1. [Anthropic: multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
2. [Towards a Science of Scaling Agent Systems](https://arxiv.org/html/2512.08296)
3. [Anthropic: when and how to use multi-agent systems](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them)
4. [Single-Agent LLMs Outperform Multi-Agent Systems Under Equal Thinking Token Budgets](https://arxiv.org/abs/2604.02460)
5. [Cognition: Multi-Agents, What's Actually Working](https://cognition.com/blog/multi-agents-working)
6. [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/html/2503.13657v3)
