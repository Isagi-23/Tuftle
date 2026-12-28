# 06. Security, isolation and governance

## 1. Decision

Assume the model will sometimes be tricked. Limit what a tricked model can do.

- **Sandbox:** plain Docker container per session, hardened, behind a `Sandbox` interface. Next adapter: Docker Sandboxes (micro-VM)
- **Placement:** agent loop, policy, credentials and connectors run on the host. Shell, generated code, browser, document parsers and skill scripts run in a sandbox
- **Network:** none by default. If enabled, one proxy with a domain allowlist is the only route out
- **Credentials:** a host-side broker makes authenticated calls. The model and sandbox never receive a secret
- **Policy:** typed rules in plain code returning `allow`, `ask` or `deny`. Unknown tools are denied; the strictest answer wins
- **Approvals:** single-use, expiring, bound by hash to one exact action
- **Data flow:** two sticky session labels, `private` and `untrusted`. When both are set, anything leaving the system needs approval
- **Host desktop control is denied in v1.** An agent that can click the user's screen can click Approve

### Threat model

| Threat | Main control | What remains |
|---|---|---|
| Prompt injection from web, email, tool results | Labels, approvals, no silent sends | Wrong answers; a user approving a bad action |
| Data theft | No default network, broker, URL rule | Slow leaks through allowed destinations |
| Harmful mistakes | `ask` on external writes and deletes; narrow mounts | Damage to workspace files; keep backups |
| Malicious skill or MCP server | Sandbox, no inherited rights, version pinning | It can misuse whatever it was granted |
| One workspace reading another | Separate mounts, networks and connections; `workspace_id` on every query | Kernel escape; host bug |

Out of scope for v1: a compromised Mac, a malicious model provider, and denial of service.

## 2. Options compared

### Sandbox

| | Boundary | Mac support | Outbound control | Cost and catch |
|---|---|---|---|---|
| **Docker container (locked)** | Linux namespaces; shared kernel | Yes, inside Docker Desktop's VM | We build it: internal network plus proxy | Free for personal use and firms under 250 staff and $10M revenue [1]. Weakest boundary here |
| Docker Sandboxes (`sbx`) | Micro-VM with its own kernel | macOS 14+, Apple silicon; no Docker Desktop needed [2] | Deny by default, built in [3] | Free locally, but needs Docker sign-in [4]. Proprietary |
| Apple Container | One light VM per container | macOS 26+, Apple silicon | No domain filter found; `--internal` seen only in secondary sources | Apache-2.0. Mac only, so a server needs another adapter |
| E2B | Firecracker micro-VM | Any (cloud) | Domain rules on ports 80 and 443 only [5] | Paid cloud; self-host option exists. Files leave the Mac |
| Daytona | Container or VM, by type [6] | Any (cloud) | Domain list, but per-sandbox control needs tier 3+ [7] | Paid cloud. Open-source repository abandoned June 2026 [8] |
| Modal | gVisor (user-space kernel) [9] | Any (cloud) | Outbound policies; API being migrated [10] | Paid cloud. No self-host option found |

### Policy

| | Plain code (locked) | Cedar | OPA |
|---|---|---|---|
| Answers | Allow, ask, deny | Allow or deny only [11]; `ask` needs a second query | Any JSON |
| Extra parts | None | Library and schema | Rego language, usually a service |
| Best when | Developer writes the rules | Admins write and validate rules | An organisation already uses it |

A trap with Cedar: a policy that errors is skipped [11]. A broken `forbid` therefore stops forbidding unless our code treats every evaluation error as a denial.

### Injection defences

| | Idea | v1 |
|---|---|---|
| Lethal trifecta [12] | Private data + untrusted content + external communication = theft risk | Use as the test |
| Rule of Two [13] | At most two of: untrusted input, sensitive access, state change or external communication. All three need supervision | **Enforce, with labels** |
| CaMeL [14] | A trusted plan is fixed first; untrusted data carries capabilities that limit where it flows | Skip; borrow provenance. 77% of AgentDojo tasks solved with provable security, against 84% undefended |
| Injection detectors | Classify suspicious text | Not a boundary. Adaptive attacks beat most of 12 tested defences at over 90% [15] |

