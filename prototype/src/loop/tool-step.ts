// One action: checked by the gate, approved if needed, run once, and saved.
import { config } from "../config.ts";
import { exec, one, tx } from "../db.ts";
import { custom, emit } from "../events.ts";
import {
  approvalState,
  audit,
  consume,
  decide,
  prepare,
  requestApproval,
  type Prepared,
} from "../gate.ts";
import * as memory from "../memory.ts";
import { scrub } from "../secrets.ts";
import { tools, touchesShared, type Ctx, type Result } from "../tools.ts";
import { crashPoint, now } from "../util.ts";
import { markMail, markUntrusted } from "./labels.ts";
import { recordUrls, toolMessage } from "./messages.ts";
import { finish, park, wake } from "./runs.ts";
import { collect, startTasks } from "./specialists.ts";
import { closing, getRun, getSession } from "./state.ts";
import type { RunRow, SessionRow, StepRow, ToolStep } from "../rows.ts";

/** Saves the result, message, labels, addresses and audit row together. */
export function save(run: RunRow, step: ToolStep, result: Result) {
  let output = scrub(result.output);
  const maxChars = config.limits.inlineChars;
  if (output.length > maxChars) {
    memory.saveOutput(run.workspace_id, step.id, output);
    output = `${output.slice(0, maxChars * 0.6)}\n[… ${output.length} characters in total; read the rest with fs_read, path "output/${step.id}" …]\n${output.slice(-maxChars * 0.25)}`;
  }
  tx(() => {
    const isNew = !one(
      "SELECT 1 FROM step WHERE run_id = ? AND tool = ? AND output_json = ? AND status IN ('succeeded','failed')",
      run.id,
      step.tool,
      JSON.stringify(output),
    );
    exec(
      "UPDATE step SET status = ?, output_json = ?, progress = ?, ended_at = ? WHERE id = ?",
      result.isError ? "failed" : "succeeded",
      JSON.stringify(output),
      Number(isNew && !result.isError),
      now(),
      step.id,
    );
    if (result.untrusted) markUntrusted(getSession(run.session_id), run.id);
    if (result.urls) recordUrls(run.session_id, result.urls);
    toolMessage(run, step, output, result.isError);
    audit("outcome", getSession(run.session_id), step, step.tool, {
      outcome: result.isError ? "error" : "ok",
    });
  });
}

function refuse(run: RunRow, step: ToolStep, why: string) {
  tx(() => {
    exec(
      "UPDATE step SET status = 'denied', output_json = ?, ended_at = ? WHERE id = ?",
      JSON.stringify(why),
      now(),
      step.id,
    );
    toolMessage(run, step, why, true);
    audit("denied", getSession(run.session_id), step, step.tool);
  });
}

