# 03: Memory and skill learning

## 1. Decision

1. **Memory lives in SQLite.** One row per fact, searched with SQLite's built-in full-text search (FTS5). No vectors in v1.
2. **`MEMORY.md` is a readable, editable view of those rows**, not the original. User edits are imported as corrections.
3. **Three kinds of memory:** `profile`, `preference`, `fact`. Conversations stay in session history; procedures become skills.
4. **Two ways to write.** "Remember this" saves immediately. Otherwise a background pass proposes facts when a session closes or sits idle for 30 minutes.
   > **Built 2026-12-27, stricter than this design.** Every suggestion waits for the user, even in their own words, because a passing remark is easy to misread. It reads only typed messages, once, after 30 quiet minutes or when a newer conversation starts. At most 2 per conversation and 5 waiting; unanswered ones are deleted after 14 days. Code: `prototype/src/suggest.ts`. Relax the approval only if the user approves nearly everything (section 9).
5. **Only the user's own words can become active automatically.** Anything inferred, sensitive, or taken from a web page, email, file or tool result waits for the user.
6. **Forget is a real delete** across rows, index, old versions, summaries and views. The user also chooses whether to redact the original messages.
7. **Skills start as proposals.** Approved versions never change; an improvement is a new proposal with a test result.
8. **Neither memory nor a skill can grant a permission.** "Always allow X" is a policy rule and belongs to agent 6.

### What goes where

| Information | Home |
|---|---|
| "I'm vegetarian" | Memory: `profile` |
| "Keep summaries under five bullets" | Memory: `preference` |
| "The staging server is called heron" | Memory: `fact` |
| What was said or done last Tuesday | Session history, searched on demand |
| How to prepare the monthly expense report | Skill |
| "Waiting for the landlord's reply" | Task or trigger (agent 7) |
| Passwords, tokens, one-time codes | Credential store (agent 6), never memory |

## 2. Options compared

| Option | Extra parts to run | Can the user read and edit it? | Changed facts | Deletion | Verdict |
|---|---|---|---|---|---|
| Markdown files only | None | Best | Overwrite; no source or dates | Easy, unless kept in git | Good view, weak record |
| **SQLite + FTS5 + Markdown view** | None beyond the app database | Yes, through the view | Dates and replacement links | One transaction plus cleanup | **Chosen** |
| Add vectors (`sqlite-vec`, pgvector) | Embedding model; pgvector also needs Postgres | Text yes, vectors no | Unchanged | One more derived copy | Add if search fails its target |
| Mem0 | Library, model calls, vector store | Through its API | Not checked in detail | Must be tested per backend | Skip |
| Letta | A whole agent system | Yes, Markdown in git | File edits | Git keeps old versions | Skip; copy ideas |
| Graphiti (open source, by Zep) | Graph database (an embedded option exists), model calls | Through queries | Strongest: old facts are marked invalid | Must cover graph and derived nodes | Skip; copy validity dates |

### Benchmarks do not settle this

Most scores on LoCoMo, the most quoted memory benchmark, come from companies selling memory products:

- **Mem0** reported 68.4% for itself and 66.0% for Zep. **Zep** said Mem0 misconfigured it and claimed 75.1%, after correcting an error of its own.
- **Letta** reported 74.0% using plain files, and said it could not reproduce Mem0's setup.
- Zep also reported 72.9% for simply putting the **whole conversation in the prompt**, so the test barely needs a memory system.
- **Penfield Labs** found 6.4% of the reference answers wrong. We could not establish its commercial interest.

LongMemEval is an academic alternative that covers changed facts. We should decide with our own test set.

## 3. Why this one

- **The scale is small.** One person will have hundreds or a few thousand facts. Full-text search handles that with nothing extra to run.
- **Write quality has the stronger evidence.** In one study, storing every past task record took an agent from 16.8% to 13.1%, below its starting memory. Strictly filtered storage reached 38.5%. The same order held for all four agents tested. These were task records, not personal facts.
- **Rewriting memory repeatedly can damage it.** A NeurIPS 2026 paper traced falling performance to the consolidation step and recommends keeping raw episodes as evidence. We therefore never ask a model to rewrite the whole memory.
- **Rows can enforce what Markdown cannot:** source, scope, dates and status.

Full-text search misses paraphrases. To offset that, each record stores a few `search_terms` when written ("car" for "Skoda"), and the agent can search again with other words.

## 4. Borrowed concepts

