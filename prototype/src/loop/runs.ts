// Starting, pausing, resuming and ending a run.
import { config } from "../config.ts";
import { all, exec, insert, one, tx } from "../db.ts";
import { custom, emit, endFragment } from "../events.ts";
import { work } from "../loop.ts";
import { activeProfile, callAllowance, type Part } from "../models.ts";
import { sandbox } from "../sandbox.ts";
import { scrub } from "../secrets.ts";
import { newId, now, urlsIn } from "../util.ts";
import { addMessage, recordUrls, toolMessage } from "./messages.ts";
import { collect } from "./specialists.ts";
import { active, closing, getRun, getSession, isChild, stopped } from "./state.ts";
import type { MessageRow, RunRow, SessionRow, StepRow, TaskRow, ToolStep } from "../rows.ts";

export function createRun(
  session: SessionRow,
  options: {
    type: string;
    key: string;
    mode?: "attended" | "unattended";
    root?: RunRow;
    parentStep?: string;
    granted?: string[];
    budget?: number;
  },
): string {
  const id = newId(),
    mode = options.root?.mode ?? options.mode ?? "attended",
    limits = config.limits;
  insert("run", {
    id,
    workspace_id: session.workspace_id,
    session_id: session.id,
    root_run_id: options.root?.id ?? id,
    parent_step_id: options.parentStep ?? null,
    trigger_type: options.type,
    trigger_key: options.key,
    mode,
    status: "queued",
    call_limit: callAllowance(options.root?.profile ?? activeProfile, mode, !!options.root),
    active_limit_ms: limits.activeMs[mode],
    budget_nano: options.budget ?? limits.runUsd * 1e9,
    granted_json: options.granted ? JSON.stringify(options.granted) : null,
    profile: options.root?.profile ?? activeProfile,
    created_at: now(),
  });
  return id;
}

export function kick() {
  if (closing) return;
  for (const run of all<RunRow>(
    "SELECT * FROM run WHERE status IN ('queued','running') ORDER BY created_at",
  )) {
    if (active.has(run.id) || stopped.has(run.workspace_id)) continue;
    if (run.status === "queued") {
      if (
        one(
          "SELECT 1 FROM run WHERE session_id = ? AND status IN ('running','waiting_approval','waiting','paused')",
          run.session_id,
        )
      )
        continue;
      if (
        isChild(run) &&
        one<{ n: number }>(
          "SELECT COUNT(*) n FROM run WHERE root_run_id = ? AND id <> root_run_id AND status = 'running'",
          run.root_run_id,
        )!.n >= config.limits.concurrentDelegates
      )
        continue;
      tx(() => {
        exec("UPDATE run SET status = 'running' WHERE id = ?", run.id);
        emit(run.session_id, run.id, {
          type: "RUN_STARTED",
          threadId: run.session_id,
          runId: run.id,
        });
      });
    }
    const controller = new AbortController();
    active.set(run.id, controller);
    work(run.id, controller)
      .catch((e) => {
        if (!closing) {
          console.error("run failed", e);
          if (!["completed", "failed", "cancelled"].includes(getRun(run.id).status))
            finish(getRun(run.id), "failed", "internal_error", scrub(String(e?.message ?? e)));
        }
      })
      .finally(() => {
        active.delete(run.id);
        setImmediate(kick);
      });
  }
}

export function park(
  run: RunRow,
  status: "waiting_approval" | "waiting" | "paused",
  reason: string,
  detail?: string,
) {
  tx(() => {
    exec(
      "UPDATE run SET status = ?, status_reason = ?, parked_at = ?, pause_requested = 0 WHERE id = ?",
      status,
      reason,
      now(),
      run.id,
    );
    emit(run.session_id, run.id, custom("run_parked", { status, reason, detail }));
    childNote(run, status);
  });
}

export function wake(runId: string) {
  tx(() => {
    const updated = exec(
      "UPDATE run SET status = 'running', status_reason = NULL, parked_at = NULL WHERE id = ? AND status IN ('waiting_approval','waiting','paused')",
      runId,
    );
    if (updated.changes) {
      const run = getRun(runId);
      emit(run.session_id, runId, custom("run_resumed", {}));
      childNote(run, "running");
    }
  });
  setImmediate(kick);
}

/** Shows a specialist's progress in the lead's conversation. */
export function childNote(run: RunRow, status: string, detail?: string) {
  if (!isChild(run)) return;
  const task = one<TaskRow & { name: string | null }>(
      "SELECT t.*, a.name FROM task t LEFT JOIN agent a ON a.id = t.agent_id WHERE child_run_id = ?",
      run.id,
    ),
    root = getRun(run.root_run_id);
  emit(
    root.session_id,
    root.id,
    custom("child_status", {
      task: task?.id,
      sessionId: run.session_id,
      agent: task?.name ?? "Worker",
      status,
      detail,
    }),
  );
}