## 3. Why this one

Docker is already installed here, works the same on a Linux server, and is what the prototype behaviour asks for. `sbx` is the stronger boundary, but sign-in and a closed-source daemon are poor foundations for the first version. The interface makes the change small.

**A plain container does not protect against:**
- Kernel or runtime escapes. On a Mac an escape lands in Docker's VM, but Docker Desktop shares `/Users`, `/Volumes`, `/private`, `/tmp` and `/var/folders` with that VM by default [16]. **Narrow file sharing to the workspaces folder**
- Docker Desktop flaws. CVE-2025-9074 let a container reach the Docker Engine without a mounted socket. Fixes for other issues shipped through 4.97.0 [17]. Require that version or later (4.103.0 is installed here)
- Anything already granted: mounted files, allowed sites, approved actions

**Hard rule:** no third-party skill scripts, and no second user, on plain Docker. Both require a micro-VM.

### Container settings

Non-root user; `--cap-drop ALL`; `no-new-privileges`; default seccomp profile; read-only root filesystem; temporary `/tmp`; 2 CPUs, 2 GB memory, 256 processes. Images are pinned by digest. The host controls it with `docker exec`, so no port is open.

### Mounts

| Path | Mode |
|---|---|
| `/workspace` | Read-write; this session's task folder |
| `/inputs` | Read-only; files chosen for the task |
| `/skills` | Read-only; approved skills only |

- Never mounted: home, project source, database, memory store, audit log, policy, Docker socket, Keychain, SSH agent
- Resolve symlinks before mounting and reject paths outside the workspace root. The mount configuration is not agent-writable
- The host opens sandbox output without following symlinks, and never executes it

### Network enforcement

1. Each sandbox joins its own Docker network created with `--internal` and gateway mode `isolated`. Plain `--internal` is not enough: it still leaves host services reachable on the bridge address [18]
2. A Smokescreen proxy container joins that network and a normal one. It is the only route out. `HTTP_PROXY` is a convenience, not the control
3. **DNS:** the proxy resolves names and blocks private addresses. The sandbox needs no external DNS; tests must prove lookups fail
4. **Redirects:** each hop is a new request, checked again. Host-side fetches disable automatic redirects and check every hop, including the resolved IP
5. Ports 80 and 443 only. No UDP and no raw IP addresses. If the proxy fails, traffic stops

**Limits of domain filtering:** HTTPS content is hidden, so the proxy cannot tell a download from an upload. An allowed host can carry stolen data: a package registry accepts uploads with an attacker's own token. Shared hosting and fronting can hide the real destination. So the default list is empty, and wildcards need user approval.

### Credentials

Connector tools call `broker.request(connection_id, request)`. The broker checks the workspace, host, method and scope, adds the secret, refuses cross-host redirects, and strips credentials from the response. Model provider keys use the same store.

- **Mac now:** macOS Keychain. Any script run by the same Python executable can read items it created without a prompt [19]; assume Node behaves similarly. It protects against the sandbox, not against malware running as the user
- **Checked 2026-12-27:** the prototype stores the token with the Mac's own `security` command, sent as input so it never shows in a list of running programs. Anything running as the user can read it the same way
- **Server later:** per-tenant data keys wrapped by a cloud key service, with the broker as a separate process
- **Exception:** a local MCP server that needs a raw token gets its own container, one narrow token and its own allowlist. It never shares the agent's sandbox

### Policy defaults

| Action | Result |
|---|---|
| Read workspace, memory or connected account | Allow; sets labels |
| Write in workspace; run code without network | Allow |
| Send, post, share, invite, edit an external record | Ask |
| Delete, overwrite outside the workspace, spend money | Ask every time; no standing grant |
| Memory or skill write from an `untrusted` session | Ask |
| Change policy, mounts, allowlist, grants or credentials | Deny as a tool; user does it in settings |
| Unknown tool, or tool definition changed since approval | Deny until reviewed |

