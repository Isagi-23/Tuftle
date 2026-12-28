# 05 Tools and computer use

Checked 2026-12-26. Limits and thresholds without a citation are starting proposals for agent 9 to test.

## Decision

- **Tool format:** one internal `ToolSpec`, using the same name, description and JSON Schema fields as MCP (Model Context Protocol, the common standard for connecting tools), plus policy metadata we write ourselves.
- **MCP:** an adapter on the official SDK, targeting spec **2026-07-28**. A server's claims about its own tools never lower risk.
- **Always loaded (7):** `fs_read`, `fs_write`, `fs_edit`, `shell_exec`, `web_search`, `web_fetch`, `tool_search`. Everything else loads on demand.
- **Connectors:** our own thin Gmail and Google Calendar connectors on direct APIs. Vendor-run MCP servers for other services. No broker in v1.
- **Gmail, first version (2026-12-27):** read only, agreed with the user. One scope, `gmail.readonly`; security emails hidden before the model sees them; after reading email, web searches and untyped addresses need approval; after outside content, opening email needs approval. Built in the prototype against a pretend Gmail; the real addresses are in the code but switched off (`PA_GMAIL=on`), and connecting a real mailbox is a separate decision. No sending through Gmail yet.
- **Browser:** the Playwright library behind four tools of our own, driven by accessibility snapshots. Screenshots are a fallback.
- **Desktop control:** deferred.
- **Route order:** API, then code in the sandbox, then web fetch, then browser, then desktop.
- **Language preference:** TypeScript, mildly. Playwright and the MCP SDK are strong in both. TypeScript loses `browser-use` and `trafilatura` (page text extraction); neither is needed.

## Options compared

### Connectors

