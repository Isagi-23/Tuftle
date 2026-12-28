import fs from "node:fs";
import path from "node:path";
import { all, db, exec, insert, one, tx } from "./db.ts";
import { custom, emit } from "./events.ts";
import { shared } from "./files.ts";
import { wsDir } from "./sandbox.ts";
import { config } from "./config.ts";
import { crashPoint, newId, now } from "./util.ts";
import type {
  ApprovalRow,
  ForgetJobRow,
  Insert,
  MemoryRow,
  MessageRow,
  ScheduleRow,
  SessionRow,
  SessionUrlRow,
  SkillRow,
  StepRow,
} from "./rows.ts";

export const CREDENTIAL =
  /(password|passcode|api[ _-]?key|secret|token|one[- ]time code|\bpin\b)\s*(is|:|=)|\b(?:\d[ -]?){13,19}\b|\b\d{3}-\d{2}-\d{4}\b|\bsk-[\w-]{16,}/i;
const EXPLICIT =
  /\b(remember|don'?t forget|keep in mind|note that|make a note|save (this|that)|for future reference)\b/i;
export const NOT_ASKED = /\b(do not|don'?t|never|stop|no need to)\s+(remember|save|note)\b/i;
/** The whole sentence around a quote, so a "not" cannot be cut off. Null if it is a question or too long to keep whole. */
function sentenceOf(text: string, quote: string): string | null {
  const s = (text.split(/(?<=[.!?])\s+|\n+/).find((x) => x.includes(quote)) ?? text).trim();
  if (s.length > 300 || s.endsWith("?")) return null;
  return s.replace(/^(please\s+)?remember\b(\s+that\b)?[:,]?\s*/i, "").replace(/[.!]$/, "") || null;
}
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const index = (m: Parameters<typeof activate>[0]) =>
  exec(
    "INSERT INTO memory_fts (id, workspace_id, body) VALUES (?,?,?)",
    m.id,
    m.workspace_id,
    `${m.text} ${m.search_terms} ${m.subject.replaceAll(".", " ")}`,
  );
const unindex = (id: string) => exec("DELETE FROM memory_fts WHERE id = ?", id);

function activate(m: Pick<MemoryRow, "id" | "workspace_id" | "subject" | "text" | "search_terms">) {
  for (const old of all<Pick<MemoryRow, "id">>(
    "SELECT id FROM memory WHERE workspace_id = ? AND subject = ? AND status = 'active' AND id <> ?",
    m.workspace_id,
    m.subject,
    m.id,
  )) {
    exec("UPDATE memory SET status = 'superseded', valid_to = ? WHERE id = ?", now(), old.id);
    unindex(old.id);
    exec("UPDATE memory SET supersedes_id = ? WHERE id = ?", old.id, m.id);
  }
  exec("UPDATE memory SET status = 'active' WHERE id = ?", m.id);
  index(m);
  exportView(m.workspace_id);
}

/** Active at once only if: nothing outside was read, and you asked, and we store your own words. */
export function propose(
  session: SessionRow,
  stepId: string,
  a: { kind: string; subject: string; text: string; search_terms: string[]; quote?: string },
): { status: string; id?: string; text?: string } {
  if (CREDENTIAL.test(a.text) || CREDENTIAL.test(a.quote ?? ""))
    return { status: "refused: passwords, keys, card and ID numbers are never stored in memory" };
  const quote = a.quote?.trim();
  let said: string | null = null;
  const src =
    !session.untrusted && quote
      ? all<Pick<MessageRow, "id" | "parts_json">>(
          "SELECT id, parts_json FROM message WHERE session_id = ? AND role = 'user' AND origin = 'typed'",
          session.id,
        ).find((m) => {
          const t = JSON.parse(m.parts_json)[0].text as string;
          return (
            t.includes(quote) &&
            EXPLICIT.test(t) &&
            !NOT_ASKED.test(t) &&
            !!(said = sentenceOf(t, quote))
          );
        })
      : undefined;
  if (said && CREDENTIAL.test(said))
    return { status: "refused: passwords, keys, card and ID numbers are never stored in memory" };
  const id = newId(),
    m = {
      id,
      workspace_id: session.workspace_id,
      kind: a.kind,
      subject: a.subject.toLowerCase(),
      text: (src ? said! : a.text).slice(0, 300),
      search_terms: a.search_terms.join(" ").slice(0, 300),
      origin: src ? "user_stated" : session.untrusted ? "external" : "agent_inferred",
      untrusted: Number(!src && !!session.untrusted),
      status: "pending",
      source_session_id: session.id,
      source_message_id: src?.id ?? null,
      created_at: now(),
    } satisfies Insert<MemoryRow>;
  tx(() => {
    insert("memory", m);
    if (src) activate(m);
    emit(session.id, null, custom(src ? "memory_saved" : "memory_pending", { id, text: m.text }));
  });
  return { id, status: src ? "saved" : "waiting for the user's approval", text: m.text };
}
/** `text` is your own wording, if you changed it before saving. */
export function review(ws: string, id: string, ok: boolean, text?: string) {
  const m = one<MemoryRow>(
    "SELECT * FROM memory WHERE id = ? AND workspace_id = ? AND status = 'pending'",
    id,
    ws,
  );
  if (!m || (text && CREDENTIAL.test(text))) return false;
  tx(() => {
    if (ok) {
      m.text = text?.trim().slice(0, 300) || m.text;
      exec("UPDATE memory SET text = ?, quote = NULL WHERE id = ?", m.text, id);
      if (m.origin === "agent_inferred")
        exec("UPDATE memory SET origin = 'user_confirmed' WHERE id = ?", id);
      activate(m);
    } else exec("DELETE FROM memory WHERE id = ?", id);
  });
  return true;
}
export function correct(ws: string, id: string, text: string) {
  const m = one<MemoryRow>(
    "SELECT * FROM memory WHERE id = ? AND workspace_id = ? AND status = 'active'",
    id,
    ws,
  );
  if (!m || !text.trim() || CREDENTIAL.test(text)) return null;
  const n = {
    ...m,
    id: newId(),
    text: text.trim().slice(0, 300),
    search_terms: "",
    origin: "user_stated",
    untrusted: 0,
    status: "pending",
    supersedes_id: null,
    valid_to: null,
    created_at: now(),
  } satisfies Insert<MemoryRow>;
  // A correction means the old text was wrong, so it is removed rather than kept as history. What that text had replaced still counts as a change.
  tx(() => {
    insert("memory", n);
    activate(n);
    exec("UPDATE memory SET supersedes_id = ? WHERE id = ?", m.supersedes_id, n.id);
    exec("DELETE FROM memory WHERE id = ?", id);
  });
  return n.id;
}
export function search(ws: string, query: string, limit = 8): MemoryRow[] {
  const q = [...new Set(words(query))].map((w) => `"${w}"`).join(" OR ");
  if (!q) return [];
  return all<MemoryRow>(
    "SELECT m.* FROM memory_fts f JOIN memory m ON m.id = f.id WHERE memory_fts MATCH ? AND f.workspace_id = ? AND m.workspace_id = ? AND m.status = 'active' ORDER BY rank LIMIT ?",
    q,
    ws,
    ws,
    limit,
  );
}
export const active = (ws: string) =>
  all<MemoryRow>(
    "SELECT * FROM memory WHERE workspace_id = ? AND status = 'active' ORDER BY created_at DESC",
    ws,
  );
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10),
  plainly = (t: string) => words(t).join(" ");
/** When this fact took the place of a different one. Saying the same thing again is not a change. */
function changedAt(m: MemoryRow): number | null {
  for (let cur = m; cur.supersedes_id;) {
    const old = one<MemoryRow>("SELECT * FROM memory WHERE id = ?", cur.supersedes_id);
    if (!old) return null;
    if (plainly(old.text) !== plainly(m.text)) return cur.created_at;
    cur = old;
  }
  return null;
}
/** How a memory looks to the model. The dates show what may have gone out of date since. The old value itself is never shown, so it cannot be used by mistake. */
export const dated = (m: MemoryRow) => {
  const c = changedAt(m);
  return `- [${m.kind}, ${dayOf(m.created_at)}${c ? `, replaced an older one on ${dayOf(c)}` : ""}] ${m.text}`;
};
/** Shown with search results: what changed after the oldest of them was saved, such as an address after a move. */
export function changesSince(ws: string, found: MemoryRow[]): string {
  const from = Math.min(...found.map((m) => m.created_at)),
    late = active(ws)
      .filter(
        (m) => !m.untrusted && !found.some((f) => f.id === m.id) && (changedAt(m) ?? 0) > from,
      )
      .slice(0, 3);
  return late.length
    ? `\nChanged since some of these were saved, so check that they still fit:\n${late.map(dated).join("\n")}`
    : "";
}
/** Always in the prompt. Outside facts never are; they must be looked up. */
export function block(ws: string): { text: string; ids: string[] } {
  let n = 0;
  const keep = active(ws).filter(
    (m) => !m.untrusted && (n += dated(m).length + 1) <= config.limits.memoryChars,
  );
  return { ids: keep.map((m) => m.id), text: keep.map(dated).join("\n") };
}
export function exportView(ws: string) {
  fs.mkdirSync(wsDir(ws), { recursive: true });
  fs.writeFileSync(
    path.join(wsDir(ws), "MEMORY.md"),
    "# What your agents remember\n\nThis is a copy for reading. Change memories on the Memory page.\n" +
      ["profile", "preference", "fact"]
        .map((k) => {
          const r = active(ws).filter((m) => m.kind === k);
          return r.length ? `\n## ${k}\n${r.map((m) => `- ${m.text}`).join("\n")}\n` : "";
        })
        .join(""),
  );
}

// ---- forgetting ----
const COMMON = new Set(
  "about after also always and are because been before being both but can could does doing each from have having here into just like likes made make many more most much must name named need never only other over really remember same should some such than that their them then there these they this those through under very want wants was were what when where which while will with would your".split(
    " ",
  ),
);
/** Suggests distinctive words: names and numbers first, otherwise the longer words. */
export function suggestTerms(text: string): string[] {
  const t = text.replace(/^\s*(please\s+)?remember( that)?\s*/i, ""),
    toks = t.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [];
  const names = toks.filter(
    (w, i) => (i > 0 && /^\p{Lu}/u.test(w) && w !== "I" && !w.startsWith("I'")) || /\d/.test(w),
  );
  return [
    ...new Set(
      names.length ? names : toks.filter((w) => w.length >= 4 && !COMMON.has(w.toLowerCase())),
    ),
  ];
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole words. Inside saved JSON a line break is written as \n, which must not count as part of the next word. */
const matcher = (terms: string[]) => {
  const all = [
    ...new Set(
      terms
        .map((t) => t.trim())
        .filter(Boolean)
        .flatMap((t) => [t, JSON.stringify(t).slice(1, -1)]),
    ),
  ];
  return new RegExp(
    `(?:(?<![\\p{L}\\p{N}])|(?<=\\\\[nrtbf]))(?:${all
      .map(esc)
      .sort((a, b) => b.length - a.length)
      .join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
};
/** Names and states the program itself relies on. Changing them would break old conversations. */
const FIXED = new Set([
    "id",
    "type",
    "name",
    "toolCallName",
    "toolCallId",
    "messageId",
    "threadId",
    "runId",
    "role",
    "status",
    "reason",
    "sessionId",
    "task",
    "tool",
    "kind",
    "agent",
    "lead",
    "action",
    "reversible",
    "sha256",
  ]),
  NONE = new Set<string>();
function clean(v: any, re: RegExp, fixed = FIXED): any {
  if (typeof v === "string") return v.replace(re, "[forgotten]");
  if (Array.isArray(v)) return v.map((x) => clean(x, re, fixed));
  return v && typeof v === "object"
    ? Object.fromEntries(
        Object.entries(v).map(([k, x]) => [
          k,
          k === "input" || k === "args"
            ? clean(x, re, NONE)
            : fixed.has(k) && typeof x === "string"
              ? x
              : clean(x, re, fixed),
        ]),
      )
    : v;
}
const cleanJson = (s: string, re: RegExp, fixed = FIXED) =>
  JSON.stringify(clean(JSON.parse(s), re, fixed));
const STORES: [string, string, string, Set<string>][] = [
  ["step", "id", "input_json", NONE],
  ["step", "id", "output_json", NONE],
  ["event", "rowid", "payload_json", FIXED],
  ["task", "id", "contract_json", FIXED],
  ["task", "id", "result_json", FIXED],
];
export function previewForget(ws: string, id: string) {
  const m = one<MemoryRow>("SELECT * FROM memory WHERE id = ? AND workspace_id = ?", id, ws);
  if (!m) return null;
  const terms = suggestTerms(m.text),
    re = matcher([m.text, ...terms]);
  const messages = all<Pick<MessageRow, "id" | "session_id" | "role" | "parts_json">>(
    "SELECT id, session_id, role, parts_json FROM message WHERE workspace_id = ?",
    ws,
  )
    .filter((x) => cleanJson(x.parts_json, re) !== x.parts_json)
    .map((x) => ({
      id: x.id,
      role: x.role,
      text: JSON.parse(x.parts_json)
        .map((p: any) => p.text ?? p.output ?? "")
        .join(" ")
        .slice(0, 160),
    }));
  return { text: m.text, terms, messages };
}
/** Call only while the workspace's runs are stopped. The job is saved first, so a crash cannot leave it half done. */
export function forget(ws: string, id: string, terms: string[], redactMessages: boolean) {
  const m = one<MemoryRow>("SELECT * FROM memory WHERE id = ? AND workspace_id = ?", id, ws);
  if (!m) return null;
  insert("forget_job", {
    id,
    workspace_id: ws,
    text: m.text,
    subject: m.subject,
    terms_json: JSON.stringify(terms),
    redact: redactMessages,
  });
  return carryOut(one<ForgetJobRow>("SELECT * FROM forget_job WHERE id = ?", id)!);
}
/** Completes anything a crash interrupted. Returns the runs whose requests were cancelled. */
export const finishForgetting = (): string[] => {
  const jobs = all<ForgetJobRow>("SELECT * FROM forget_job"),
    runs = jobs.flatMap((j) => carryOut(j).runs);
  db.pragma("wal_checkpoint(TRUNCATE)");
  return runs;
};

function carryOut(job: ForgetJobRow) {
  const ws = job.workspace_id,
    id = job.id,
    re = matcher([job.text, ...JSON.parse(job.terms_json)]),
    removed: Record<string, number> = {},
    hit = (s: string | null) => !!s && s.search(re) >= 0;
  const count = (k: string) => (removed[k] = (removed[k] ?? 0) + 1),
    runs = new Set<string>();
  const drop = (a: ApprovalRow) => {
    if (a.status === "pending" || a.status === "approved") {
      exec("UPDATE approval SET status = 'cancelled' WHERE id = ?", a.id);
      runs.add(a.run_id);
    }
  };
  tx(() => {
    // What was said before this is not read again for suggestions, or the fact could come back.
    exec(
      "UPDATE session SET suggest_seq = COALESCE((SELECT MAX(seq) FROM message WHERE session_id = session.id), 0) WHERE workspace_id = ?",
      ws,
    );
    for (const x of all<MemoryRow>("SELECT * FROM memory WHERE workspace_id = ?", ws))
      if (
        x.id === id ||
        x.subject === job.subject ||
        hit(x.text) ||
        hit(x.search_terms) ||
        hit(x.subject) ||
        hit(x.quote)
      ) {
        exec("UPDATE memory SET supersedes_id = NULL WHERE supersedes_id = ?", x.id);
        unindex(x.id);
        exec("DELETE FROM memory WHERE id = ?", x.id);
        count("memories");
      }
    for (const [t, key, c, fixed] of STORES)
      for (const r of all<{ k: string | number; v: string }>(
        `SELECT ${key} k, ${c} v FROM ${t} WHERE workspace_id = ? AND ${c} IS NOT NULL`,
        ws,
      )) {
        const v = cleanJson(r.v, re, fixed);
        if (v === r.v) continue;
        exec(`UPDATE ${t} SET ${c} = ? WHERE ${key} = ?`, v, r.k);
        if (c === "input_json") exec("UPDATE step SET input_hash = NULL WHERE id = ?", r.k);
        count(t === "event" ? "activity entries" : t === "step" ? "step records" : "delegations");
      }
    for (const a of all<ApprovalRow>("SELECT * FROM approval WHERE workspace_id = ?", ws)) {
      const v = cleanJson(a.card_json, re);
      if (v !== a.card_json) {
        exec("UPDATE approval SET card_json = ? WHERE id = ?", v, a.id);
        drop(a);
        count("approvals");
      }
      if (hit(a.note)) exec("UPDATE approval SET note = ? WHERE id = ?", clean(a.note, re), a.id);
    }
    if (job.redact)
      for (const x of all<MessageRow>("SELECT * FROM message WHERE workspace_id = ?", ws)) {
        const v = cleanJson(x.parts_json, re);
        if (v !== x.parts_json) {
          exec("UPDATE message SET parts_json = ? WHERE id = ?", v, x.id);
          count("messages");
        }
      }
    for (const s of all<SkillRow>("SELECT * FROM skill WHERE workspace_id = ?", ws))
      if (hit(s.body) || hit(s.description)) {
        exec(
          "UPDATE skill SET status = 'suspended', body = ?, description = ? WHERE id = ?",
          clean(s.body, re),
          clean(s.description, re),
          s.id,
        );
        fs.rmSync(path.join(wsDir(ws), "skills", s.name), { recursive: true, force: true });
        count("skills suspended");
      }
    for (const s of all<ScheduleRow>("SELECT * FROM schedule WHERE workspace_id = ?", ws))
      if (hit(s.task) || hit(s.title)) {
        exec(
          "UPDATE schedule SET task = ?, title = ?, enabled = 0 WHERE id = ?",
          clean(s.task, re),
          clean(s.title, re),
          s.id,
        );
        count("schedules, now paused");
      }
    for (const u of all<Pick<SessionUrlRow, "session_id" | "url">>(
      "SELECT u.session_id, u.url FROM session_url u JOIN session s ON s.id = u.session_id WHERE s.workspace_id = ?",
      ws,
    )) {
      let plain = u.url;
      try {
        plain = decodeURIComponent(plain.replaceAll("+", " "));
      } catch {
        /* keep as written */
      }
      if (hit(u.url) || hit(plain)) {
        exec("DELETE FROM session_url WHERE session_id = ? AND url = ?", u.session_id, u.url);
        count("recorded addresses");
      }
    }
    for (const s of all<SessionRow>("SELECT * FROM session WHERE workspace_id = ?", ws))
      if (hit(s.title)) exec("UPDATE session SET title = ? WHERE id = ?", clean(s.title, re), s.id);
    // Copies of attachments that are waiting to be sent.
    for (const st of all<Pick<StepRow, "id">>(
      "SELECT id FROM step WHERE workspace_id = ? AND tool = 'mail_send'",
      ws,
    )) {
      const d = path.join(config.dataDir, "outbox", st.id);
      if (
        fs.existsSync(d) &&
        fs.readdirSync(d).some((f) => hit(fs.readFileSync(path.join(d, f), "utf8")))
      ) {
        for (const a of all<ApprovalRow>("SELECT * FROM approval WHERE step_id = ?", st.id))
          drop(a);
        fs.rmSync(d, { recursive: true, force: true });
        count("copies of attachments");
      }
    }
    // Rebuild every prompt, and drop provider reasoning, which may repeat the fact.
    exec("UPDATE session SET snapshot_json = NULL, epoch = epoch + 1 WHERE workspace_id = ?", ws);
    exec("UPDATE message SET raw_json = NULL WHERE workspace_id = ?", ws);
    exec("UPDATE workspace SET forget_epoch = forget_epoch + 1 WHERE id = ?", ws);
  });
  crashPoint("forget", "after_database");
  for (const f of outputs(ws)) {
    const t = fs.readFileSync(f, "utf8");
    if (hit(t)) {
      fs.writeFileSync(f, clean(t, re));
      count("saved results");
    }
  }
  exportView(ws);
  const remains = shared
    .list(ws)
    .filter((f) => hit(f) || hit(shared.read(ws, f)!.toString("utf8")))
    .map((f) => `files/${f}`);
  const notes = [
    "Files inside session folders and older file versions are not searched",
    "Model providers and anything already sent are outside our control",
  ];
  if (!job.redact)
    notes.unshift(
      "Your original messages were kept, so agents in those conversations can still see them",
    );
  exec("DELETE FROM forget_job WHERE id = ?", id);
  db.pragma("wal_checkpoint(TRUNCATE)");
  return { removed, remains, notes, runs: [...runs] };
}
const outDir = (ws: string) => path.join(wsDir(ws), "outputs");
const outputs = (ws: string) =>
  fs.existsSync(outDir(ws)) ? fs.readdirSync(outDir(ws)).map((f) => path.join(outDir(ws), f)) : [];
export function saveOutput(ws: string, stepId: string, text: string) {
  fs.mkdirSync(outDir(ws), { recursive: true });
  fs.writeFileSync(path.join(outDir(ws), stepId + ".txt"), text);
}
export const deleteOutput = (ws: string, stepId: string) =>
  fs.rmSync(path.join(outDir(ws), path.basename(stepId) + ".txt"), { force: true });
export function readOutput(ws: string, stepId: string): string | null {
  const f = path.join(outDir(ws), path.basename(stepId) + ".txt");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
}