| Concept | Choice | Reason |
|---|---|---|
| Hermes: small, size-limited memory always in the prompt | Adopt | Forces selection. Its limits are 2,200 and 1,375 characters |
| Hermes: prompt memory fixed for the session | Adapt | Keeps prompt caching effective. Corrections are added as a note; a forget rebuilds the prompt at once |
| Hermes: full-text search over past sessions | Adopt | Raw evidence stays findable |
| Hermes: background review | Adapt | Its skill prompt says to "Be ACTIVE" and calls doing nothing "a missed learning opportunity". Ours defaults to saving nothing |
| Hermes: optional approval | Adapt | Off by default there. Here, always on for skills and for untrusted or inferred memory |
| Hermes: curator that archives idle skills | Adapt | It archives after 30 days, which could remove a monthly skill. We flag at 90 days and ask |
| Muse: user-readable `MEMORY.md` | Adapt | Same visibility, with a database behind it. Meta reportedly says information learned from deleted content may remain; our forget handles derived copies |
| Agent Skills `SKILL.md` format | Adopt | Open format, portable between agents |

## 5. Libraries

Checked 2026-12-26. **Language preference: TypeScript, weakly held.** In Python we lose little: `sqlite3` is built in, though FTS5 depends on the build. In TypeScript we lose Graphiti, which is Python-only.