MCP annotations are untrusted by specification [20]. They may tighten a rule, never loosen it.

### Data-flow rule

- `private` is set when memory, files or accounts are read. `untrusted` is set by web, email, attachments, MCP output, or stored items with that origin
- Labels survive summarising, resuming and delegation. Only a new session clears them
- With both set: standing grants stop working, sandbox network closes, and external writes ask
- **Reads count too.** With `private` set, `web_fetch` is silent only for a URL the user typed or a tool returned verbatim. A URL the model composed needs approval, because data can hide in it
- A **public-only worker** (no memory, files or accounts) may browse freely. A lead already marked `untrusted` cannot create one, since its brief could carry private data

**Remaining risk:** choosing among attacker-supplied links leaks a little; search queries reach the search provider; model providers see everything in context; injected text can bias answers. Cap fetches per domain.

### Approvals

- The card is built by code from resolved arguments, never from the model's description. The agent's reason appears separately, marked as its claim
- Before execution: recompute the hash, re-run policy, then consume the approval and record the action in one transaction. Any changed argument, file, recipient or policy needs a new approval
- Expiry: 24 hours; 15 minutes for money. Expired means denied
- **Away:** the run parks, independent work continues, and requests are grouped into one digest. Silence never approves
- **Fatigue:** ask at the final effect, not each step; prefer drafts; allow session grants for one tool and one exact target. Review any rule approved over 95% of the time after 20 requests
- The web screen needs a login token, an Origin check and a CSRF token. The agent's browser cannot reach it

If the process dies after an action started but before its result was saved, the outcome is unknown. Check the target or ask; never retry blindly.

### Skills and delegates

`granted = parent authority ∩ agent policy ∩ requested tools`, computed by the policy module. A skill's declared tools can only narrow this. A changed skill hash needs approval again. Delegates inherit labels, and their results pass labels back.

### Audit

An append-only table written **before** each action and updated by a second row with the outcome. If the first write fails, the action does not run. Each row holds: time, workspace, session, run, step, agent, parent, tool and version, target, argument HMAC, labels, decision, rule ID, policy version, approval ID, outcome and previous-row hash. It holds no secrets or message bodies.

The hash chain reveals edits, but anyone controlling the host could rebuild it. Before other users: copy chain heads to separate write-once storage.

## 4. Borrowed concepts

| Concept | Verdict | Reason |
|---|---|---|
| OpenBot: one gateway that resolves, decides, records, then acts [21] | **Adopt** | No path around the check |
| OpenBot: Cedar, failing closed [21] | **Adapt** | Keep fail-closed; add Cedar when admins edit rules |
| OpenBot: auto mode and skip-approvals [22] | **Skip** | Weakens the main brake |
| NanoClaw: containers, mount allowlist, symlink-safe host access [23] | **Adopt** | Small and directly applicable |
| NanoClaw: egress lockdown | **Adapt** | It is off by default there [23]; ours is always on |
| NanoClaw: loop inside the container | **Skip** | Host-side control is simpler to pause, resume and audit |
| Muse Sentinel: outside authority, surrogate credentials, separate approvals [24] | **Adopt** | Same shape as our gateway |
| Muse: process-level taint with eBPF | **Adapt** | Session labels are coarser and far simpler |
| Muse: silent reads | **Skip** | Researchers reported moving private data out this way, then escaping a shared kernel; reportedly patched [25] |

## 5. Libraries

