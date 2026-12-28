// Forgetting, deleting, recovering after a restart, housekeeping and stopping.
import { config } from "../config.ts";
import { all, exec, tx } from "../db.ts";
import { custom, emit } from "../events.ts";
import * as gmail from "../gmail.ts";
import * as memory from "../memory.ts";
import { settleOrphans } from "../models.ts";
import { finishRemoving, remove } from "../remove.ts";
import { sandbox } from "../sandbox.ts";
import { now, sleep } from "../util.ts";
import { cancel, kick, wake } from "./runs.ts";
import { collectAll, collecting } from "./specialists.ts";
import { active, getRun, startClosing, stopped } from "./state.ts";
import type { ApprovalRow, RunRow } from "../rows.ts";

/** Stops all work in a workspace, changes its records, then lets work go on. */
async function quietly<T>(workspaceId: string, change: () => T | Promise<T>): Promise<T> {
  stopped.add(workspaceId);
  const busy = () =>
    [...collecting.values()].includes(workspaceId) ||
    all<Pick<RunRow, "id">>("SELECT id FROM run WHERE workspace_id = ?", workspaceId).some((run) =>
      active.has(run.id),
    );
  try {
    for (const run of all<Pick<RunRow, "id">>(
      "SELECT id FROM run WHERE workspace_id = ?",
      workspaceId,
    ))
      active.get(run.id)?.abort();
    for (let i = 0; i < 1500 && busy(); i++) await sleep(100);
    if (busy()) throw new Error("Work is still running. Stop it and try again.");
    return await change();
  } finally {
    stopped.delete(workspaceId);
    collectAll(workspaceId);
    setImmediate(kick);
  }
}

const wakeAll = (runIds: string[]) => {
  for (const runId of runIds) if (getRun(runId).status === "waiting_approval") wake(runId);
}; // only runs whose request this deletion cancelled

export const forgetSafely = (workspaceId: string, id: string, terms: string[], redact: boolean) =>
  quietly(workspaceId, () => {
    const forgotten = memory.forget(workspaceId, id, terms, redact);
    if (!forgotten) return null;
    const { runs, ...receipt } = forgotten;
    wakeAll(runs);
    return receipt;
  });

export const clearMail = (workspaceId: string) =>
  quietly(workspaceId, () => {
    const { emails, runs } = gmail.clear(workspaceId);
    wakeAll(runs);
    return { emails };
  });

export const removeSafely = (workspaceId: string) =>
  quietly(workspaceId, () => remove(workspaceId));

export async function recover() {
  await sandbox.destroyAll(); // nothing from before the crash may still be running
  await finishRemoving();
  const interrupted = settleOrphans();
  if (interrupted)
    console.log(`Recovered ${interrupted} interrupted model call(s); their cost is estimated.`);
  for (const run of all<RunRow>("SELECT * FROM run WHERE status = 'running'"))
    emit(run.session_id, run.id, custom("message_discarded", { reason: "restart" }));
  for (const runId of memory.finishForgetting())
    if (getRun(runId).status === "waiting_approval") wake(runId);
  // A stop that was interrupted is completed.
  for (const run of all<Pick<RunRow, "id">>(
    "SELECT r.id FROM run r JOIN run root ON root.id = r.root_run_id WHERE r.ended_at IS NULL AND (root.ended_at IS NOT NULL OR (r.cancel_requested = 1 AND r.status NOT IN ('queued','running')))",
  ))
    cancel(run.id);
  collectAll();
  kick();
}

/** Housekeeping on the clock: expired approvals and runs left paused too long. */
export function expire() {
  for (const approval of all<ApprovalRow>(
    "SELECT * FROM approval WHERE status IN ('pending','approved') AND expires_at <= ?",
    now(),
  )) {
    tx(() => {
      exec("UPDATE approval SET status = 'expired' WHERE id = ?", approval.id);
      emit(
        approval.session_id,
        approval.run_id,
        custom("approval_closed", { id: approval.id, status: "expired" }),
      );
    });
    wake(approval.run_id);
  }
  for (const run of all<Pick<RunRow, "id">>(
    "SELECT id FROM run WHERE status = 'paused' AND parked_at <= ?",
    now() - config.limits.pausedMs,
  ))
    cancel(run.id);
}

export async function shutdown() {
  startClosing();
  for (const controller of active.values()) controller.abort();
  for (let i = 0; i < 50 && active.size; i++) await sleep(50);
  await sandbox.destroyAll();
}