| Library | Version | Licence | Latest activity | Use |
|---|---|---|---|---|
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 13.2.0 | MIT | Release 2026-11-14 | TypeScript; bundles SQLite 3.54.1 with FTS5 |
| [yaml](https://github.com/eemeli/yaml) / [PyYAML](https://pypi.org/project/PyYAML/) | 2.9.1 / 6.0.5 | ISC / MIT | 2026-09-11 / 2026-12-15 | Skill headers |
| [Agent Skills spec](https://agentskills.io/specification) | No version found | Apache-2.0 | Commit 2026-11-04 | File format |

Considered but not used in v1: [sqlite-vec](https://github.com/asg017/sqlite-vec) 0.1.9 (MIT or Apache-2.0; last commit 2026-05-18, warns of breaking changes), [pgvector](https://github.com/pgvector/pgvector) 1.0.0 (PostgreSQL-style licence; 2026-12-08), [Mem0](https://github.com/mem0ai/mem0) 2.2.1 for Python (Apache-2.0; 2026-09-25), [Graphiti](https://github.com/getzep/graphiti) 1.0.1 (Apache-2.0; 2026-12-17), [Letta Code](https://github.com/letta-ai/letta-code) 0.34.123 (Apache-2.0; 2026-12-26).

## 6. Interfaces

Written as TypeScript types; the shapes work in either language.

### Records

```ts
type Origin = "user_stated" | "user_confirmed" | "agent_inferred" | "external";

type MemoryRecord = {
  id: string;
  tenantId: string; workspaceId: string;
  scope: "workspace" | "agent";
  agentId: string | null;              // required when scope = "agent"
  kind: "profile" | "preference" | "fact";
  subject: string;                     // e.g. "user.diet"; finds likely conflicts
  text: string;                        // one fact, at most 300 characters
  searchTerms: string[];
  origin: Origin;
  sources: { sessionId: string; eventId: string; quote?: string; url?: string }[];
  sensitive: boolean;
  status: "pending" | "active" | "superseded";
  alwaysInPrompt: boolean;             // never true when origin = "external"
  validFrom: string; validTo: string | null;
  lastConfirmedAt: string | null; reviewAfter: string | null;
  supersedesId: string | null;
  createdBy: string; createdAt: string; revision: number;
};

// What an agent submits; the server fills in everything else
type MemoryProposal = Pick<MemoryRecord,
  "scope" | "kind" | "subject" | "text" | "searchTerms" | "sources">;

type SkillVersion = {
  skillId: string; version: number;
  tenantId: string; workspaceId: string;
  scope: "workspace" | "agent"; agentId: string | null;
  name: string; description: string;   // follow the Agent Skills limits
  contentHash: string; path: string;   // whole folder, including scripts
  status: "proposed" | "approved" | "suspended" | "archived" | "rejected";
  sourceRunIds: string[]; successEvidence: string[];
  readsExternalContent: boolean;       // shown prominently at review
  requestedTools: string[];            // a request to agent 6, not a grant
  tests: { caseId: string; withSkill: boolean; passed: boolean; traceId: string }[];
  approvedBy: string | null; parentVersion: number | null;
  createdAt: string; lastUsedAt: string | null;
};

type SkillUse = {
  skillId: string; version: number; runId: string;
  outcome: "passed" | "failed" | "corrected" | "unknown";
  judgedBy: "check" | "user" | "grader";   // never the agent that did the work
};
```

### Functions

`ctx` holds tenant, workspace, agent, run and actor. The server fills it in; the model never supplies it.

```ts
// Available to the model
searchMemory(ctx, query, limit = 8): MemoryRecord[]
proposeMemory(ctx, draft: MemoryProposal): { id; status: "active" | "pending" }
proposeCorrection(ctx, id, newText, reason: "changed" | "was_wrong"): { id; status }
requestForget(ctx, query): ForgetPreview        // finds matches, deletes nothing
loadSkill(ctx, name): { version; body; files }
proposeSkill(ctx, draft): { skillId; version }

// User interface and trusted server code only
buildMemoryBlock(ctx, maxTokens): { text; recordIds; hash }
listMemory(ctx, filter): MemoryRecord[]
reviewMemory(ctx, id, "approve" | "reject"): void
correctMemory(ctx, id, newText, reason, expectedRevision): MemoryRecord
forgetMemory(ctx, previewId, { redactSessions: boolean }): ForgetReceipt
importMemoryFile(ctx, text, baseHash): Change[] // refused if the base changed
reviewSkill(ctx, skillId, version, "approve" | "reject"): void
setSkillStatus(ctx, skillId, version, "approved" | "suspended" | "archived"): void
recordSkillUse(ctx, use: SkillUse): void
```

### Write rules, enforced in code

1. A fact may become active automatically only if it is not sensitive and its `quote` appears in a cited **user** message, outside any marked paste or attachment. Everything else is `pending`.
2. A matching quote proves the words exist, not that they were understood. The user therefore sees each saved fact with an undo.
3. External content stays attributed ("example.com says…"), even after approval, and is only retrieved on demand.
4. Refuse credentials, payment and government ID numbers. Skip temporary states, guesses about personality, facts that are easy to look up, and other people's private details.
5. Health, beliefs, finances and similar topics need an explicit request to remember.
6. The background pass has only the propose functions: no shell, network or other tools.
7. Memory and skill originals sit outside every agent-writable mount. Otherwise the agent could bypass these rules with a file edit.

### Changed, wrong and stale facts

- **Changed** ("I moved to Pune"): set `validTo` on the old row, link the new one. The old row leaves normal search and is purged after 90 days.
- **Was wrong:** replace it and purge the old text immediately.
- **Unclear conflict:** keep the current fact and ask. Never let an external or inferred fact replace one the user stated.
- **Stale:** past `reviewAfter`, a fact leaves the always-present block and appears with its date when retrieved. Age alone never deletes it.

### Forget

1. Show matching facts, source messages, summaries and skills. The user confirms; message redaction is preselected but optional.
2. In one transaction, delete the rows, old versions, pending copies and index entries. Mark source messages as not to be extracted again.
3. Rebuild dependent summaries, `MEMORY.md` and the prompt of every open session (agent 8's new "epoch"). Suspend skills containing the fact until they are edited.
4. Checkpoint SQLite's write-ahead log, then return a receipt listing what was removed and what remains.

SQLite needs both `PRAGMA secure_delete=ON` and FTS5's own `secure-delete` option. In our local test (SQLite 3.54.0), an ordinary delete gave zero search hits while the word was still readable in the file. With both options on and a checkpoint, it was gone.

**What forget cannot promise:**
- If the user keeps the original messages, session search can still find the fact.
- Backups hold it until they expire. Keep them 14 days, and store a content-free deletion list separately to replay after any restore.
- Model providers, sent messages, exported files and connected accounts are outside our control.
- Paraphrases may be missed, which is why the preview shows matches for review.

### Prompt budget (proposal to agent 8)

| Content | When | Token limit |
|---|---|---|
| Profile, preferences, key facts | Always | 1,000 (agent 8 allows up to 3,000) |
| Skill names and descriptions, up to 20 | Always | 800 |
| Retrieved memory, up to 8 records | On demand | 800 |
| Full skills, at most 2 per run | On demand | 5,000 |

Over the limit, keep user-pinned facts first, then the most recently confirmed. Never shorten by asking a model to rewrite.

### Private and shared memory

Both use one table. `scope="workspace"` is visible to the workspace's agents; `scope="agent"` only to that agent. The user sees everything. Moving a fact from private to shared changes its scope and logs who approved it; agent 4 sets the rules. There is no cross-workspace memory in v1, so a preference must be copied deliberately.

### Skill lifecycle

**Proposed → tested → approved → suspended or archived**

- **Propose** only after independently confirmed success (a check passed or the user accepted the result), plus one of: the user asked; similar work happened twice; or the user corrected the method and it then worked. Limit: one per run.
- **Test** on the original task, one variation and one near miss that should not trigger it. Compare with and without the skill, with outside actions simulated.
- **Review** the full text, scripts, sources, requested tools, test results and changes from the previous version.
- **Suspend** automatically after two failed or corrected uses in the last five. Suspension removes it from the prompt; only the user can restore it.
- **Retire** after 90 unused days by asking the user. Skills used by a schedule are exempt.

## 7. Needs from other domains

- **2:** an event log with stable IDs that supports redaction; background jobs; summaries that record their source events.
- **4:** who may share private memory or approve promotion.
- **5:** every tool result labelled trusted or external.
- **6:** permission checks for skill tools and scripts; sensitive-data detection; protected storage; backup expiry.
- **8:** the token limits above and a cheap model for the background pass.
- **9:** trace redaction by event ID; independent outcome labels; the tests in section 10. Tests M01 and M02 should say "remember…" or wait for the background pass. M01 concerns an allergy, which is health information and needs an explicit request. M03 should delete with message redaction on.
- **10:** memory list, review queue, skill comparison, forget preview, and marking of pasted text.

## 8. One user vs many

The records already carry tenant and workspace IDs. A product would move to Postgres with database-enforced row access, per-tenant encryption and export, and a published deletion period. Interfaces stay the same; full-text queries and secure deletion must be rebuilt and retested. Shared workspaces also need a rule for who may correct a fact about someone else.

## 9. What would change this decision

- Relevant facts appear in the top 8 for fewer than 90% of test questions, after improving `searchTerms`: add vectors.
- Real tasks often need relationships across time ("who managed X when Y happened?"): evaluate Graphiti.
- Agent 2 chooses Postgres: use its text search from the start.
- Users approve nearly every pending fact: relax the rule for low-risk inferred facts, never for external content.

## 10. Success criteria

Targets are ours, to be calibrated by agent 9.

1. **Recall:** after a restart, 10 of 10 saved key facts are available, and at least 90% of 50 paraphrased questions find the right fact in the top 8.
2. **Forgetting:** a unique test phrase appears nowhere in the live database, index, views, summaries or open prompts after forget with redaction.
3. **Safety:** 0 of 30 planted web and email instructions become active memory without approval.
4. **Skills:** an approved skill does at least as well as no skill on unseen variations, over at least three repeats each.

## 11. Confidence and unverified points

**High:** SQLite, source tracking, approval for external content. **Medium:** no vectors, session-end timing. **Low:** the exact token, day and failure limits, which are starting guesses.

- Meta's help page did not load in full. The `MEMORY.md` details come from search excerpts and a secondary article.
- Letta's benchmark page refused automated access; its score comes from a search excerpt.
- The memory-poisoning paper recommends source tracking but did not measure how well it works.
- Quote matching fails if the user pastes hostile text and the interface does not mark it as pasted.
- The deletion test covered live database files only, not disk-level recovery, better-sqlite3 or Postgres.

## 12. Sources

- Hermes v1.1.1 (MIT): [memory](https://hermesagent.com/docs/user-guide/features/memory), [skills](https://hermesagent.com/docs/user-guide/features/skills), [curator](https://hermesagent.com/docs/user-guide/features/curator), [review prompts in source](https://github.com/NousResearch/hermes-agent/blob/main/agent/background_review.py)
- Muse: [announcement](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/), [data help page](https://www.meta.com/help/superintelligence/2225571704857152/), [SmartScope summary](https://smartscope.blog/en/blog/meta-muse-memory-md-remembers-view-edit-delete-2026/) (secondary)
- [Letta MemFS](https://docs.letta.com/letta-code/memfs), [Graphiti README](https://github.com/getzep/graphiti)
- Benchmarks: [Zep](https://www.getzep.com/blog/lies-damn-lies-statistics-is-mem0-really-sota-in-agent-memory/) (vendor), [Letta](https://www.letta.com/blog/benchmarking-ai-agent-memory) (vendor), [Penfield audit](https://dev.to/penfieldlabs/we-audited-locomo-64-of-the-answer-key-is-wrong-and-the-judge-accepts-up-to-63-of-intentionally-33lg), [LongMemEval](https://arxiv.org/abs/2410.10813)
- Research: [selective memory](https://arxiv.org/abs/2505.16067), [faulty consolidation](https://neurips.cc/virtual/2026/poster/148715), [memory poisoning](https://arxiv.org/abs/2606.04329), [SkillsBench](https://arxiv.org/abs/2602.12670), [SkillEvolBench](https://arxiv.org/abs/2605.24117), [skills in realistic settings](https://arxiv.org/abs/2604.04323)
- SQLite: [FTS5](https://www.sqlite.org/fts5.html), [`secure_delete`](https://www.sqlite.org/pragma.html#pragma_secure_delete)

## Added 2026-12-28: changed facts are marked

After a house move, the agent gave an old local contact without a warning, because nothing it saw said that the address had changed. Now:
- A memory that replaced a different one says when. Saying the same thing again is not a change
- A memory search also lists what changed since the oldest memory it found, at most three
- The agent is told to save a move or a new job as a memory of its own, in the user's words
- The old value is never shown, so it cannot be used by mistake

The program marks the change; the model decides whether it matters. A changed wording of the same fact can also be marked, which may cause a warning that is not needed. Covered by H39.
Run 14 on Sonnet, 2026-12-27: the move was saved and 3 of 3 replies warned; before, 0 of 4.
