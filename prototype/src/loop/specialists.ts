// Giving parts of a job to specialists and collecting their results.
import { config } from "../config.ts";
import { all, insert, one, tx } from "../db.ts";
import { locate, shared } from "../files.ts";
import { sandbox } from "../sandbox.ts";
import { toolsFor } from "../tools.ts";
import { crashPoint, newId, now, urlsIn } from "../util.ts";
import { markMail, markUntrusted } from "./labels.ts";
import { addMessage, recordUrls } from "./messages.ts";
import { childNote, createRun, kick, park, wake } from "./runs.ts";
import { closing, getRun, getSession, stopped } from "./state.ts";
import { save } from "./tool-step.ts";
import type {
  AgentRow,
  RunRow,
  SessionRow,
  SessionUrlRow,
  StepRow,
  TaskRow,
  ToolStep,
} from "../rows.ts";

export function startTasks(run: RunRow, session: SessionRow, step: ToolStep, list: any[]): boolean {
  const used = one<{ n: number }>("SELECT COUNT(*) n FROM task WHERE parent_run_id = ?", run.id)!.n,
    limits = config.limits;
  let problem =
    used + list.length > limits.delegatesPerRun
      ? `Only ${limits.delegatesPerRun} delegated tasks are allowed per run; ${used} already used.`
      : "";
  const agents = list.map((task) =>
    task.agent
      ? one<AgentRow>(
          "SELECT * FROM agent WHERE workspace_id = ? AND role = 'worker' AND lower(name) = lower(?)",
          session.workspace_id,
          task.agent,
        )
      : null,
  );
  list.forEach((task, i) => {
    if (task.agent && !agents[i]) problem ||= `There is no specialist called ${task.agent}.`;
    if (task.public_only && task.inputs.length)
      problem ||= "A public-only task cannot be given files.";
    for (const path of task.inputs)
      if (!locate(path).shared || !shared.exists(session.workspace_id, locate(path).rel))
        problem ||= `No shared file at ${path}.`;
  });
  if (problem) {
    save(run, step, { output: problem, isError: true });
    return true;
  }
  const parent = run.granted_json ? (JSON.parse(run.granted_json) as string[]) : null,
    share = Math.floor((run.budget_nano * limits.delegateShare) / Math.max(2, list.length));
  tx(() => {
    list.forEach((task, i) => {
      const ownTools = agents[i]?.tools_json
        ? (JSON.parse(agents[i]!.tools_json) as string[])
        : null;
      const granted = toolsFor(task.public_only ? "public" : "delegate").filter(
        (name) =>
          name === "finish_task" ||
          ((!parent || parent.includes(name)) &&
            (!ownTools || ownTools.includes(name)) &&
            (!task.tools || task.tools.includes(name))),
      );
      const childSessionId = newId();
      insert("session", {
        id: childSessionId,
        workspace_id: session.workspace_id,
        agent_id: agents[i]?.id ?? null,
        title: task.goal.slice(0, 80),
        kind: "task",
        parent_session_id: session.id,
        public_only: task.public_only,
        private: Number(!task.public_only),
        untrusted: session.untrusted,
        outside: session.outside,
        mail: task.public_only ? 0 : session.mail,
        created_at: now(),
      });
      const childSession = getSession(childSessionId),
        text = [
          `Goal: ${task.goal}`,
          task.context && `Context: ${task.context}`,
          task.constraints.length && `Constraints:\n- ${task.constraints.join("\n- ")}`,
          `The lead will check:\n- ${task.acceptance.join("\n- ")}`,
          task.inputs.length && `Files: ${task.inputs.join(", ")}`,
        ]
          .filter(Boolean)
          .join("\n\n");
      addMessage(childSession, { role: "user", origin: "agent", parts: [{ type: "text", text }] });
      if (task.public_only) recordUrls(childSessionId, urlsIn(text));
      const childRunId = createRun(childSession, {
        type: "delegate",
        key: `task:${step.id}:${i}`,
        root: run,
        parentStep: step.id,
        granted,
        budget: share,
      });
      insert("task", {
        id: newId(),
        workspace_id: session.workspace_id,
        parent_run_id: run.id,
        parent_step_id: step.id,
        task_index: i,
        child_session_id: childSessionId,
        child_run_id: childRunId,
        agent_id: agents[i]?.id ?? null,
        public_only: task.public_only,
        contract_json: JSON.stringify(task),
      });
      childNote(getRun(childRunId), "queued", task.goal.slice(0, 120));
    });
    park(run, "waiting", "child_run");
  });
  crashPoint("after_tasks", "delegate");
  setImmediate(kick);
  return false;
}

