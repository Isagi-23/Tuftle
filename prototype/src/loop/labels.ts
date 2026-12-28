// Marks a conversation that has read outside content or your email. The gate asks more often after that.
import { exec, tx } from "../db.ts";
import { custom, emit } from "../events.ts";
import type { SessionRow } from "../rows.ts";

/** "mailbox" is your own email: written by others, but not a page or file from outside. */
export function markUntrusted(
  session: SessionRow,
  runId: string,
  from: "outside" | "mailbox" = "outside",
) {
  const first = !session.untrusted,
    fromOutside = from === "outside" && !session.outside;
  if (!first && !fromOutside) return;
  session.untrusted = 1;
  if (fromOutside) session.outside = 1;
  tx(() => {
    exec("UPDATE session SET untrusted = 1, outside = ? WHERE id = ?", session.outside, session.id);
    if (fromOutside) emit(session.id, runId, custom("labels", { untrusted: true }));
  });
}

export function markMail(session: SessionRow, runId: string) {
  if (session.mail) return;
  session.mail = 1;
  tx(() => {
    exec("UPDATE session SET mail = 1 WHERE id = ?", session.id);
    emit(session.id, runId, custom("labels", { mail: true }));
  });
}
