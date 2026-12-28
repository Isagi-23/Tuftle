// Deleting a whole workspace. The list of what is left to clear is saved with the deletion, so a crash cannot leave it half done.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { all, db, exec, one, tx } from "./db.ts";
import { shared } from "./files.ts";
import * as gmail from "./gmail.ts";
import { sandbox, wsDir } from "./sandbox.ts";
import { crashPoint } from "./util.ts";
import type { RemoveJobRow, SessionRow, StepRow, WorkspaceRow } from "./rows.ts";
const count = (table: string, ws: string, more = "") =>
  one<{ n: number }>(`SELECT COUNT(*) n FROM ${table} WHERE workspace_id = ? ${more}`, ws)!.n;
export const only = () => one<{ n: number }>("SELECT COUNT(*) n FROM workspace")!.n < 2;
/** What you are shown before deciding. */
export function preview(ws: string) {
  const g = gmail.status(ws),
    files = shared.list(ws).length;
  /** Nothing of yours is in it, so a plain yes is enough. Counts everything, also what the page does not list. */
  const empty =
    !files &&
    !g.address &&
    !["session", "run", "memory", "skill", "schedule", "file_origin"].some((t) => count(t, ws));
  return {
    empty,
    name: one<Pick<WorkspaceRow, "name">>("SELECT name FROM workspace WHERE id = ?", ws)!.name,
    only: only(),
    gmail: (g.address as string | undefined) ?? null,
    gmailOff: g.kept,
    working: count(
      "run",
      ws,
      "AND status IN ('queued','running','waiting','waiting_approval','paused')",
    ),
    chats: count("session", ws, "AND kind = 'chat'"),
    memories: count("memory", ws, "AND status IN ('active','pending')"),
    files,
    skills: one<{ n: number }>(
      "SELECT COUNT(DISTINCT name) n FROM skill WHERE workspace_id = ?",
      ws,
    )!.n,
    schedules: count("schedule", ws, "AND enabled = 1"),
  };
}
const BY_SESSION = ["session_url", "mail_seen", "site_fetch"];
// In this order, because some rows point at others. Kept: "audit" (what kind of action ran and when, never its content) and "spend" (amounts, so deleting cannot reset the daily limit).
const TABLES = [
  "skill_use",
  "skill",
  "approval",
  "task",
  "occurrence",
  "schedule",
  "memory_fts",
  "memory",
  "forget_job",
  "file_origin",
  "event",
  "message",
  "step",
  "run",
  "session",
  "agent",
  "gmail",
];

/** Call only while the workspace's work is stopped. */
export async function remove(ws: string): Promise<{ revoked: boolean; cleared: boolean }> {
  const { revoked } = gmail.status(ws).available ? await gmail.disconnect(ws) : { revoked: true };
  for (const s of all<Pick<SessionRow, "id">>("SELECT id FROM session WHERE workspace_id = ?", ws))
    await sandbox.destroy(s.id);
  tx(() => {
    exec(
      "INSERT INTO remove_job (id, steps_json) VALUES (?,?)",
      ws,
      JSON.stringify(
        all<Pick<StepRow, "id">>(
          "SELECT id FROM step WHERE workspace_id = ? AND tool = 'mail_send'",
          ws,
        ).map((s) => s.id),
      ),
    );
    for (const t of BY_SESSION)
      exec(
        `DELETE FROM ${t} WHERE session_id IN (SELECT id FROM session WHERE workspace_id = ?)`,
        ws,
      );
    for (const t of TABLES) exec(`DELETE FROM ${t} WHERE workspace_id = ?`, ws);
    exec("DELETE FROM workspace WHERE id = ?", ws);
  });
  crashPoint("remove", "after_database");
  return {
    revoked,
    cleared: await clear(one<RemoveJobRow>("SELECT * FROM remove_job WHERE id = ?", ws)!),
  };
}
/** Files and practice emails. Safe to repeat. If something cannot be deleted, the job stays and is tried again at the next start. */
async function clear(job: RemoveJobRow): Promise<boolean> {
  const steps = JSON.parse(job.steps_json) as string[];
  try {
    if (!/^[0-9a-f-]{36}$/.test(job.id)) throw new Error("unexpected workspace id"); // never delete a folder on a malformed name
    fs.rmSync(wsDir(job.id), { recursive: true, force: true });
    for (const s of steps)
      fs.rmSync(path.join(config.dataDir, "outbox", s), { recursive: true, force: true });
    if (config.practiceMail && steps.length) {
      const r = await fetch(`${config.mailUrl}/forget`, {
        method: "POST",
        body: JSON.stringify({ keys: steps }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) throw new Error(`mail server error ${r.status}`);
    }
    exec("DELETE FROM remove_job WHERE id = ?", job.id);
    db.pragma("wal_checkpoint(TRUNCATE)");
    return true;
  } catch (e) {
    console.error(
      "Some files of a deleted workspace are left. They are tried again at the next start.",
      e,
    );
    return false;
  }
}
export async function finishRemoving() {
  for (const j of all<RemoveJobRow>("SELECT * FROM remove_job")) await clear(j);
}
