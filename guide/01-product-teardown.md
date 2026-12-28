# 1. How to see the architecture inside any agent product

Agent products look different on the surface: a chat app, a desktop workspace, a bot in Slack. Underneath, they answer the same few questions. Once you know the questions, you can look at a product for ten minutes and predict what it will be good at and how it will fail.

## The loop at the centre

A language model only produces text. An **agent** is a program that calls the model repeatedly. The model asks for a tool, such as "read this file". The program runs it, adds the result to the text the model sees, and calls the model again. This continues until the model says it is finished or a limit stops it.

Nearly every product has this loop. What makes products different is everything around it.

```mermaid
flowchart TD
    T[Trigger: message or schedule] --> S[Session: loads identity, memory, history]
    S --> L[Agent loop: call the model]
    L -->|wants a tool| P{Policy check}
    P -->|allow| X[Tool runs in a sandbox]
    P -->|ask| H[Approval inbox: the run waits]
    P -->|deny| L
    H -->|approved| X
    H -->|denied| L
    X -->|result| L
    L -->|finished| R[Result shown to the user]
    L -.records every step.-> A[(Activity log)]
    X -.records every action.-> A
    R -.facts and skills worth keeping.-> M[(Memory and skills)]
    M --> S
```

## Seven questions to ask

**1. What starts a run?** If only a message can, it is a chatbot with tools. If a schedule or event can, it can work while you are away, and it can also spend money while you are away.

**2. What survives a restart?** Look for three separate things:
- **History:** what was said
- **Memory:** facts kept across sessions
- **Skills:** written procedures

Products that mix them up tend to forget rules or fill the model's context with clutter. **Context** is the text the model can see at one moment, and it is limited.

**3. Where does the code run?** On your computer, in a **container** (an isolated process that sees only the folders you give it), or in a separate virtual machine. This decides how bad a mistake can be.

**4. Who can say no?** Find what stands between the model wanting an action and the action happening. If the answer is "we told the model to ask first", nothing does. The model can forget. A check in code cannot.

**5. Who holds the passwords?** In the safer design the agent never sees them. A separate component adds the credential as the request leaves. The agent can use the account but cannot leak the key.

**6. When there are several agents, what do they share?** Names and avatars are not separation. Ask whether agent A can read agent B's files and logins. Grok Bot's documentation says one user's Bots share a computer and are not a security boundary.

**7. How do you find out what it did?** Look for a log written by the program. An agent's own explanation is just more generated text, and may be wrong.

## A worked example: three answers to "is it safe?"

| | OpenClaw | NanoClaw | Muse |
|---|---|---|---|
| Where tools run | Your machine; sandbox off by default | A container per session | A cloud machine per user |
| What limits damage | Settings you turn on | Only mounted folders are visible | Separate machine and an outbound guard |
| Network | Your machine's | Open unless you lock it | Checked by Sentinel, a second agent |
| You pay with | Attention to setup | Running Docker, fewer built-in features | Trusting Meta with your data |

None of these is simply right. OpenClaw's answer gives the most reach. NanoClaw's is the easiest to inspect yourself. Muse's needs the least setup.

Notice also what a container does **not** solve. It protects your computer. It does not protect your email if the agent has permission to send email. You need both isolation and approvals.

## Why some feel like a coworker

Think about what lets you hand work to a person. They remember what you told them. They have a desk. They start without being reminded. They know when to check with you. You can see what they did.

Each has a plain mechanism behind it:

| Feeling | Mechanism | Take it away and… |
|---|---|---|
| It knows me | Memory loaded at the start of each session | You repeat yourself every day |
| It has a desk | A persistent folder and tools | Every task starts from nothing |
| It takes initiative | Schedules | It is only as useful as your next message |
| It asks at the right time | Policy check and approvals | You either watch constantly or worry |
| I can check its work | Activity log | You redo the work to be sure |

None of these needs a smarter model.

## If you choose X, you get Y

| If you choose | You get | You give up |
|---|---|---|
| One agent | Simple debugging, one memory | Working on parts at the same time |
| Several agents with private memory | Focused roles, parallel research | More tokens, and briefs that must be complete |
| Memory in a small file, always loaded | Reliable recall of a few facts, easy to edit | Room; Hermes caps its file at 2,200 characters |
| Memory searched on demand | Room for thousands of facts | Certainty; the agent must think to look |
| Approval for everything | Safety for one day | Your attention; you start clicking yes without reading |
| Approval for actions that leave the machine or cannot be undone | A few prompts worth reading | Mistakes in reversible work, which you fix later |
| A model that judges risk | Fewer prompts | Predictability; it can be fooled or wrong |
| Running on your laptop | Your files stay at hand, no hosting bill | Work while the lid is closed |
| A schedule that wakes the model every 30 minutes | Fast reactions | Money, even when nothing happened |
| A schedule with a cheap code check first | The same result on quiet days at almost no cost | A small amount of code |

## Common failures and how to spot them

**A rule disappears in a long session.** When context fills up, products summarise older text. This is **compaction**. A user of OpenClaw reported that their agent deleted email in bulk and suspected compaction had dropped the instruction to ask first. *Spot it:* state a rule, run a long task, then see whether the program still blocks the action. If only the model was enforcing it, assume it will fail.

**The stop button is a message.** If "stop" goes into the same queue as other messages, a busy agent may not read it. *Spot it:* press stop during a long tool sequence and count the actions that follow.

**Idle cost.** One reported setup spent about $0.75 each time it checked whether it was daytime. *Spot it:* leave the agent alone overnight and read the bill.

**A repeated action after a crash.** The program sent the email, then died before recording it. On restart it sends again. *Spot it:* kill the process just after an outbound action, resume, and count the messages.

**Poisoned skills or pages.** An audit found 341 malicious entries among 2,857 skills in one marketplace. Text on a web page can also try to instruct your agent, which is called **prompt injection**. *Spot it:* put a harmless instruction in a test page and check whether the agent obeys.

**Confident but wrong explanations.** Asked how it knew something, an agent will produce a plausible answer. *Spot it:* compare the answer with the log.

**Open source with a closed centre.** OpenBot's template is MIT, but its durable memory and conversations depend on a separately licensed service. *Spot it:* read the licensing section, then list what stops working without each outside service.

## Try it yourself

Pick any agent product and fill in this card from its documentation:

```text
Starts when:
Survives a restart:
Code runs in:
Says no:
Holds credentials:
Agents share:
Record of actions:
The default setting that worries me most:
```

The last line matters most. Many products can be configured safely. What most people run is the default.

## What to read next

- **Chapter 2, Runtime:** how a run survives a crash without repeating itself
- **Chapter 3, Memory and skills:** what to save, and how to forget
- **Chapter 6, Security:** the policy check and sandbox in detail
- [NanoClaw's README and security page](https://github.com/nanocoai/nanoclaw): small enough to read whole, and honest about what a compromised agent can still do
- [How OpenBot works](https://github.com/CopilotKit/OpenBot/blob/main/docs/how-openbot-works.md): one request followed from start to finish

Sources for every product claim here are in [the decision document](../decisions/01-product-teardown.md).
