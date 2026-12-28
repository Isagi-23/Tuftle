// Small pieces that several pages share: titles, empty pages, dates, amounts, and text made safe to show.
import { type ReactNode, useCallback, useState } from "react";
import { Pal } from "./look.tsx";
import { type Mood } from "./mascots.ts";

export const NAMES: Record<string, string> = {
  fs_list: "List files",
  fs_read: "Read a file",
  fs_write: "Write a file",
  fs_edit: "Edit a file",
  fs_delete: "Delete a file",
  shell_exec: "Run a command",
  web_fetch: "Open a page",
  web_search: "Search the web",
  memory_search: "Search memory",
  memory_propose: "Save a memory",
  skill_load: "Load a skill",
  skill_propose: "Propose a skill",
  delegate: "Brief specialists",
  finish_task: "Hand back the result",
  ask_user: "Ask you",
  mail_send: "Send an email",
  gmail_search: "Search your email",
  gmail_read: "Open an email",
};

/** Makes hidden and direction-changing characters visible, so text cannot disguise itself. */
export const plain = (s: string) =>
  s.replace(
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,
    (c) => `[U+${c.charCodeAt(0).toString(16).toUpperCase()}]`,
  );

export const show = (v: unknown) =>
  plain(
    typeof v === "string"
      ? v
      : Array.isArray(v) && v.every((x) => typeof x === "string")
        ? v.join(", ")
        : JSON.stringify(v, null, 2),
  );

export const when = (t: number) =>
  new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;

export const Empty = ({ children, mood = "ready" }: { children: ReactNode; mood?: Mood }) => (
  <div className="empty">
    <Pal mood={mood} />
    <p>{children}</p>
  </div>
);

export const Title = ({ children, sub }: { children: ReactNode; sub: string }) => (
  <div>
    <h2>{children}</h2>
    <p className="soft">{sub}</p>
  </div>
);

export function useAct() {
  const [error, set] = useState("");
  const act = useCallback(async (f: () => Promise<unknown>) => {
    set("");
    try {
      await f();
      return true;
    } catch (e: any) {
      set(e.message);
      return false;
    }
  }, []);
  return {
    act,
    error: error && (
      <p className="error" role="alert">
        {error}
      </p>
    ),
  };
}
