// One call to the model: limits first, then the call, then saving its reply.
import { config } from "../config.ts";
import { all, exec, insert, one, tx } from "../db.ts";
import { custom, emit, endFragment, fragment } from "../events.ts";
import {
  ModelError,
  callModel,
  cost,
  estimateTokens,
  pick,
  reserve,
  settle,
  settleOrphans,
  type Role,
} from "../models.ts";
import { hasSecret, scrub } from "../secrets.ts";
import { jsonSchemaOf, offered, tools, toolsFor } from "../tools.ts";
import { canonical, crashPoint, newId, now, sha, sleep } from "../util.ts";
import { addMessage } from "./messages.ts";
import { history, snapshot } from "./prompt.ts";
import { finish, limitReached, takeInbox } from "./runs.ts";
import { getRun, getSession, isChild } from "./state.ts";
import type { AgentRow, RunRow, SessionRow, StepRow, WorkspaceRow } from "../rows.ts";

export async function modelStep(
  run: RunRow,
  session: SessionRow,
  controller: AbortController,
): Promise<boolean> {
  const recentSteps = all<Pick<StepRow, "tool" | "input_hash" | "output_json" | "progress">>(
      "SELECT tool, input_hash, output_json, progress FROM step WHERE run_id = ? AND kind = 'tool' ORDER BY seq DESC LIMIT ?",
      run.id,
      config.limits.repeats,
    ),
    signature = (step: Pick<StepRow, "tool" | "input_hash" | "output_json">) =>
      `${step.tool}|${step.input_hash}|${step.output_json}`;
  if (
    recentSteps.length === config.limits.repeats &&
    recentSteps.every(
      (step, i) =>
        (!step.progress || i === recentSteps.length - 1) &&
        signature(step) === signature(recentSteps[0]!),
    )
  ) {
    limitReached(
      run,
      "repeat",
      `the same call to ${recentSteps[0]!.tool} gave the same result ${recentSteps.length} times`,
    );
    return false;
  }
  // Counted per model call, so several actions in one reply count once.
  const oldestReply = one<Pick<StepRow, "seq">>(
    "SELECT seq FROM step WHERE run_id = ? AND kind = 'model' ORDER BY seq DESC LIMIT 1 OFFSET ?",
    run.id,
    config.limits.noProgress - 1,
  );
  if (
    oldestReply &&
    !one(
      "SELECT 1 FROM step WHERE run_id = ? AND kind = 'tool' AND seq > ? AND progress = 1",
      run.id,
      oldestReply.seq,
    )
  ) {
    limitReached(
      run,
      "no_progress",
      `${config.limits.noProgress} replies in a row produced nothing new`,
    );
    return false;
  }
  if (run.calls >= run.call_limit) {
    limitReached(run, "calls", `the limit of ${run.call_limit} model calls was reached`);
    return false;
  }
  tx(() => takeInbox(run));
  const prompt = snapshot(getSession(session.id)),
    agent = session.agent_id
      ? one<AgentRow>("SELECT * FROM agent WHERE id = ?", session.agent_id)
      : null,
    role: Role = isChild(run) ? "worker" : ((agent?.role as Role) ?? "lead");
  const granted = run.granted_json ? (JSON.parse(run.granted_json) as string[]) : toolsFor("lead"),
    toolDefs = granted
      .filter((name) => offered(name, run))
      .map((name) => tools.get(name)!)
      .filter(Boolean)
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: jsonSchemaOf(tool),
      }));
  const messages = history(session.id),
    forgetEpoch = one<Pick<WorkspaceRow, "forget_epoch">>(
      "SELECT forget_epoch FROM workspace WHERE id = ?",
      session.workspace_id,
    )!.forget_epoch;
  const model = pick(role, run.profile!),
    estimatedTokens = estimateTokens({ system: prompt.system, tools: toolDefs, messages });
  if (estimatedTokens > config.limits.contextTokens) {
    limitReached(run, "context", "this conversation is too long; start a new one");
    return false;
  }

  const begunAt = Date.now();
  for (let attempt = 1; ; attempt++) {
    let outputLimit = model.maxOutput,
      reservation = reserve(run, estimatedTokens, outputLimit, model.price);
    if ("limit" in reservation && outputLimit > 2000)
      reservation = reserve(run, estimatedTokens, (outputLimit = 2000), model.price); // leave room for a final answer
    if ("limit" in reservation) {
      limitReached(run, "budget", `the spending limit (${reservation.limit}) would be passed`);
      return false;
    }
    exec("UPDATE run SET calls = calls + 1 WHERE id = ?", run.id);
    const messageId = newId(),
      startedAt = now();
    crashPoint("during_model", String(run.calls + attempt));
    const timeLeft = run.active_limit_ms - run.active_ms - (Date.now() - begunAt),
      timeLimit = AbortSignal.timeout(Math.max(1, Math.min(timeLeft, config.limits.modelCallMs)));
    try {
      const reply = await callModel(
        {
          role,
          agent: agent?.name ?? "Worker",
          system: prompt.system,
          tools: toolDefs,
          messages,
          maxOutput: outputLimit,
          signal: AbortSignal.any([controller.signal, timeLimit]),
          onText: (delta) => fragment(session.id, messageId, delta),
        },
        run.profile!,
      );
      const costNano = cost(model.price, reply.usage);
      settle(reservation.id, costNano);
      endFragment(session.id);
      // A reply that began before a "forget" may repeat the fact, so it is thrown away.
      if (
        one<Pick<WorkspaceRow, "forget_epoch">>(
          "SELECT forget_epoch FROM workspace WHERE id = ?",
          session.workspace_id,
        )!.forget_epoch !== forgetEpoch ||
        controller.signal.aborted
      ) {
        emit(session.id, run.id, custom("message_discarded", { messageId }));
        return true;
      }
      const parts = reply.parts.map((part) =>
          part.type === "text" ? { ...part, text: scrub(part.text) } : part,
        ),
        calls = parts.filter((part) => part.type === "toolCall"),
        text = parts
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
      let done = false;
      tx(() => {
        let seq = one<{ n: number }>(
          "SELECT COALESCE(MAX(seq),0) n FROM step WHERE run_id = ?",
          run.id,
        )!.n;
        const stepId = newId();
        insert("step", {
          id: stepId,
          workspace_id: session.workspace_id,
          run_id: run.id,
          seq: ++seq,
          kind: "model",
          status: "succeeded",
          usage_json: JSON.stringify({ ...reply.usage, nano: costNano, model: reply.modelRef }),
          started_at: startedAt,
          ended_at: now(),
        });
        addMessage(session, {
          role: "assistant",
          origin: "agent",
          run: run.id,
          step: stepId,
          parts,
          raw: reply.raw,
        });
        if (text)
          emit(session.id, run.id, {
            type: "TEXT_MESSAGE_CHUNK",
            messageId,
            role: "assistant",
            delta: text,
          });
        for (const call of calls) {
          const input = JSON.stringify(call.input ?? {}),
            leaks = hasSecret(input);
          insert("step", {
            id: newId(),
            workspace_id: session.workspace_id,
            run_id: run.id,
            seq: ++seq,
            kind: "tool",
            status: "ready",
            tool: call.name,
            tool_call_id: call.id,
            input_json: scrub(input),
            input_hash: sha(canonical(call.input ?? {})),
            policy_json: leaks
              ? JSON.stringify({ result: "deny", rule: "secret-in-arguments" })
              : null,
          });
          emit(session.id, run.id, {
            type: "TOOL_CALL_CHUNK",
            toolCallId: call.id,
            toolCallName: call.name,
            delta: scrub(JSON.stringify(call.input ?? {})),
          });
        }
        emit(
          session.id,
          run.id,
          custom("usage", { calls: run.calls + attempt, usd: costNano / 1e9 }),
        );
        if (
          !calls.length &&
          !one("SELECT 1 FROM message WHERE session_id = ? AND seq IS NULL", session.id)
        ) {
          finish(getRun(run.id), "completed");
          done = true;
        }
      });
      crashPoint("after_model", String(run.calls + attempt));
      return !done;
    } catch (e: any) {
      endFragment(session.id);
      if (e instanceof ModelError && e.usage) settle(reservation.id, cost(model.price, e.usage)); // its true use is known
      const refused = e instanceof ModelError && !e.retryable && !e.partial; // nothing is billed when the call was refused or never left
      if (!refused && (controller.signal.aborted || timeLimit.aborted || (e as ModelError).partial))
        settleOrphans(reservation.id);
      exec(
        "UPDATE spend SET actual_nano = CASE WHEN ? THEN 0 ELSE input_nano END, status = 'estimated' WHERE id = ? AND status = 'open'",
        Number(refused),
        reservation.id,
      );
      emit(session.id, run.id, custom("message_discarded", { messageId }));
      if (controller.signal.aborted) return true; // the loop looks at why
      if (timeLimit.aborted) {
        limitReached(run, "time", "the model did not finish in time");
        return false;
      }
      if (!(e instanceof ModelError) && !/fetch|network|socket|ECONN/i.test(String(e))) throw e;
      if (e instanceof ModelError && e.tooLong) {
        limitReached(run, "too_long", e.message);
        return false;
      }
      if ((e instanceof ModelError && !e.retryable) || attempt >= 4) {
        limitReached(run, "model_error", scrub(String(e.message)).slice(0, 300));
        return false;
      }
      await sleep(
        Math.min(
          30_000,
          (e as ModelError).retryAfterMs ?? 500 * 2 ** attempt * (0.75 + Math.random() / 2),
        ),
      );
    }
  }
}
