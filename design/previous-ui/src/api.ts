import { useCallback, useEffect, useState } from "react";
export type Row = Record<string, any>;
export async function api<T = any>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const r = await fetch("/api/" + path, { method, headers: method === "POST" ? { "content-type": "application/json" } : {}, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined }), j = await r.json().catch(() => ({ error: "No answer from the server" }));
  if (!r.ok) throw new Error(j.error); return j;
}
/** Loads a list and refreshes it every few seconds. */
export function usePoll<T>(path: string | null, every = 2000): [T | undefined, () => void, string] {
  const [state, set] = useState<{ path: string | null; data?: T; error: string }>({ path, error: "" });
  const load = useCallback(() => { if (path) api<T>("GET", path).then((data) => set({ path, data, error: "" }), (e) => set((s) => ({ ...s, error: e.message }))); }, [path]);
  useEffect(() => { load(); const t = setInterval(load, every); return () => clearInterval(t); }, [load, every]);
  return [state.path === path ? state.data : undefined, load, state.error];
}
export type Item = { key: string; kind: "user" | "agent" | "tool" | "note" | "child"; text: string; detail?: string; result?: string; status?: string; session?: string };
export type View = { seq: number; items: Item[]; live: string; status: string };
export const empty: View = { seq: 0, items: [], live: "", status: "" };
const PARKED: Record<string, string> = { approval: "Waiting for your approval", child_run: "Specialists are working", user_input: "Waiting for your answer", uncertain_effect: "Needs your answer: did this happen?", user: "Paused by you", budget: "Paused: spending limit reached", calls: "Paused: step limit reached", time: "Paused: time limit reached", repeat: "Paused: repeating itself", no_progress: "Paused: no progress", context: "Paused: this conversation is too long", model_error: "Paused: the model could not answer" };
/** The page is built only from the saved log, so reconnecting always gives the same result. */
export function apply(v: View, seq: number, e: Row): View {
  if (seq <= v.seq) return v; const add = (i: Omit<Item, "key">, key = String(seq)): View => ({ ...v, seq, items: [...v.items, { ...i, key }] }), next = { ...v, seq };
  switch (e.type) {
    case "RUN_STARTED": return { ...next, status: "Working" };
    case "RUN_FINISHED": return { ...next, status: "", live: "" };
    case "RUN_ERROR": return { ...add({ kind: "note", text: `This run failed: ${e.message}`, status: "bad" }), status: "", live: "" };
    case "TEXT_MESSAGE_CHUNK": return { ...add({ kind: "agent", text: e.delta }), live: "" };
    case "TOOL_CALL_CHUNK": return add({ kind: "tool", text: e.toolCallName, detail: e.delta, status: "working" }, e.toolCallId);
    case "TOOL_CALL_RESULT": return { ...next, items: v.items.map((i) => (i.key === e.toolCallId ? { ...i, result: e.content, status: e.isError ? "failed" : "done" } : i)) };
    case "CUSTOM": { const x = e.value ?? {}; switch (e.name) {
      case "user_message": return add({ kind: "user", text: x.text });
      case "question": return add({ kind: "agent", text: x.text });
      case "run_parked": return { ...(x.reason === "approval" || x.reason === "child_run" || x.reason === "user_input" ? next : add({ kind: "note", text: `${PARKED[x.reason] ?? x.reason}${x.detail ? ` (${x.detail})` : ""}`, status: "warn" })), status: PARKED[x.reason] ?? x.status };
      case "run_resumed": return { ...next, status: "Working" };
      case "run_cancelled": return { ...add({ kind: "note", text: x.unread ? "Stopped. Your last message was not answered; write again to continue" : "Stopped" }), status: "", live: "" };
      case "message_discarded": return { ...next, live: "" };
      case "memory_saved": return add({ kind: "note", text: `Remembered: ${x.text}` });
      case "memory_pending": return add({ kind: "note", text: `Wants to remember: ${x.text}. Review it on the Memory page`, status: "warn" });
      case "skill_proposed": return add({ kind: "note", text: `Proposed a skill: ${x.name}. Review it on the Skills page`, status: "warn" });
      case "labels": return add({ kind: "note", text: "This conversation has now read outside content, so sending and opening new addresses needs your approval" });
      case "child_status": { const old = v.items.find((i) => i.key === x.sessionId); return old ? { ...next, items: v.items.map((i) => (i === old ? { ...i, status: x.status } : i)) } : add({ kind: "child", text: x.agent, detail: x.detail, status: x.status, session: x.sessionId }, x.sessionId); }
    } return next; }
  } return next;
}
/** The page's side of the connection. "restart" means the saved log was changed, so read it again from the start, once. */
export class Reader {
  view: View = empty; #upTo = 0;
  take(seq: number, e: Row): "ok" | "restart" {
    if (e.name === "resync_required" && seq > this.#upTo && seq > this.view.seq) { const fresh = this.view.seq === 0; this.#upTo = seq; if (!fresh) { this.view = empty; return "restart"; } }
    this.view = apply(this.view, seq, e); return "ok";
  }
}
