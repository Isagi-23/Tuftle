// What the parts of the loop share while the program runs: which runs are active, and which workspaces are stopped.
import { one } from "../db.ts";
import type { RunRow, SessionRow } from "../rows.ts";

export const active = new Map<string, AbortController>(),
  stopped = new Set<string>(); // stopped: workspaces that are being cleaned by "forget"

export const getRun = (id: string) => one<RunRow>("SELECT * FROM run WHERE id = ?", id)!,
  getSession = (id: string) => one<SessionRow>("SELECT * FROM session WHERE id = ?", id)!;

export const isChild = (run: RunRow) => run.id !== run.root_run_id;

export let closing = false;

/** Called once, when the program stops. */
export function startClosing() {
  closing = true;
}
