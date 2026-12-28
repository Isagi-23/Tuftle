// The agent loop. Every decision about what to do next is read from saved rows, so it can stop anywhere and continue.
// Start reading here. Each part of the work has its own file in loop/.
import { exec, one } from "./db.ts";
import { modelStep } from "./loop/model-step.ts";
import { finish, limitReached, park } from "./loop/runs.ts";
import { closing, getRun, getSession, stopped } from "./loop/state.ts";
import { toolStep } from "./loop/tool-step.ts";
import type { ToolStep } from "./rows.ts";

export async function work(runId: string, ctl: AbortController) {
  for (;;) {
    const run = getRun(runId),
      s = getSession(run.session_id),
      t0 = Date.now();
    if (closing || stopped.has(run.workspace_id) || run.status !== "running") return;
    if (run.cancel_requested) return finish(run, "cancelled", "user", "stopped by the user");
    if (run.pause_requested) return park(run, "paused", "user");
    if (run.active_ms >= run.active_limit_ms)
      return limitReached(run, "time", "the time limit was reached");
    if (!s.public_only && !s.private) exec("UPDATE session SET private = 1 WHERE id = ?", s.id); // memory is in every prompt
    try {
      const step = one<ToolStep>(
        "SELECT step.*, run.session_id FROM step JOIN run ON run.id = step.run_id WHERE step.run_id = ? AND step.kind = 'tool' AND step.status IN ('ready','awaiting_approval','executing','uncertain') ORDER BY step.seq LIMIT 1",
        runId,
      );
      const more = step ? await toolStep(run, s, step, ctl) : await modelStep(run, s, ctl);
      if (!more) return;
    } finally {
      exec("UPDATE run SET active_ms = active_ms + ? WHERE id = ?", Date.now() - t0, runId);
    }
  }
}

export { cancel, createRun, kick, pause, postMessage, resume, wake } from "./loop/runs.ts";
export { addMessage, recordUrls } from "./loop/messages.ts";
export { resolveUncertain } from "./loop/tool-step.ts";
export { clearMail, expire, forgetSafely, recover, removeSafely, shutdown } from "./loop/upkeep.ts";
