import { useCallback, useEffect, useState } from "react";
export type Row = Record<string, any>;
export async function api<T = any>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const r = await fetch("/api/" + path, {
      method,
      headers: method === "POST" ? { "content-type": "application/json" } : {},
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
    }),
    j = await r.json().catch(() => ({ error: "No answer from the server" }));
  if (!r.ok) throw new Error(j.error);
  return j;
}
/** Makes hidden and direction-changing characters visible, so text cannot disguise itself. The invisible mark that colours an emoji is left alone. */
export const plain = (s: string) =>
  s.replace(
    /(?![\n\t])[\p{Cc}\p{Cf}\p{Co}\u034F\u115F\u1160\u17B4\u17B5\u3164\uFFA0\uFE00-\uFE0E\u{E0100}-\u{E01EF}]|(?<!\p{Extended_Pictographic})\uFE0F/gu,
    (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`,
  );
/** Loads a list and refreshes it every few seconds. */
export function usePoll<T>(path: string | null, every = 2000): [T | undefined, () => void, string] {
  const [state, set] = useState<{ path: string | null; data?: T; error: string }>({
    path,
    error: "",
  });
  const load = useCallback(() => {
    if (path)
      api<T>("GET", path).then(
        (data) => set({ path, data, error: "" }),
        (e) => set((s) => ({ ...s, error: e.message })),
      );
  }, [path]);
  useEffect(() => {
    load();
    const t = setInterval(load, every);
    return () => clearInterval(t);
  }, [load, every]);
  return [state.path === path ? state.data : undefined, load, state.error];
}
export type Item = {
  key: string;
  kind: "user" | "agent" | "tool" | "note" | "child";
  text: string;
  detail?: string;
  result?: string;
  status?: string;
  session?: string;
};
export type View = { seq: number; items: Item[]; live: string; status: string };
export const empty: View = { seq: 0, items: [], live: "", status: "" };
const PARKED: Record<string, string> = {
  approval: "Waiting for your approval",
  child_run: "Specialists are working",
  user_input: "Waiting for your answer",
  uncertain_effect: "Needs your answer: did this happen?",
  user: "Paused by you",
  budget: "Paused: spending limit reached",
  calls: "Paused: step limit reached",
  time: "Paused: time limit reached",
  repeat: "Paused: repeating itself",
  no_progress: "Paused: no progress",
  context: "Paused: this conversation is too long",
  model_error: "Paused: the model could not answer",
  too_long: "Paused: the answer was too long for one reply",
};
/** The page is built only from the saved log, so reconnecting always gives the same result. */
export function apply(v: View, seq: number, e: Row): View {
  if (seq <= v.seq) return v;
  const add = (i: Omit<Item, "key">, key = String(seq)): View => ({
      ...v,
      seq,
      items: [...v.items, { ...i, key }],
    }),
    next = { ...v, seq };
  switch (e.type) {
    case "RUN_STARTED":
      return { ...next, status: "Working" };
    case "RUN_FINISHED":
      return { ...next, status: "", live: "" };
    case "RUN_ERROR":
      return {
        ...add({ kind: "note", text: `This run failed: ${e.message}`, status: "bad" }),
        status: "",
        live: "",
      };
    case "TEXT_MESSAGE_CHUNK":
      return { ...add({ kind: "agent", text: e.delta }), live: "" };
    case "TOOL_CALL_CHUNK":
      return add(
        { kind: "tool", text: e.toolCallName, detail: e.delta, status: "working" },
        e.toolCallId,
      );
    case "TOOL_CALL_RESULT": {
      const items = v.items.map((i): Item =>
        i.key === e.toolCallId
          ? { ...i, result: e.content, status: e.isError ? "failed" : "done" }
          : i,
      );
      // Added here, not by the model, so it shows whatever the reply says.
      const practice =
        items.some((i) => i.key === e.toolCallId && i.text === "mail_send") &&
        String(e.content).includes("Practice only:");
      return {
        ...next,
        items: practice
          ? [
              ...items,
              {
                key: String(seq),
                kind: "note",
                text: "Practice only: this email was not delivered. Nobody received it",
                status: "warn",
              },
            ]
          : items,
      };
    }
    case "CUSTOM": {
      const x = e.value ?? {};
      switch (e.name) {
        case "user_message":
          return add({ kind: "user", text: x.text });
        case "question":
          return add({ kind: "agent", text: x.text });
        case "run_parked":
          return {
            ...(x.reason === "approval" || x.reason === "child_run" || x.reason === "user_input"
              ? next
              : add({
                  kind: "note",
                  text: `${PARKED[x.reason] ?? x.reason}${x.detail ? ` (${x.detail})` : ""}`,
                  status: "warn",
                })),
            status: PARKED[x.reason] ?? x.status,
          };
        case "run_resumed":
          return { ...next, status: "Working" };
        case "run_cancelled":
          return {
            ...add({
              kind: "note",
              text: x.unread
                ? "Stopped. Your last message was not answered; write again to continue"
                : "Stopped",
            }),
            status: "",
            live: "",
          };
        case "message_discarded":
          return { ...next, live: "" };
        case "memory_saved":
          return add({ kind: "note", text: `Remembered: ${x.text}` });
        case "memory_pending":
          return add({
            kind: "note",
            text: `Wants to remember: ${x.text}. Review it on the Memory page`,
            status: "warn",
          });
        case "skill_proposed":
          return add({
            kind: "note",
            text: `Proposed a skill: ${x.name}. Review it on the Skills page`,
            status: "warn",
          });
        case "mail_hidden":
          return add({
            kind: "note",
            text: `${x.n} security email${x.n === 1 ? "" : "s"} hidden, such as sign-in codes and password resets`,
            status: "warn",
          });
        case "labels":
          return add({
            kind: "note",
            text: x.mail
              ? "This conversation has now read your email, so web searches and opening addresses you did not type need your approval"
              : "This conversation has now read outside content, so sending and opening new addresses needs your approval",
          });
        case "child_status": {
          const old = v.items.find((i) => i.key === x.sessionId);
          return old
            ? { ...next, items: v.items.map((i) => (i === old ? { ...i, status: x.status } : i)) }
            : add(
                {
                  kind: "child",
                  text: x.agent,
                  detail: x.detail,
                  status: x.status,
                  session: x.sessionId,
                },
                x.sessionId,
              );
        }
      }
      return next;
    }
  }
  return next;
}
/** What the Approvals tab says about memories, which wait for you on their own tab. */
export const memoriesWaiting = (n: number) =>
  n
    ? `${n} new ${n === 1 ? "memory is" : "memories are"} waiting for your yes on the Memory tab.`
    : "";
/** The same for skills. Takes the list the Skills tab shows. */
export const skillsWaiting = (list: Row[]) => {
  const n = list.filter((s) => s.status === "proposed").length;
  return {
    n,
    says: n
      ? `${n} new ${n === 1 ? "skill is" : "skills are"} waiting for your yes on the Skills tab.`
      : "",
  };
};
/** "claude-sonnet-5-6" as people say it: "Sonnet 5.6". */
export const modelName = (id: string) =>
  id
    .replace(/^claude-/, "")
    .replace(/(\d)-(?=\d)/g, "$1.")
    .replace(/^gpt-/, "GPT-")
    .split(/-(?=[a-z\d])/)
    .map((w) => w.slice(0, 1).toUpperCase() + w.slice(1))
    .join(" ");
/** The line in the menu. It says no more than the server knows. */
export function modelLine(m: Row): string {
  if (m.how === "demo") return "Scripted demo, no real model";
  if (m.state === "problem")
    return (
      {
        signin: "Claude is not signed in",
        missing: "Claude Code not found",
        nokey: `No ${m.provider} key`,
        key: `${m.provider} key refused`,
        limit: m.how === "plan" ? "Claude plan limit reached" : `${m.provider} limit reached`,
        model: `${modelName(m.model)} not available`,
        unreachable: `${m.provider} did not answer`,
        setup: "The AI model is not set up",
      }[m.problem as string] ?? "The last model call failed"
    );
  const by = m.how === "plan" ? "Claude plan" : m.how === "key" ? "API key" : "this computer";
  return `${modelName(m.model)} · ${by}${m.state === "untested" ? ", not tested yet" : ""}`;
}
/** What the card says about it, and a command to run when one helps. */
export function modelNews(m: Row): { says: string; run?: string } {
  if (m.how === "demo") return { says: "Replies are scripted. Nothing is sent to an AI company." };
  if (m.state === "problem")
    switch (m.problem) {
      case "signin":
        return {
          says: "Your Claude Code sign-in has ended, or it uses an API key instead of your plan. Run this in a terminal and sign in with the account that has your plan. Tuftle does not need a restart.",
          run: "claude auth login",
        };
      case "setup":
        return {
          says: `models.json does not fully describe the profile "${m.profile}". Its name must be in the list below, and its model needs a price. Correct it, then restart Tuftle.`,
        };
      case "missing":
        return {
          says: "Your Claude plan is used through Claude Code, but Tuftle cannot find it on this computer. Install it, then restart Tuftle from a terminal where the claude command works.",
        };
      case "nokey":
        return {
          says: `Add a line that starts with ${m.keyName}= to the .env file in the app's folder, with your key after it. Then restart Tuftle.`,
        };
      case "key":
        return {
          says: `${m.provider} refused the key at the last call. Check ${m.keyName} in the .env file in the app's folder, then restart Tuftle.`,
        };
      case "limit":
        return {
          says:
            m.how === "plan"
              ? "Your plan's allowance was used up, or close to it, at the last call. Wait for it to reset, then check again."
              : `${m.provider} said a limit was reached at the last call: too many requests, or no credit left. Wait a little, or look at your account there.`,
        };
      case "model":
        return {
          says: `${m.provider} does not offer ${m.model} to this account. Choose another model in models.json, then restart Tuftle.`,
        };
      case "unreachable":
        return {
          says: `${m.provider} could not be reached, or was too busy, at the last call. This often passes by itself.`,
        };
      default:
        return { says: "The reason is in the conversation where it happened. Check again here." };
    }
  if (m.how === "plan")
    return {
      says:
        m.state === "untested"
          ? "Tuftle uses your Claude plan through Claude Code. No call has shown yet that it works."
          : "Tuftle uses your Claude plan through Claude Code, and you are signed in. No API key is used.",
    };
  if (m.how === "key")
    return {
      says:
        m.state === "untested"
          ? `A key for ${m.provider} is added, but no call has been made since Tuftle started. It could still be wrong or out of credit.`
          : `Your ${m.provider} API key works. ${m.provider} charges your account for each call.`,
    };
  return { says: "This model runs on this computer." };
}
/** Every provider in models.json, and whether it is ready to switch to. */
export const modelWays = (m: Row) =>
  (m.providers as Row[]).map((p) => ({
    profile: p.profile as string,
    name: p.name as string,
    model: modelName(p.model),
    status: [
      p.used && "in use",
      p.how === "plan"
        ? "uses your Claude Code sign-in, no key"
        : p.how === "key"
          ? p.key
            ? "key added"
            : `not set up, needs ${p.keyName}`
          : "no key needed",
    ]
      .filter(Boolean)
      .join(", "),
  }));
/** Where a memory came from. "external" means only that the chat had read email or outside content, not that the fact came from there. */
export function memoryFrom(m: Row): string {
  if (m.quote) return "suggested";
  if (m.origin !== "external")
    return (
      (
        {
          user_stated: "you said this",
          user_confirmed: "you approved this",
          agent_inferred: "the agent's guess",
        } as Record<string, string>
      )[m.origin] ?? m.origin
    );
  return m.status === "pending"
    ? "saved for your review because this chat had read email or outside content"
    : "you approved this, from a chat that had read email or outside content";
}
/** The page's side of the connection. "restart" means the saved log was changed, so read it again from the start, once. */
export class Reader {
  view: View = empty;
  #upTo = 0;
  take(seq: number, e: Row): "ok" | "restart" {
    if (e.name === "resync_required" && seq > this.#upTo && seq > this.view.seq) {
      const fresh = this.view.seq === 0;
      this.#upTo = seq;
      if (!fresh) {
        this.view = empty;
        return "restart";
      }
    }
    this.view = apply(this.view, seq, e);
    return "ok";
  }
}