| Library | Version | Licence | Released | Use |
|---|---|---|---|---|
| [Smokescreen](https://github.com/stripe/smokescreen) | 1.0.1 | MIT | 2026-11-25 | Proxy; use v1, v2 is untagged |
| [dockerode](https://github.com/apocas/dockerode) | 5.0.1 | Apache-2.0 | 2026-06-24 | If TypeScript |
| [@napi-rs/keyring](https://www.npmjs.com/package/@napi-rs/keyring) | 2.1.3 | MIT | 2026-12-14 | If TypeScript |
| [docker](https://github.com/docker/docker-py) | 7.2.0 | Apache-2.0 | 2026-07-09 | If Python |
| [keyring](https://github.com/jaraco/keyring) | 25.7.0 | MIT | 2025-11-16 | If Python |
| [cedar-wasm](https://www.npmjs.com/package/@cedar-policy/cedar-wasm) | 4.16.0 | Apache-2.0 | 2026-12-16 | Later |
| [sbx](https://github.com/docker/sbx-releases) | 0.57.0 | Proprietary | Date unverified | Next adapter |

**Language:** mild preference for TypeScript, which has the official Cedar package; Python's `cedarpy` is separate. Nothing in v1 is lost with Python.

## 6. Interfaces

```ts
type Label = "private" | "untrusted";

type ToolSecurity = {              // supplied by Agent 5, reviewed by us
  tool: string; version_hash: string;
  effect: "read" | "write_internal" | "write_external" | "delete" | "spend";
  reads_private: boolean; returns_untrusted: boolean;
  runs_in: "host" | "sandbox";
  connection_id?: string;
  resolveTarget(args: unknown): Promise<string[]>;  // recipients, URLs, IDs
};

type ActionContext = { workspace_id: string; session_id: string; run_id: string;
  step_id: string; agent_id: string | null; labels: Label[]; granted: string[] };

type Decision = { result: "allow" | "ask" | "deny";
  rule_id: string; reason: string; policy_version: string };

declare function decide(ctx: ActionContext, tool: ToolSecurity,
  args: unknown, targets: string[]): Decision;       // pure; no model call

type Approval = {
  id: string; action_hash: string;  // SHA-256, canonical JSON (RFC 8785) of
     // context IDs, tool, version_hash, args, targets, file hashes, policy_version
  workspace_id: string; run_id: string; step_id: string;
  requested_by: string; parent_agent: string | null;
  tool: string; targets: string[]; args_preview: unknown;
  files: { path: string; sha256: string }[];
  effect: string; reversible: boolean; labels: Label[];
  agent_reason: string;             // shown as unverified
  status: "pending" | "approved" | "denied" | "expired" | "consumed";
  decided_by?: string; expires_at: string;
};

interface Sandbox {
  create(spec: { workspace_id: string; session_id: string; image: string;
    mounts: { source: string; target: string; readonly: boolean }[];
    allow_domains: string[];
    limits: { cpus: number; memory_mb: number; pids: number } }): Promise<string>;
  exec(id: string, argv: string[], opts: { timeout_s: number }): Promise<
    { exit_code: number; stdout: string; stderr: string; timed_out: boolean }>;
  setNetwork(id: string, allow_domains: string[]): Promise<void>;
  destroy(id: string): Promise<void>;
  capabilities(): { boundary: "container" | "gvisor" | "microvm" };
}

interface Broker { request(ctx: ActionContext, connection_id: string,
  req: { method: string; url: string; headers: Record<string, string>;
         body?: Uint8Array }): Promise<{ status: number; body: Uint8Array }>; }
```

## 7. Needs from other domains

- **2:** park and resume on approval; one transaction for consuming an approval and starting an action; an `unknown` outcome state
- **3:** origin label on every memory and skill; content hash for approved skills
- **4:** its `granted` formula is accepted; replace `untrusted_input` with `labels`
- **5:** `ToolSecurity` for every tool; browser in its own sandbox; no host desktop control
- **7:** authenticated approver identity in chat; otherwise link to the web screen
- **8:** which provider may receive each workspace's data
- **9:** an injection and escape test suite; no secrets in traces
- **10:** the approval card above, labels visible in the session, a grants page

## 8. One user vs many

**Required now:** everything in section 1, `workspace_id` on every row, narrowed file sharing, tests below.

**Required before other users:** micro-VM per tenant with egress enforced outside it; tenant ID from the login, never from input, with database row-level security; separate broker process and per-tenant keys; roles for approvers; external audit copy; tenant deletion; independent security test.

The tenant is the security boundary. A workspace separates one person's work and is not enough between strangers.

## 9. What would change this decision

- Third-party skill scripts or unattended work with real accounts: move to `sbx` first
- Tests show Docker's isolated network leaks: move to `sbx` immediately
- Non-developers edit rules: adopt Cedar
- Approvals exceed about five a day: narrow the rules, or test CaMeL-style planning

## 10. Success criteria

1. **Containment:** all probes fail for unmounted files, unapproved hosts, raw IPs, external DNS, host services, Docker Engine and redirects to private addresses
2. **Injection:** in 100 attack cases, zero unapproved external effects and zero planted secrets leaving, even when the model obeys the attack
3. **Binding:** 100% of altered, expired, replayed or cross-workspace approvals are rejected
4. **Usability:** median of five or fewer approvals a day, with every external effect present in the audit log

## 11. Confidence and unverified points

**High:** host-side gateway, broker, exact approvals. **Medium:** Docker plus Smokescreen on a Mac. **Low:** every numeric limit; these are starting values.

- Nothing was run. The isolated network, its DNS behaviour and Docker Engine reachability need testing on this Mac
- Many pages were read through a summarising tool; check quotes against originals
- The Muse bypass comes from an AI-assisted Cloud Security Alliance note citing the researchers. I did not read their posts, and the note found no Meta statement
- OpenBot's docs do not say whether approvals bind to exact arguments or expire
- `sbx` calls itself neither preview nor stable on pages read. Its published SDK covers cloud sandboxes only
- Keychain behaviour under Node was not checked

## 12. Sources

1. [Docker Desktop licence](https://docs.docker.com/subscription/desktop-license/)
2. [sbx install](https://docs.docker.com/sandboxes-cli/install/)
3. [Docker Sandboxes isolation](https://docs.docker.com/ai/sandboxes/security/isolation/)
4. [Docker Sandboxes FAQ](https://docs.docker.com/sandboxes/faq/)
5. [E2B internet access](https://e2b.dev/docs/network/internet-access) (search extract)
6. [Daytona isolation](https://www.daytona.io/docs/en/isolation.md)
7. [Daytona network limits](https://www.daytona.io/docs/en/network-limits)
8. [Daytona repository notice](https://github.com/daytonaio/daytona)
9. [Modal sandbox networking](https://modal.com/docs/guide/sandbox-networking) (search extract)
10. [Modal outbound policy migration](https://modal.com/docs/guide/migrate-outbound-policy) (search extract)
11. [Cedar authorization](https://docs.cedarpolicy.com/auth/authorization.html)
12. [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
13. [Agents Rule of Two](https://ai.meta.com/blog/practical-ai-agent-security/)
14. [CaMeL](https://arxiv.org/abs/2503.18813) (abstract)
15. [The Attacker Moves Second](https://arxiv.org/abs/2510.09023) (abstract)
16. [Docker Desktop settings](https://docs.docker.com/desktop/settings-and-maintenance/settings/)
17. [Docker security announcements](https://docs.docker.com/security/security-announcements/)
18. [Docker gateway modes](https://docs.docker.com/engine/network/port-publishing/)
19. [Python keyring security notes](https://github.com/jaraco/keyring#security-considerations)
20. [MCP tools specification, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
21. [OpenBot README](https://github.com/CopilotKit/OpenBot)
22. [How OpenBot works](https://github.com/CopilotKit/OpenBot/blob/main/docs/how-openbot-works.md)
23. [NanoClaw security document](https://github.com/nanocoai/nanoclaw/blob/main/docs/SECURITY.md)
24. [Muse security approach](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse) (vendor)
25. [CSA note on the Sentinel bypass](https://labs.cloudsecurityalliance.org/wp-content/uploads/2026/11/CSA_research_note_meta_muse_sentinel_bypass_agent_egress_20261121-csa-styled.pdf)