export async function toolStep(
  run: RunRow,
  session: SessionRow,
  step: ToolStep,
  controller: AbortController,
): Promise<boolean> {
  const tool = tools.get(step.tool),
    parsed = tool?.schema.safeParse(JSON.parse(step.input_json)),
    args = parsed?.data as any,
    context: Ctx = { session, run, step, key: step.id, signal: controller.signal };
  if (tool && !parsed!.success) {
    save(run, step, {
      output: `Invalid input: ${parsed!.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}`,
      isError: true,
    });
    return true;
  }

  if (
    step.status === "ready" &&
    step.policy_json &&
    JSON.parse(step.policy_json).rule === "secret-in-arguments"
  ) {
    refuse(run, step, "Not allowed: the request contained a stored credential");
    return true;
  }
  if (step.status === "uncertain") {
    park(run, "waiting", "uncertain_effect", `Did this happen? ${tool?.title}`);
    return false;
  }
  if (step.status === "executing") {
    // the process died here last time
    const runAgain = () => {
      exec("UPDATE step SET status = 'ready' WHERE id = ?", step.id);
      return true;
    }; // goes through the gate again
    switch (tool!.meta.recovery) {
      case "rerun":
      case "same_key":
        return runAgain();
      case "delegate":
        if (
          step.tool === "delegate" &&
          one("SELECT 1 FROM task WHERE parent_step_id = ?", step.id)
        ) {
          park(run, "waiting", "child_run");
          void collect(step.id);
          return false;
        }
        return runAgain();
      case "tell_model":
        save(run, step, {
          output:
            "The system restarted while this was running. It may have partly finished. Check before repeating it.",
          isError: true,
        });
        return true;
      case "reconcile": {
        const answer = await tool!.reconcile!(args, context);
        if (answer === "done") {
          save(run, step, {
            output: ["This was completed before a restart; checked with the service.", tool!.caveat]
              .filter(Boolean)
              .join(" "),
          });
          return true;
        }
        if (answer === "not_done") return runAgain();
      }
    }
    exec("UPDATE step SET status = 'uncertain' WHERE id = ?", step.id);
    return true;
  }

  let verdict;
  try {
    verdict = decide(session, run, tool, args);
    if (verdict.result !== "deny" && session.public_only && touchesShared(step.tool, args))
      verdict = {
        result: "deny" as const,
        rule: "public-only-files",
        reason: "This specialist works only with public information",
      };
  } catch (e: any) {
    save(run, step, { output: e.message, isError: true });
    return true;
  }
  exec("UPDATE step SET policy_json = ? WHERE id = ?", JSON.stringify(verdict), step.id);
  if (verdict.result === "deny") {
    refuse(run, step, `Not allowed: ${verdict.reason}`);
    return true;
  }
  let prepared: Prepared;
  try {
    prepared = await prepare(session, step, tool!, args);
  } catch (e: any) {
    save(run, step, { output: e.message, isError: true });
    return true;
  }
  if (verdict.result === "ask") {
    const approval = approvalState(step, prepared);
    if (approval === "denied") {
      refuse(
        run,
        step,
        "The user did not approve this. Do not try another way; tell them it was not done.",
      );
      return true;
    }
    if (getRun(run.id).cancel_requested) return true; // stopped while the request was being prepared
    if (approval !== "go") {
      tx(() => {
        if (approval === "none")
          requestApproval(session, run, step, tool!, args, prepared, verdict);
        exec("UPDATE step SET status = 'awaiting_approval' WHERE id = ?", step.id);
        audit("decision", session, step, step.tool, {
          args,
          targets: prepared.targets,
          decision: verdict,
        });
        park(run, "waiting_approval", "approval");
      });
      crashPoint("waiting_approval", step.tool);
      return false;
    }
  }
  if (step.tool === "finish_task") {
    tx(() => {
      exec("UPDATE step SET status = 'succeeded', ended_at = ? WHERE id = ?", now(), step.id);
      toolMessage(run, step, "Handed back.");
      finish(run, "completed", undefined, undefined, args);
    });
    return false;
  }
  // Save before acting: approval used, audit written and step started, all or nothing.
  const started = tx(() => {
    const current = one<Pick<StepRow, "input_json">>(
      "SELECT input_json FROM step WHERE id = ?",
      step.id,
    )!;
    if (current.input_json !== step.input_json || getRun(run.id).cancel_requested) return false; // changed or stopped since we checked it
    if (verdict.result === "ask") consume(step);
    audit("intent", session, step, step.tool, {
      args,
      targets: prepared.targets,
      decision: verdict,
    });
    const mail = tool!.mail?.(args, session);
    if (mail) markMail(session, run.id);
    if (tool!.taints?.(args, session))
      markUntrusted(session, run.id, mail === "mailbox" ? mail : "outside");
    exec(
      "UPDATE step SET status = 'executing', attempts = attempts + 1, started_at = ? WHERE id = ?",
      now(),
      step.id,
    );
    return true;
  });
  if (!started) return true;
  if (step.tool === "ask_user") {
    tx(() => {
      emit(session.id, run.id, custom("question", { text: args.question }));
      park(run, "waiting", "user_input", args.question);
    });
    return false;
  }
  if (step.tool === "delegate") return startTasks(run, session, step, args.tasks);
  crashPoint("before_effect", step.tool);
  let result: Result;
  try {
    result = await tool!.run(args, context);
  } catch (e: any) {
    result = { output: e.message ?? String(e), isError: true };
  }
  crashPoint("after_effect", step.tool);
  if (closing) return false; // leave the step as it was; recovery decides
  if (result.unknown) {
    exec("UPDATE step SET status = 'executing' WHERE id = ?", step.id);
    const checked = tool!.reconcile ? await tool!.reconcile(args, context) : "unknown";
    if (checked === "done")
      result = {
        output: ["Done; checked with the service.", tool!.caveat].filter(Boolean).join(" "),
      };
    else {
      exec("UPDATE step SET status = 'uncertain' WHERE id = ?", step.id);
      return true;
    }
  }
  save(run, step, result);
  crashPoint("after_save", step.tool);
  return true;
}

/** Your answer to "did this happen?" */
export function resolveUncertain(stepId: string, happened: boolean) {
  const step = one<ToolStep>(
    "SELECT step.*, run.session_id FROM step JOIN run ON run.id = step.run_id WHERE step.id = ? AND step.status = 'uncertain' AND run.status = 'waiting'",
    stepId,
  );
  if (!step) return false;
  const run = getRun(step.run_id);
  if (happened) save(run, step, { output: "The user confirmed this was done." });
  else
    save(run, step, {
      output: "The user confirmed this was not done. Ask again if it is still needed.",
      isError: true,
    });
  wake(run.id);
  return true;
}
