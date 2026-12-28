import { EventEmitter } from "node:events";
import { exec, insert, one, tx } from "./db.ts";
import { scrub } from "./secrets.ts";
import { now } from "./util.ts";
import type { SessionRow } from "./rows.ts";

/** AG-UI event names. Custom ones use type CUSTOM with a name. */
export type AgEvent = { type: string; [k: string]: unknown };
export const bus = new EventEmitter().setMaxListeners(0);

/** Save, number, then publish after the transaction commits. */
export function emit(sessionId: string, runId: string | null, payload: AgEvent) {
  const s = one<Pick<SessionRow, "workspace_id" | "last_seq" | "tenant_id">>(
      "SELECT workspace_id, last_seq, tenant_id FROM session WHERE id = ?",
      sessionId,
    )!,
    seq = s.last_seq + 1;
  tx(() => {
    exec("UPDATE session SET last_seq = ? WHERE id = ?", seq, sessionId);
    insert("event", {
      session_id: sessionId,
      seq,
      tenant_id: s.tenant_id,
      workspace_id: s.workspace_id,
      run_id: runId,
      payload_json: scrub(JSON.stringify(payload)),
      at: now(),
    });
  });
  // Listeners read the log themselves, so a wake-up is enough and a rolled-back event is never shown.
  queueMicrotask(() => bus.emit(sessionId));
}
export const custom = (name: string, value: unknown): AgEvent => ({ type: "CUSTOM", name, value });

/** Text being typed: shown live, never numbered or saved. */
export const live = new Map<string, { messageId: string; text: string }>();
export function fragment(sessionId: string, messageId: string, delta: string) {
  const c = live.get(sessionId);
  live.set(sessionId, { messageId, text: (c?.messageId === messageId ? c.text : "") + delta });
  bus.emit("live:" + sessionId, live.get(sessionId));
}
export function endFragment(sessionId: string) {
  if (live.delete(sessionId)) bus.emit("live:" + sessionId, null);
}