function closeDangling(run: RunRow, why: string) {
  for (const step of all<Omit<ToolStep, "session_id">>(
    "SELECT * FROM step WHERE run_id = ? AND kind = 'tool' AND status IN ('ready','awaiting_approval','executing','uncertain')",
    run.id,
  )) {
    const mayHaveHappened = step.status === "executing" || step.status === "uncertain";
    exec(
      "UPDATE step SET status = ?, ended_at = ? WHERE id = ?",
      mayHaveHappened ? "uncertain" : "cancelled",
      now(),
      step.id,
    );
    toolMessage(
      run,
      step,
      mayHaveHappened
        ? `Interrupted: ${why}. It may or may not have happened.`
        : `Not done: ${why}.`,
      true,
    );
  }
  exec(
    "UPDATE approval SET status = 'cancelled' WHERE run_id = ? AND status IN ('pending','approved')",
    run.id,
  );
}

export function finish(
  run: RunRow,
  status: "completed" | "failed" | "cancelled",
  reason?: string,
  detail?: string,
  result?: Record<string, unknown> & { status: string },
) {
  tx(() => {
    if (status !== "completed" || result) closeDangling(run, detail ?? reason ?? "finished");
    // Messages nobody read are moved into the conversation, and you are told.
    const unread = status === "completed" ? 0 : takeInbox(run);
    if (!isChild(run))
      exec(
        "UPDATE run SET cancel_requested = 1 WHERE root_run_id = ? AND id <> ? AND ended_at IS NULL",
        run.id,
        run.id,
      );
    exec(
      "UPDATE run SET status = ?, status_reason = ?, ended_at = ? WHERE id = ?",
      status,
      reason ?? null,
      now(),
      run.id,
    );
    emit(
      run.session_id,
      run.id,
      status === "failed"
        ? { type: "RUN_ERROR", message: detail ?? reason ?? "failed" }
        : { type: "RUN_FINISHED", threadId: run.session_id, runId: run.id },
    );
    if (status === "cancelled")
      emit(run.session_id, run.id, custom("run_cancelled", { reason, unread }));
    if (isChild(run)) {
      const session = getSession(run.session_id),
        lastMessage = one<Pick<MessageRow, "parts_json">>(
          "SELECT parts_json FROM message WHERE run_id = ? AND role = 'assistant' ORDER BY seq DESC LIMIT 1",
          run.id,
        );
      const text = lastMessage
        ? (JSON.parse(lastMessage.parts_json) as Part[])
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n")
        : "";
      const outcome = result ?? {
        status: status === "completed" ? "complete" : "failed",
        summary: (text || detail || "No result").slice(0, 4000),
        evidence: [],
        open_questions: [],
      };
      exec(
        "UPDATE task SET result_json = ? WHERE child_run_id = ?",
        JSON.stringify({
          ...outcome,
          untrusted: !!session.untrusted,
          outside: !!session.outside,
          mail: !!session.mail,
          private: !!session.private,
        }),
        run.id,
      );
      childNote(run, outcome.status, detail);
    }
  });
  for (const child of all<RunRow>(
    "SELECT * FROM run WHERE root_run_id = ? AND id <> ? AND status NOT IN ('completed','failed','cancelled')",
    run.id,
    run.id,
  ))
    cancel(child.id);
  endFragment(run.session_id);
  if (status === "cancelled") void sandbox.destroy(run.session_id); // also ends a command that is still running
  if (isChild(run))
    void collect(run.parent_step_id!).catch((e) => console.error("collect failed", e));
  else void sandbox.destroy(run.session_id);
  setImmediate(kick);
}

export function takeInbox(run: RunRow): number {
  const unread = all<Pick<MessageRow, "id">>(
    "SELECT id FROM message WHERE session_id = ? AND seq IS NULL ORDER BY created_at, id",
    run.session_id,
  );
  for (const message of unread)
    exec(
      "UPDATE message SET seq = (SELECT COALESCE(MAX(seq),0)+1 FROM message WHERE session_id = ?), run_id = COALESCE(run_id, ?) WHERE id = ?",
      run.session_id,
      run.id,
      message.id,
    );
  return unread.length;
}

