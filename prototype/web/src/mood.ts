import type { Row, View } from "./api.ts";
import type { Mood } from "./mascots.ts";
/** What the character shows. It only ever reflects the real state of the work, never a mood of its own. */
export function moodOf(v: View, info: Row | undefined, justFinished: boolean): Mood {
  const run = info?.run,
    last = v.items.at(-1);
  if (
    info?.approvals?.length ||
    info?.uncertain?.length ||
    run?.status === "waiting_approval" ||
    (run?.status === "waiting" && run.status_reason !== "child_run")
  )
    return "asking";
  if (run?.status === "paused") return run.status_reason === "user" ? "asleep" : "stuck";
  if (run?.status === "waiting") return "working";
  if (run)
    return v.items.some((i) => i.kind === "tool" && i.status === "working")
      ? "working"
      : "thinking";
  if (info?.session?.status === "closed") return "asleep";
  if (last?.kind === "note" && last.status === "bad") return "stuck";
  return justFinished ? "done" : "ready";
}
/** The same idea for one status word, for specialists and lists. */
export const moodOfStatus = (s?: string): Mood =>
  s === "completed" || s === "complete"
    ? "done"
    : s === "failed" || s === "partial" || s === "blocked"
      ? "stuck"
      : s === "cancelled" || s === "paused"
        ? "asleep"
        : s === "waiting_approval" || s === "waiting"
          ? "asking"
          : s === "queued"
            ? "ready"
            : "working";
