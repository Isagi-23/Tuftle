import fs from "node:fs";
import path from "node:path";
import { all, exec, insert, one, tx } from "./db.ts";
import { custom, emit } from "./events.ts";
import { wsDir } from "./sandbox.ts";
import { newId, now, sha } from "./util.ts";
import type { SessionRow, SkillRow } from "./rows.ts";
export function propose(
  session: SessionRow,
  runId: string,
  a: { name: string; description: string; body: string },
) {
  const v =
      (one<{ v: number | null }>(
        "SELECT MAX(version) v FROM skill WHERE workspace_id = ? AND name = ?",
        session.workspace_id,
        a.name,
      )?.v ?? 0) + 1,
    id = newId();
  tx(() => {
    insert("skill", {
      id,
      workspace_id: session.workspace_id,
      name: a.name,
      version: v,
      description: a.description,
      body: a.body,
      content_hash: sha(a.body),
      status: "proposed",
      untrusted: session.untrusted,
      source_run_id: runId,
      created_at: now(),
    });
    emit(session.id, runId, custom("skill_proposed", { id, name: a.name, version: v }));
  });
  return { id, version: v };
}
export function decideSkill(ws: string, id: string, ok: boolean): boolean {
  const s = one<SkillRow>(
    "SELECT * FROM skill WHERE id = ? AND workspace_id = ? AND status = 'proposed'",
    id,
    ws,
  );
  if (!s) return false;
  tx(() => {
    if (ok)
      exec(
        "UPDATE skill SET status = 'archived' WHERE workspace_id = ? AND name = ? AND status = 'approved'",
        ws,
        s.name,
      );
    exec(
      "UPDATE skill SET status = ?, decided_by = 'owner' WHERE id = ?",
      ok ? "approved" : "rejected",
      id,
    );
  });
  if (ok) {
    const d = path.join(wsDir(ws), "skills", s.name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(
      path.join(d, "SKILL.md"),
      `---\nname: ${s.name}\ndescription: ${JSON.stringify(s.description)}\n---\n\n${s.body}\n`,
    );
  }
  return true;
}
/** What every conversation is told about a skill. Words from outside stay out until it is loaded, because loading adds the warning. */
export const about = (s: SkillRow) =>
  s.untrusted
    ? `${s.name}: (written after reading outside content; load it to see what it does)`
    : `${s.name}: ${s.description}`;
export const approved = (ws: string) =>
  all<SkillRow>(
    "SELECT * FROM skill WHERE workspace_id = ? AND status = 'approved' ORDER BY name LIMIT 20",
    ws,
  );
export function load(ws: string, name: string, runId: string): SkillRow | undefined {
  const s = one<SkillRow>(
    "SELECT * FROM skill WHERE workspace_id = ? AND name = ? AND status = 'approved'",
    ws,
    name,
  );
  if (s && sha(s.body) !== s.content_hash) return undefined; // changed since approval
  if (s) insert("skill_use", { skill_id: s.id, run_id: runId, workspace_id: ws, at: now() });
  return s;
}