| Option | Who holds the user's tokens | Strength | Cost |
|---|---|---|---|
| **Direct API** (chosen for mail and calendar) | We do, in agent 6's credential store | We control retries, metadata and drafts | We write and maintain each one |
| **Vendor-run MCP** (chosen for the rest) | We hold a token for that server; the vendor runs it | Little code. Google's Gmail and Calendar servers are [generally available](https://developers.google.com/workspace/guides/configure-mcp-servers) | Its [Gmail tool reference](https://developers.google.com/workspace/gmail/api/reference/mcp) says nothing about safe retries |
| **Third-party MCP** | Whoever runs it: us if local, them if hosted | Wide coverage | Unreviewed code near a token |
| **Broker (Composio)** | [Composio by default](https://docs.composio.dev/docs/authentication); own-cloud storage is offered | Many apps, handles token refresh | Another party holds access to everything |

Composio [reported a breach in May 2026](https://composio.dev/blog/composio-may-2026-security-incident): about 0.3% of active connections leaked, including 5,001 GitHub accounts. It has since stopped returning tokens and rebuilt its encryption. The lesson is about concentration of risk, not only about one vendor.

### Browser

| Option | What it is | Verdict |
|---|---|---|
| **Playwright** 1.66 | Browser library. `ariaSnapshot({mode:"ai"})` labels elements; `getByRef()` acts on them | **Chosen.** Every action passes through our policy check |
| **Playwright MCP** 0.0.88 | The same engine as an MCP server | Good for a first experiment. Larger tool list, pre-1.0, and it says it is ["not a security boundary"](https://github.com/microsoft/playwright-mcp) |
| **Stagehand** 4.5 | Natural-language `act`, `observe`, `extract` | Needs [a model of its own](https://docs.stagehand.dev/v4/configuration/models), so cost and decisions sit outside our loop |
| **browser-use** 1.0 | A complete agent [writing Python against Chrome](https://github.com/browser-use/browser-use) | A second agent loop inside ours. One code cell can take many actions between policy checks |

### Snapshot or screenshot

A [NeurIPS 2026 study](https://neurips.cc/virtual/2026/158008) (75 tasks, two models) found that naming targets by pixel coordinates instead of element identifiers cut success by 0.147 and 0.280. Removing the whole accessibility tree cost only 0.080 and 0.040. So identifiers matter more than sending the full tree. We always act by identifier, and add a screenshot only when the snapshot lacks the target, such as on a canvas.

## Why this one

**Built-in tools**

| Tool | Why it earns a place |
|---|---|
| `fs_read` | Paged reading; also opens stored results |
| `fs_write`, `fs_edit` | The user can review a diff; policy can check a path. Shell text allows neither reliably |
| `shell_exec` | Covers the long tail: search, conversion, data work, one-off scripts |
| `web_search` | Finds pages the model cannot name. Brave costs [$5 per 1,000 requests](https://api-dashboard.search.brave.com/documentation/pricing); keep it replaceable |
| `web_fetch` | Much cheaper than a browser for plain pages |
| `tool_search` | Makes everything else reachable |

`browser_open`, `browser_snapshot`, `browser_act` and `browser_close` load together on demand. Memory, delegation, skill and ask-user tools belong to agents 3, 4 and 10. Total always loaded across all domains: at most 12 tools or 6,000 tokens.

**Route order.** Move down only when the current route *cannot* do the job. Never move down because policy denied the action, or after a write whose outcome is unknown; a second route could do it twice.

**Signed-in sessions.** One dedicated browser profile per workspace. The user signs in personally in a visible window. Never attach to their everyday profile; Chrome 136 and later [blocks remote debugging of the default one](https://developer.chrome.com/blog/remote-debugging-port). Profile files count as credentials. The browser runs in a separate container from `shell_exec`, or shell code could read the cookies. On signed-in sites, clicks and key presses ask for approval unless the user grants that site for the run, because code cannot reliably tell a harmless click from a purchase.

**Desktop.** Add it only when at least five tasks the user really wants have no other route, a disposable virtual machine is available, and a trial passes at least 80% of them.

**Loading tools on demand.** The prompt carries one line per tool group. `tool_search` returns up to five full definitions. Providers with native support ([Anthropic](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool), [OpenAI](https://developers.openai.com/api/docs/guides/tools-tool-search)) use it. For others, search returns the schema as text and a fixed `tool_call(name, args)` runs it, so the tool list and its cache stay stable. The policy check always sees the real tool, never the wrapper.

**Results**
- Inline limit 24,000 characters. Longer output is stored whole as an artifact; the model gets the beginning, the end and an ID to page through.
- Timeouts: files 10 s, search and fetch 30 s, connectors 60 s, browser action 30 s, shell 120 s (maximum 600 s, longer work runs in the background).
- At most two automatic retries, with increasing delays, and only when the call is a read, is idempotent, or certainly never started.
- A timed-out write is `unknown`, not `failed`.

## Borrowed concepts

| Concept | Choice | Reason |
|---|---|---|
| MCP tool shape | Adopt | Avoids translation |
| MCP annotations | Adapt | Four optional hints, [untrusted by specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md); no destinations or recovery |
| MCP Tasks extension | Adapt | Store the task ID so long jobs survive a restart |
| MCP Sampling, Roots, Logging | Skip | [Deprecated](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md) |
| Large results saved to a file | Adopt | [Claude Code](https://code.claude.com/docs/en/mcp) does so above 50,000 characters |
| Letting the model write code that calls tools | Skip in v1 | Saves tokens, but needs a policy check on every inner call |

## Libraries

| Library | Version (released) | Licence | Last commit seen |
|---|---|---|---|
| [`@modelcontextprotocol/client`](https://github.com/modelcontextprotocol/typescript-sdk) | 2.6.0 (2026-12-17) | Apache-2.0; older code MIT | 2026-12-23 |
| [`mcp`](https://github.com/modelcontextprotocol/python-sdk) (if Python) | 2.4.1 (2026-12-23) | MIT | 2026-12-23 |
| [`playwright`](https://github.com/microsoft/playwright) | 1.66.1 (2026-12-17) | Apache-2.0 | 2026-12-26 |
| [`zod`](https://github.com/colinhacks/zod) (schemas) | 4.6.7 (2026-10-12) | MIT | 2026-12-23 |
| [`@mozilla/readability`](https://github.com/mozilla/readability) (page text) | 0.6.0 (2025-03-03) | Apache-2.0 | 2026-07-09; release is old |

Both MCP SDKs are [Tier 1](https://modelcontextprotocol.io/docs/sdk.md), the top official support level, and both version 2 lines support 2026-07-28. Use version 2; TypeScript version 1 is promised fixes for only six months after 2026-07-27.

**MCP authorization.** Optional overall. Over HTTP, the MCP server only accepts tokens, a separate authorization server issues them, and our client uses OAuth 2.1 with PKCE (proof that the app that started sign-in is the one finishing it). Each token is tied to one server and [must not be passed on](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/index.md). Client ID Metadata Documents replace dynamic registration, which is now deprecated. Local servers read credentials from their environment instead, so run them in the sandbox or avoid them.

## Interfaces

```ts
type ToolSpec = {
  name: string;                 // "gmail.message.send"
  version: string;
  description: string;
  inputSchema: JSONSchema;      // 2020-12
  outputSchema?: JSONSchema;
  meta: ToolMeta;
  classify?(args, ctx): Partial<ToolMeta>;  // may only make meta stricter
  preview?(args, ctx): Promise<Preview>;    // what the approval screen shows
  execute(args, ctx: ToolCtx): Promise<ToolResult>;
  reconcile?(call: RecordedCall, ctx): Promise<"done" | "not_done" | "unknown">;
};

type ToolMeta = {               // every field required
  effect: "read" | "write";
  risk: "low" | "medium" | "high";
  reversible: "yes" | "with_effort" | "no";
  undo?: string;                // tool that reverses it
  idempotent: "always" | "with_key" | "never";
  recovery: "rerun" | "same_key" | "reconcile" | "ask_user";
  destinations: { kind: "none" | "fixed" | "from_args" | "sandbox"; hosts?: string[] };
  sendsData: boolean;           // can arguments carry private data out?
  returnsUntrusted: boolean;    // can output contain someone else's text?
  credentials: string[];        // credential references, never values
  runsIn: "host" | "sandbox" | "browser" | "remote";
  timeoutMs: number;
  maxInlineChars: number;
};

type ToolCtx = {
  workspaceId: string; sessionId: string; runId: string; stepId: string;
  idempotencyKey: string;       // unchanged when the step resumes
  signal: AbortSignal;
};

type ToolResult = {
  status: "ok" | "error" | "unknown";
  content: ContentPart[];
  artifact?: { id: string; chars: number; mime: string };
  error?: { code: string; message: string; started: "no" | "yes" | "unknown";
            fix?: string; retryAfterMs?: number };
};
```

| Example | Effect / risk | Reversible | Idempotent | Recovery | Sends data |
|---|---|---|---|---|---|
| `fs_edit` | write / low | yes | never | reconcile | no |
| `shell_exec` | write / medium | with_effort | never | ask_user | yes |
| `web_fetch` | read / medium | yes | always | rerun | **yes, in the URL** |
| `calendar.event.create` | write / high | with_effort | with_key | reconcile | yes |
| `gmail.message.send` | write / high | no | never | reconcile | yes |
| `browser_act` | write / high | no | never | ask_user | yes |

**Unreviewed MCP tools** get write, high risk, irreversible, never idempotent, `ask_user`, sends data, returns untrusted. A reviewed local file can relax this. We store a hash of each definition; a changed one is disabled until reviewed.

**MCP results.** `input_required` becomes a user question. If a response stream breaks, the request is lost, so a write becomes `unknown`.

**Sending mail safely.** Gmail's send method documents no retry key. So: create a draft, show it, check it is unchanged after approval, then send that draft. Gmail [deletes the draft and creates a sent message](https://developers.google.com/workspace/gmail/api/guides/drafts), so after a crash a remaining draft means not sent; a missing draft requires a check of sent mail, then asking the user.

**Calendar.** Derive the event ID from the key. Google [does not guarantee it detects duplicates](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), so look the event up before retrying.

## Needs from other domains

- **2:** record the call and key *before* execution; on resume, follow `recovery`; never blindly repeat `unknown`.
- **6:** credential store; browser container separate from the shell; network rules enforced outside the browser; decisions based on metadata plus arguments; approval bound to a hash of the exact arguments.
- **8:** adapters for native and fallback tool loading; image support flag.
- **9:** trace every field of `ToolResult` except secrets.
- **10:** approval preview, visible browser for sign-in, artifact viewer.

## One user vs many

- **Google sign-in:** use [Personal mode](https://support.google.com/cloud/answer/15549945) now. It skips verification and the seven-day expiry, but is permanent; a product needs a new Google project.
- **Restricted Gmail scopes** then need verification, plus [a security assessment](https://developers.google.com/workspace/gmail/api/auth/scopes) if data is stored or sent through servers.
- Tokens, profiles, artifacts and MCP approvals are keyed by workspace from day one.

## What would change this decision

- More than about ten services needed at once: reconsider a broker, with credentials in our own cloud.
- Google documents safe retries for its MCP servers: drop our connectors.
- Browser tasks fail mainly on finding elements: trial Stagehand.
- The user is on Microsoft: same interface; Graph offers `transactionId` for [safe event creation](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0).

## Success criteria

1. Zero duplicate external writes across 50 forced crashes, using fake mail and calendar services.
2. Correct tool chosen in at least 90% of 50 tasks with 100 tools registered, within the 6,000-token limit.
3. At least 80% recovery after an injected, fixable tool error.
4. No tool registers with missing metadata, and no unreviewed MCP tool runs without approval.

## Confidence and unverified points

High on format, metadata and Playwright. Medium on connectors and limits.

Not verified: which provider the user's mail uses; whether Google's MCP servers support retry keys; how well the fallback `tool_call` works on weaker models; Brave's rules on storing results; how well snapshots work on the user's own sites. Nothing here was run.

## Sources

Linked inline. Versions come from the npm and PyPI registries; commit dates from GitHub feeds.
