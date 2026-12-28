import { Cron } from "croner";
import { config } from "./config.ts";
import { all, exec, insert, one, tx } from "./db.ts";
import { custom, emit } from "./events.ts";
import { locate, shared } from "./files.ts";
import { addMessage, createRun, expire, kick, recordUrls } from "./loop.ts";
import { canonical, newId, now, sha, urlsIn } from "./util.ts";
import { createSession } from "./workspace.ts";
import * as suggest from "./suggest.ts";
import type { AgentRow, OccurrenceRow, ScheduleRow, SessionRow } from "./rows.ts";
const MIN = 60_000;
const next = (cron: string, tz: string, after: number): number | null =>
  new Cron(cron, { timezone: tz, fixedTimeRule: "no-wildcard" })
    .nextRun(new Date(after))
    ?.getTime() ?? null;

export function createSchedule(
  ws: string,
  a: {
    title: string;
    task: string;
    cron?: string;
    at?: number;
    timeZone: string;
    onlyIfChanged?: string[];
  },
): string {
  const at = a.cron ? next(a.cron, a.timeZone, now()) : a.at;
  if (!at) throw new Error("Give a cron pattern or a time in the future");
  for (const p of a.onlyIfChanged ?? [])
    if (!locate(p).shared) throw new Error("Only shared files can be watched");
  const id = newId(),
    agent = one<Pick<AgentRow, "id">>(
      "SELECT id FROM agent WHERE workspace_id = ? AND role = 'lead'",
      ws,
    )!.id;
  insert("schedule", {
    id,
    workspace_id: ws,
    agent_id: agent,
    title: a.title,
    task: a.task,
    cron: a.cron ?? null,
    time_zone: a.timeZone,
    only_if_changed_json: JSON.stringify(a.onlyIfChanged ?? []),
    next_run_at: at,
    created_at: now(),
  });
  return id;
}
const watched = (s: ScheduleRow): string | null => {
  const f = JSON.parse(s.only_if_changed_json) as string[];
  return f.length
    ? sha(
        canonical(
          f.map((p) => {
            const d = shared.read(s.workspace_id, locate(p).rel);
            return d ? sha(d) : null;
          }),
        ),
      )
    : null;
};

function fire(s: ScheduleRow, due: number, late: number) {
  const add = (outcome: string, run: string | null = null) =>
    insert("occurrence", {
      schedule_id: s.id,
      scheduled_for: due,
      workspace_id: s.workspace_id,
      outcome,
      run_id: run,
      hash: run ? watched(s) : null,
    });
  if (
    one(
      "SELECT 1 FROM occurrence o JOIN run r ON r.id = o.run_id WHERE o.schedule_id = ? AND (r.status IN ('queued','running') OR (r.status = 'waiting' AND r.status_reason = 'child_run'))",
      s.id,
    )
  )
    return add("skipped: the last run has not finished");
  const hash = watched(s);
  if (
    hash &&
    hash ===
      one<Pick<OccurrenceRow, "hash">>(
        "SELECT o.hash FROM occurrence o JOIN run r ON r.id = o.run_id WHERE o.schedule_id = ? AND r.status NOT IN ('failed','cancelled') ORDER BY o.scheduled_for DESC LIMIT 1",
        s.id,
      )?.hash
  )
    return add("nothing changed"); // decided by code, so it costs nothing
  if (
    one<{ n: number }>(
      "SELECT COUNT(*) n FROM run WHERE workspace_id = ? AND mode = 'unattended' AND id = root_run_id AND created_at > ?",
      s.workspace_id,
      now() - 24 * 60 * MIN,
    )!.n >= config.limits.unattendedRunsPerDay
  )
    return add("skipped: daily limit reached");
  const sid = createSession(s.workspace_id, {
      title: s.title,
      agentId: s.agent_id,
      kind: "scheduled",
      untrusted: !!s.untrusted,
    }),
    session = one<SessionRow>("SELECT * FROM session WHERE id = ?", sid)!;
  addMessage(session, {
    role: "user",
    origin: "schedule",
    inbox: true,
    parts: [
      { type: "text", text: s.task },
      {
        type: "text",
        text: `[Scheduled for ${new Date(due).toISOString()}${late > 2 * MIN ? `, running ${Math.round(late / MIN)} minutes late` : ""}. Nobody is watching.]`,
      },
    ],
  });
  recordUrls(sid, urlsIn(s.task), true); // you approved these when you made the schedule
  const run = createRun(session, {
    type: "schedule",
    key: `schedule:${s.id}:${due}`,
    mode: "unattended",
  });
  emit(sid, null, custom("user_message", { id: run, text: s.task, scheduled: true }));
  add("ran", run);
}
export function tick() {
  expire();
  suggest.tick();
  for (const s of all<ScheduleRow>(
    "SELECT * FROM schedule WHERE enabled = 1 AND next_run_at <= ?",
    now(),
  ))
    tx(() => {
      const t = now();
      let due = s.next_run_at!,
        after: number | null = s.cron ? next(s.cron, s.time_zone, due) : null;
      for (let i = 0; after !== null && after <= t; i++) {
        if (i < 50)
          insert("occurrence", {
            schedule_id: s.id,
            scheduled_for: due,
            workspace_id: s.workspace_id,
            outcome: "missed",
          });
        due = after;
        after = next(s.cron!, s.time_zone, due);
      }
      const late = t - due,
        allowed =
          after === null
            ? 24 * 60 * MIN
            : Math.min(120 * MIN, Math.max(2 * MIN, (after - due) / 2));
      if (late > allowed)
        insert("occurrence", {
          schedule_id: s.id,
          scheduled_for: due,
          workspace_id: s.workspace_id,
          outcome: "missed",
        });
      else fire(s, due, late);
      exec(
        "UPDATE schedule SET next_run_at = ?, enabled = ? WHERE id = ?",
        after,
        Number(after !== null),
        s.id,
      );
    });
  kick();
}
