// Saving what was said, by you, the agent and its tools.
import { exec, insert, one } from "../db.ts";
import { emit } from "../events.ts";
import { type Part } from "../models.ts";
import { hasSecret, scrub } from "../secrets.ts";
import { newId, now } from "../util.ts";
import { getSession } from "./state.ts";
import type { RunRow, SessionRow, ToolStep } from "../rows.ts";

export function addMessage(
  session: SessionRow,
  message: {
    role: "user" | "assistant" | "tool";
    origin: string;
    parts: Part[];
    run?: string;
    step?: string;
    raw?: unknown;
    inbox?: boolean;
    clientId?: string;
    actor?: string;
  },
): string {
  const id = newId(),
    seq = message.inbox
      ? null
      : one<{ n: number }>(
          "SELECT COALESCE(MAX(seq),0)+1 n FROM message WHERE session_id = ?",
          session.id,
        )!.n;
  insert("message", {
    id,
    workspace_id: session.workspace_id,
    session_id: session.id,
    client_id: message.clientId ?? null,
    seq,
    run_id: message.run ?? null,
    step_id: message.step ?? null,
    role: message.role,
    origin: message.origin,
    actor_id: message.actor ?? null,
    parts_json: scrub(JSON.stringify(message.parts)),
    raw_json:
      message.raw && !hasSecret(JSON.stringify(message.raw)) ? JSON.stringify(message.raw) : null,
    created_at: now(),
  });
  return id;
}

export function toolMessage(
  run: RunRow,
  step: Pick<ToolStep, "id" | "tool" | "tool_call_id">,
  output: string,
  isError = false,
) {
  addMessage(getSession(run.session_id), {
    role: "tool",
    origin: "tool",
    run: run.id,
    step: step.id,
    parts: [{ type: "toolResult", id: step.tool_call_id, name: step.tool, output, isError }],
  });
  emit(run.session_id, run.id, {
    type: "TOOL_CALL_RESULT",
    messageId: step.id,
    toolCallId: step.tool_call_id,
    content: output.slice(0, 4000),
    ...(isError && { isError }),
  });
}

export function recordUrls(sessionId: string, urls: string[], typed = false) {
  for (const url of urls)
    try {
      const parsed = new URL(url);
      parsed.hash = "";
      if (!hasSecret(parsed.href))
        exec(
          "INSERT INTO session_url (session_id, url, typed) VALUES (?,?,?) ON CONFLICT DO UPDATE SET typed = MAX(typed, excluded.typed)",
          sessionId,
          parsed.href,
          Number(typed),
        );
    } catch {
      /* not a URL */
    }
}