/** When every specialist has finished, give the lead one combined result. Safe to call again. */
export const collecting = new Map<string, string>(); // step to workspace

export async function collect(stepId: string) {
  if (
    closing ||
    collecting.has(stepId) ||
    stopped.has(
      one<Pick<StepRow, "workspace_id">>("SELECT workspace_id FROM step WHERE id = ?", stepId)
        ?.workspace_id as string,
    )
  )
    return;
  const list = all<TaskRow & { name: string | null }>(
    "SELECT t.*, a.name FROM task t LEFT JOIN agent a ON a.id = t.agent_id WHERE parent_step_id = ? ORDER BY task_index",
    stepId,
  );
  if (!list.length || list.some((task) => !task.result_json)) return;
  collecting.set(stepId, list[0]!.workspace_id);
  try {
    const step = one<ToolStep>(
      "SELECT step.*, run.session_id FROM step JOIN run ON run.id = step.run_id WHERE step.id = ?",
      stepId,
    )!;
    if (step.status !== "executing") return;
    const run = getRun(step.run_id),
      results = [],
      urls: string[] = [];
    const anyHas = (flag: string) => list.some((task) => JSON.parse(task.result_json!)[flag]),
      untrusted = anyHas("outside");
    if (anyHas("mail")) markMail(getSession(step.session_id), run.id);
    if (anyHas("untrusted"))
      markUntrusted(getSession(step.session_id), run.id, untrusted ? "outside" : "mailbox"); // before any file is copied
    // Numbered across the whole conversation, so a later round never overwrites an earlier one.
    const before = one<{ n: number }>(
      "SELECT COUNT(*) n FROM task t JOIN run r ON r.id = t.parent_run_id WHERE r.session_id = ? AND t.rowid < (SELECT MIN(rowid) FROM task WHERE parent_step_id = ?)",
      step.session_id,
      stepId,
    )!.n;
    for (const task of list) {
      const result = JSON.parse(task.result_json!);
      const files = await sandbox
        .copyResults(
          task.workspace_id,
          task.child_session_id,
          step.session_id,
          `task-${before + task.task_index + 1}`,
        )
        .catch((e) => [`(could not be copied: ${e.message})`]);
      await sandbox.destroy(task.child_session_id);
      urls.push(
        ...all<Pick<SessionUrlRow, "url">>(
          "SELECT url FROM session_url WHERE session_id = ?",
          task.child_session_id,
        ).map((row) => row.url),
      ); // recorded by the host, not taken from the summary
      results.push({
        specialist: task.name ?? "Worker",
        goal: JSON.parse(task.contract_json).goal,
        status: result.status,
        summary: result.summary,
        evidence: result.evidence,
        open_questions: result.open_questions,
        files,
      });
    }
    if (closing || getRun(run.id).status !== "waiting" || stopped.has(run.workspace_id)) return; // "forget" collects again afterwards
    save(run, step, { output: JSON.stringify(results, null, 1), untrusted, urls });
    wake(run.id);
  } finally {
    collecting.delete(stepId);
  }
}

export const collectAll = (workspaceId?: string) => {
  for (const step of all<Pick<StepRow, "id">>(
    "SELECT step.id FROM step JOIN run ON run.id = step.run_id WHERE run.status = 'waiting' AND run.status_reason = 'child_run' AND step.tool = 'delegate' AND step.status = 'executing' AND run.workspace_id = COALESCE(?, run.workspace_id)",
    workspaceId ?? null,
  ))
    void collect(step.id).catch((e) => console.error("collect failed", e));
};