/** A main run pauses at a limit and can be extended. A specialist hands back what it has. */
export function limitReached(run: RunRow, reason: string, detail: string) {
  if (!isChild(run)) return park(run, "paused", reason, detail);
  const steps = all<Pick<StepRow, "tool" | "status">>(
    "SELECT tool, status FROM step WHERE run_id = ? AND kind = 'tool'",
    run.id,
  ).map((step) => `${step.tool}: ${step.status}`);
  const lastNotes = all<Pick<MessageRow, "parts_json">>(
    "SELECT parts_json FROM message WHERE run_id = ? AND role = 'assistant' ORDER BY seq DESC LIMIT 3",
    run.id,
  ).flatMap((message) =>
    (JSON.parse(message.parts_json) as Part[])
      .filter((part) => part.type === "text")
      .map((part) => part.text),
  );
  finish(run, "completed", reason, detail, {
    status: "partial",
    summary:
      `Stopped early: ${detail}.\nLast notes: ${lastNotes.join("\n") || "none"}\nSteps: ${steps.join(", ") || "none"}`.slice(
        0,
        4000,
      ),
    evidence: [],
    open_questions: [],
  });
}

export function cancel(runId: string) {
  const run = getRun(runId);
  if (!run || ["completed", "failed", "cancelled"].includes(run.status)) return;
  exec("UPDATE run SET cancel_requested = 1 WHERE id = ?", runId);
  const controller = active.get(runId);
  if (controller) controller.abort();
  else finish(run, "cancelled", "user", "stopped by the user");
}

export function pause(runId: string) {
  exec("UPDATE run SET pause_requested = 1 WHERE id = ? AND status = 'running'", runId);
}

/** Resuming after a limit grants one more allowance of the kind that ran out. */
export function resume(runId: string, addUsd?: number) {
  const run = getRun(runId);
  if (run?.status !== "paused") return false;
  const limits = config.limits,
    mode = run.mode;
  if (run.status_reason === "calls")
    exec(
      "UPDATE run SET call_limit = call_limit + ? WHERE id = ?",
      callAllowance(run.profile!, mode, isChild(run)),
      runId,
    );
  if (run.status_reason === "time")
    exec(
      "UPDATE run SET active_limit_ms = active_limit_ms + ? WHERE id = ?",
      limits.activeMs[mode],
      runId,
    );
  if (run.status_reason === "budget")
    exec(
      "UPDATE run SET budget_nano = budget_nano + ? WHERE id = ?",
      Math.round((addUsd ?? limits.runUsd) * 1e9),
      runId,
    );
  if (run.status_reason === "repeat" || run.status_reason === "no_progress")
    exec("UPDATE step SET progress = 1 WHERE run_id = ?", runId);
  wake(runId);
  return true;
}

/** Text typed in the app. This is the only origin that counts as the user's own words. */
export function postMessage(
  sessionId: string,
  clientId: string,
  text: string,
): { runId?: string; waiting?: string } {
  const result = tx(() => {
    const session = getSession(sessionId),
      duplicate = one<Pick<MessageRow, "run_id">>(
        "SELECT run_id FROM message WHERE session_id = ? AND client_id = ?",
        sessionId,
        clientId,
      );
    if (duplicate) return { runId: duplicate.run_id ?? undefined };
    const currentRun = one<RunRow>(
      "SELECT * FROM run WHERE session_id = ? AND status IN ('queued','running','waiting_approval','waiting','paused') ORDER BY created_at LIMIT 1",
      sessionId,
    );
    const parts: Part[] = [
        { type: "text", text },
        { type: "text", text: `[Sent ${new Date(now()).toISOString()}]` },
      ],
      id = addMessage(session, {
        role: "user",
        origin: "typed",
        actor: "owner",
        inbox: true,
        clientId,
        parts,
      });
    recordUrls(sessionId, urlsIn(text), true);
    emit(sessionId, null, custom("user_message", { id, text }));
    if (!currentRun) {
      const runId = createRun(session, { type: "message", key: "msg:" + id });
      exec("UPDATE message SET run_id = ? WHERE id = ?", runId, id);
      return { runId };
    }
    if (currentRun.status === "waiting" && currentRun.status_reason === "user_input") {
      const question = one<Omit<ToolStep, "session_id">>(
        "SELECT * FROM step WHERE run_id = ? AND status = 'executing' AND tool = 'ask_user'",
        currentRun.id,
      )!;
      exec(
        "UPDATE step SET status = 'succeeded', output_json = ?, progress = 1, ended_at = ? WHERE id = ?",
        JSON.stringify("answered"),
        now(),
        question.id,
      );
      toolMessage(currentRun, question, "The user replied; see their next message.");
      wake(currentRun.id);
    }
    return {
      runId: currentRun.id,
      waiting:
        ["waiting_approval", "paused"].includes(currentRun.status) ||
        currentRun.status_reason === "uncertain_effect"
          ? currentRun.status
          : undefined,
    };
  });
  setImmediate(kick);
  return result;
}
