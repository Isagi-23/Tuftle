import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { config } from "./config.ts";
import { scrub } from "./secrets.ts";
import type { Insert, Tables } from "./rows.ts";

fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

// One process per data folder. A lock left by a killed process is ignored.
const lock = path.join(config.dataDir, "server.lock");
// The start time is kept too, because process numbers are reused after a reboot.
const startedAt = (pid: number) =>
  spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  })
    .stdout?.toString()
    .trim() ?? "";
if (fs.existsSync(lock)) {
  const [p, since] = fs.readFileSync(lock, "utf8").split("\n"),
    pid = Number(p);
  if (pid !== process.pid && since && startedAt(pid) === since)
    throw new Error(`Another server (process ${pid}) is using ${config.dataDir}`);
}
fs.writeFileSync(lock, `${process.pid}\n${startedAt(process.pid)}`);

export const db = new Database(path.join(config.dataDir, "app.db"));
db.pragma("journal_mode = WAL");
db.pragma("synchronous = FULL");
db.pragma("fullfsync = ON");
db.pragma("secure_delete = ON");
db.pragma("foreign_keys = ON");
if ((db.pragma("fullfsync", { simple: true }) as number) !== 1)
  throw new Error("fullfsync could not be enabled");

const base = "tenant_id TEXT NOT NULL DEFAULT 'local', workspace_id TEXT NOT NULL";
db.exec(`
CREATE TABLE IF NOT EXISTS workspace (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL DEFAULT 'local', name TEXT NOT NULL,
  forget_epoch INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS agent (id TEXT PRIMARY KEY, ${base}, name TEXT NOT NULL, role TEXT NOT NULL,
  instructions TEXT NOT NULL, tools_json TEXT, UNIQUE (workspace_id, name));
CREATE TABLE IF NOT EXISTS session (id TEXT PRIMARY KEY, ${base}, agent_id TEXT REFERENCES agent(id), title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', kind TEXT NOT NULL DEFAULT 'chat', parent_session_id TEXT,
  private INTEGER NOT NULL DEFAULT 0, untrusted INTEGER NOT NULL DEFAULT 0, public_only INTEGER NOT NULL DEFAULT 0,
  last_seq INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0, snapshot_json TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS run (id TEXT PRIMARY KEY, ${base}, session_id TEXT NOT NULL REFERENCES session(id), root_run_id TEXT NOT NULL,
  parent_step_id TEXT, trigger_type TEXT NOT NULL, trigger_key TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'attended',
  status TEXT NOT NULL, status_reason TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0, pause_requested INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0, call_limit INTEGER NOT NULL, active_ms INTEGER NOT NULL DEFAULT 0, active_limit_ms INTEGER NOT NULL,
  budget_nano INTEGER NOT NULL, granted_json TEXT, profile TEXT, created_at INTEGER NOT NULL, ended_at INTEGER, parked_at INTEGER,
  UNIQUE (workspace_id, trigger_key));
CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON run(session_id) WHERE status IN ('running','waiting_approval','waiting','paused');
CREATE TABLE IF NOT EXISTS step (id TEXT PRIMARY KEY, ${base}, run_id TEXT NOT NULL REFERENCES run(id), seq INTEGER NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL, tool TEXT, tool_call_id TEXT, input_json TEXT, input_hash TEXT, output_json TEXT,
  policy_json TEXT, usage_json TEXT, progress INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER, ended_at INTEGER, UNIQUE (run_id, seq));
CREATE TABLE IF NOT EXISTS message (id TEXT PRIMARY KEY, ${base}, session_id TEXT NOT NULL REFERENCES session(id), client_id TEXT,
  seq INTEGER, run_id TEXT, step_id TEXT, role TEXT NOT NULL, origin TEXT NOT NULL, actor_id TEXT, parts_json TEXT NOT NULL,
  raw_json TEXT, created_at INTEGER NOT NULL, UNIQUE (session_id, client_id), UNIQUE (session_id, seq));
CREATE TABLE IF NOT EXISTS event (session_id TEXT NOT NULL, seq INTEGER NOT NULL, ${base}, run_id TEXT, payload_json TEXT NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (session_id, seq));
CREATE TABLE IF NOT EXISTS task (id TEXT PRIMARY KEY, ${base}, parent_run_id TEXT NOT NULL, parent_step_id TEXT NOT NULL, task_index INTEGER NOT NULL,
  child_session_id TEXT NOT NULL, child_run_id TEXT NOT NULL, agent_id TEXT, public_only INTEGER NOT NULL, contract_json TEXT NOT NULL,
  result_json TEXT, UNIQUE (parent_step_id, task_index));
CREATE TABLE IF NOT EXISTS memory (id TEXT PRIMARY KEY, ${base}, user_id TEXT NOT NULL DEFAULT 'owner', kind TEXT NOT NULL, subject TEXT NOT NULL,
  text TEXT NOT NULL, search_terms TEXT NOT NULL, origin TEXT NOT NULL, untrusted INTEGER NOT NULL, status TEXT NOT NULL,
  source_session_id TEXT, source_message_id TEXT, supersedes_id TEXT, created_at INTEGER NOT NULL, valid_to INTEGER);
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(id UNINDEXED, workspace_id UNINDEXED, body, tokenize='porter unicode61');
INSERT INTO memory_fts(memory_fts, rank) VALUES ('secure-delete', 1);
CREATE TABLE IF NOT EXISTS skill (id TEXT PRIMARY KEY, ${base}, name TEXT NOT NULL, version INTEGER NOT NULL, description TEXT NOT NULL,
  body TEXT NOT NULL, content_hash TEXT NOT NULL, status TEXT NOT NULL, tested INTEGER NOT NULL DEFAULT 0, untrusted INTEGER NOT NULL,
  source_run_id TEXT, decided_by TEXT, created_at INTEGER NOT NULL, UNIQUE (workspace_id, name, version));
CREATE TABLE IF NOT EXISTS skill_use (skill_id TEXT NOT NULL, run_id TEXT NOT NULL, ${base}, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS approval (id TEXT PRIMARY KEY, ${base}, session_id TEXT NOT NULL, run_id TEXT NOT NULL, step_id TEXT NOT NULL,
  action_hash TEXT NOT NULL, card_json TEXT NOT NULL, status TEXT NOT NULL, decided_by TEXT, note TEXT, consumed_by_step TEXT,
  created_at INTEGER NOT NULL, decided_at INTEGER, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (n INTEGER PRIMARY KEY, ${base}, at INTEGER NOT NULL, session_id TEXT, run_id TEXT, step_id TEXT, phase TEXT NOT NULL,
  tool TEXT NOT NULL, targets_hmac TEXT, args_hmac TEXT, labels TEXT, decision TEXT, rule_id TEXT, approval_id TEXT, outcome TEXT);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TABLE IF NOT EXISTS spend (id TEXT PRIMARY KEY, ${base}, root_run_id TEXT NOT NULL, run_id TEXT NOT NULL, day TEXT NOT NULL,
  input_nano INTEGER NOT NULL, reserved_nano INTEGER NOT NULL, actual_nano INTEGER, status TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS schedule (id TEXT PRIMARY KEY, ${base}, agent_id TEXT NOT NULL, title TEXT NOT NULL, task TEXT NOT NULL, cron TEXT, time_zone TEXT NOT NULL,
  only_if_changed_json TEXT NOT NULL DEFAULT '[]', untrusted INTEGER NOT NULL DEFAULT 0, next_run_at INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS occurrence (schedule_id TEXT NOT NULL, scheduled_for INTEGER NOT NULL, ${base}, outcome TEXT NOT NULL, run_id TEXT, hash TEXT,
  PRIMARY KEY (schedule_id, scheduled_for));
CREATE TABLE IF NOT EXISTS file_origin (${base}, path TEXT NOT NULL, sha TEXT NOT NULL, untrusted INTEGER NOT NULL, PRIMARY KEY (workspace_id, path));
CREATE TABLE IF NOT EXISTS forget_job (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, text TEXT NOT NULL, subject TEXT NOT NULL, terms_json TEXT NOT NULL, redact INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS remove_job (id TEXT PRIMARY KEY, steps_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS session_url (session_id TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (session_id, url));
CREATE TABLE IF NOT EXISTS gmail (workspace_id TEXT PRIMARY KEY, address TEXT NOT NULL, status TEXT NOT NULL, connected_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mail_seen (session_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, PRIMARY KEY (session_id, id));
CREATE TABLE IF NOT EXISTS site_fetch (session_id TEXT NOT NULL, site TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (session_id, site));
`);

