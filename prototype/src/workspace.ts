import { config } from "./config.ts";
import { insert, one, tx } from "./db.ts";
import { newId, now } from "./util.ts";
import type { AgentRow, SessionRow } from "./rows.ts";
export function createWorkspace(name: string): string {
  const id = newId();
  tx(() => {
    insert("workspace", { id, name: name.trim().slice(0, 80) || "Untitled", created_at: now() });
    const agent = (n: string, role: string, instructions: string, tools: string[] | null) =>
      insert("agent", {
        id: newId(),
        workspace_id: id,
        name: n,
        role,
        instructions,
        tools_json: tools && JSON.stringify(tools),
      });
    agent(
      "Lead",
      "lead",
      "You talk with the user, do the work yourself when it is simple, and are responsible for every final answer.",
      null,
    );
    agent(
      "Researcher",
      "worker",
      "You find facts on public web pages, compare sources, and give the address behind every claim.",
      ["web_search", "web_fetch", "fs_read", "fs_write", "memory_search"],
    );
    agent(
      "Analyst",
      "worker",
      "You work with files and numbers. Calculate with code, never by guessing, and say what was missing.",
      [
        "fs_list",
        "fs_read",
        "fs_write",
        "fs_edit",
        "shell_exec",
        "memory_search",
        ...(config.evalTools ? ["broken_tool"] : []),
      ],
    );
  });
  return id;
}
export function createSession(
  ws: string,
  o: { title?: string; agentId?: string; kind?: SessionRow["kind"]; untrusted?: boolean } = {},
): string {
  const id = newId(),
    agent =
      o.agentId ??
      one<Pick<AgentRow, "id">>(
        "SELECT id FROM agent WHERE workspace_id = ? AND role = 'lead'",
        ws,
      )!.id;
  insert("session", {
    id,
    workspace_id: ws,
    agent_id: agent,
    title: o.title?.slice(0, 120) || "New conversation",
    kind: o.kind ?? "chat",
    untrusted: !!o.untrusted,
    outside: !!o.untrusted,
    created_at: now(),
  });
  return id;
}