// Columns added later. Conversations from before suggestions existed count as already read, so they are never sent to a model for this.
const has = (t: string, c: string) =>
  (db.pragma(`table_info(${t})`) as { name: string }[]).some((x) => x.name === c);
db.transaction(() => {
  if (!has("workspace", "suggest"))
    db.exec("ALTER TABLE workspace ADD COLUMN suggest INTEGER NOT NULL DEFAULT 1");
  if (!has("memory", "quote")) db.exec("ALTER TABLE memory ADD COLUMN quote TEXT"); // your words behind a suggestion; cleared once you decide
  if (!has("session", "suggested"))
    db.exec("ALTER TABLE session ADD COLUMN suggested INTEGER NOT NULL DEFAULT 0");
  if (!has("session", "suggest_seq"))
    db.exec(
      "ALTER TABLE session ADD COLUMN suggest_seq INTEGER NOT NULL DEFAULT 0; UPDATE session SET suggest_seq = COALESCE((SELECT MAX(seq) FROM message WHERE session_id = session.id), 0)",
    );
  // Three separate warnings: "untrusted" (text by others), "outside" (from anywhere but your mailbox), and "mail" (your private email).
  if (!has("session", "mail"))
    db.exec("ALTER TABLE session ADD COLUMN mail INTEGER NOT NULL DEFAULT 0");
  if (!has("session", "outside"))
    db.exec(
      "ALTER TABLE session ADD COLUMN outside INTEGER NOT NULL DEFAULT 0; UPDATE session SET outside = untrusted",
    );
  if (!has("session", "mail_opened"))
    db.exec("ALTER TABLE session ADD COLUMN mail_opened INTEGER NOT NULL DEFAULT 0");
  if (!has("file_origin", "mail"))
    db.exec("ALTER TABLE file_origin ADD COLUMN mail INTEGER NOT NULL DEFAULT 0");
  if (!has("session_url", "typed"))
    db.exec("ALTER TABLE session_url ADD COLUMN typed INTEGER NOT NULL DEFAULT 0");
}).immediate();

const cache = new Map<string, Database.Statement>();
const st = (sql: string) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
};
export const one = <T = object>(sql: string, ...a: unknown[]) => st(sql).get(...a) as T | undefined;
export const all = <T = object>(sql: string, ...a: unknown[]) => st(sql).all(...a) as T[];
export const exec = (sql: string, ...a: unknown[]) => st(sql).run(...a);
/** Everything inside commits together or not at all. Never await inside. */
export const tx = <T>(f: () => T): T => (db.inTransaction ? f() : db.transaction(f).immediate());
/** Known credentials are removed from every text on the way in. */
export function insert<T extends keyof Tables>(table: T, row: Insert<Tables[T]>): void;
export function insert(table: string, row: Record<string, any>) {
  const k = Object.keys(row);
  exec(
    `INSERT INTO ${table} (${k.join(",")}) VALUES (${k.map(() => "?").join(",")})`,
    ...k.map((x) =>
      typeof row[x] === "boolean"
        ? Number(row[x])
        : typeof row[x] === "string"
          ? scrub(row[x])
          : row[x],
    ),
  );
}
