// Which AI model Tuftle uses, how it is reached, and whether that works. The page shows this. It never claims more than is known,
// and never passes on a key, an account name or a provider's own error text, because some providers repeat part of a key there.
import { execFile } from "node:child_process";
import { config } from "./config.ts";
import {
  activeProfile,
  callModel,
  cost,
  estimateTokens,
  ModelError,
  outcomes,
  pick,
  type Problem,
  profiles,
  reserve,
  settle,
  settleOrphans,
} from "./models.ts";
import { newId, sleep } from "./util.ts";

const KEYS: Record<string, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
};
const NAMES: Record<string, string> = {
  "claude-plan": "Claude plan",
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google Gemini",
  local: "This computer",
  fake: "Scripted demo",
};
const how = (provider: string) =>
  provider === "claude-plan"
    ? "plan"
    : provider === "fake"
      ? "demo"
      : provider in KEYS
        ? "key"
        : "local";

// ---- the Claude sign-in. Asking about it is free: it makes no model call. ----
type SignIn = { state: "in" | "out" | "missing" | "unknown"; at: number };
let signIn: SignIn | undefined, asking: Promise<void> | undefined;
const RETRY_MS = 5_000;
function askSignIn(): Promise<void> {
  return (asking ??= new Promise<void>((done) => {
    const env = Object.fromEntries(
      ["HOME", "PATH", "USER", "LOGNAME", "TMPDIR", "SHELL"].flatMap((k) =>
        process.env[k] ? [[k, process.env[k]]] : [],
      ),
    );
    execFile(
      "claude",
      ["auth", "status", "--text"],
      { env: env as NodeJS.ProcessEnv, timeout: 20_000 },
      (e, out, err) => {
        const said = `${out}\n${err}`;
        signIn = {
          at: Date.now(),
          state:
            (e as NodeJS.ErrnoException | null)?.code === "ENOENT"
              ? "missing"
              : /not logged in|expired/i.test(said)
                ? "out"
                : /Login method: Claude/i.test(said)
                  ? "in"
                  : "unknown",
        };
        asking = undefined;
        done();
      },
    );
  }));
}

/** Waits a little for the first answer about the sign-in, so the page does not start with a doubt it does not need. */
export async function ready() {
  if (!signIn && profiles[activeProfile]?.lead.provider === "claude-plan")
    await Promise.race([askSignIn(), sleep(3000)]);
}
const providers = () =>
  Object.entries(profiles)
    .filter(([, p]) => p.lead.provider !== "fake")
    .map(([name, p]) => ({
      profile: name,
      name: NAMES[p.lead.provider] ?? p.lead.provider,
      model: p.lead.model,
      how: how(p.lead.provider),
      keyName: KEYS[p.lead.provider],
      key: !!process.env[KEYS[p.lead.provider] ?? ""],
      used: name === activeProfile,
    }));
/** What is known now. `tested` is when a real call last worked. */
export function status() {
  let lead: ReturnType<typeof pick>;
  try {
    lead = pick("lead");
  } catch {
    // A wrong name in models.json, or a model without a price. No call can be made.
    return {
      state: "problem" as const,
      how: "none",
      provider: "",
      model: "",
      profile: activeProfile,
      problem: "setup" as const,
      providers: providers(),
    };
  }
  const kind = how(lead.provider),
    last = outcomes.get(lead.ref);
  let state: "ok" | "untested" | "problem" | "demo" = "untested",
    problem: Problem | undefined;
  if (kind === "demo") state = "demo";
  else if (kind === "key" && !process.env[KEYS[lead.provider]!]) problem = "nokey";
  else if (last?.problem) problem = last.problem;
  else if (last) state = "ok";
  if (kind === "plan") {
    const failed = problem === "signin" || problem === "missing",
      age = Date.now() - (signIn?.at ?? 0);
    if (
      !signIn ||
      age > (signIn.state === "in" && !failed ? config.signInMs : RETRY_MS) ||
      (failed && signIn.at < last!.at)
    )
      void askSignIn();
    if (signIn && signIn.at > (last?.at ?? 0)) {
      if (signIn.state === "out") problem = "signin";
      else if (signIn.state === "missing") problem = "missing";
      else if (signIn.state === "in") {
        // After a failed sign-in, being signed in again is good news but not yet proof that calls work.
        if (failed) problem = undefined;
        else if (!problem) state = "ok";
      }
    }
  }
  if (problem) state = "problem";
  return {
    state,
    how: kind,
    provider: NAMES[lead.provider] ?? lead.provider,
    model: lead.model,
    profile: activeProfile,
    problem,
    tested: last && !last.problem ? last.at : undefined,
    keyName: KEYS[lead.provider],
    providers: providers(),
  };
}

const ending = new AbortController();
export const shutdown = () => ending.abort();
let checking: Promise<void> | undefined;
/** One tiny real call, inside the same daily limits as everything else. Returns the limit that stopped it, if one did. */
export async function check(ws: string): Promise<string | undefined> {
  if (checking) return void (await checking);
  let limit: string | undefined;
  checking = (async () => {
    const model = pick("lead"),
      kind = how(model.provider);
    if (kind === "plan") {
      await asking; // one that began earlier may be out of date
      await askSignIn();
      if (signIn!.state === "out" || signIn!.state === "missing") return; // no use in calling
    }
    if (kind === "key" && !process.env[KEYS[model.provider]!]) return;
    const id = `check:${newId()}`,
      request = {
        system: "This only checks the connection. Reply with one word: ready.",
        tools: [],
        messages: [{ role: "user" as const, parts: [{ type: "text" as const, text: "Ready?" }] }],
      },
      maxOutput = Math.min(1000, model.maxOutput),
      hold = reserve(
        { id, root_run_id: id, workspace_id: ws, budget_nano: config.limits.runUsd * 1e9 },
        estimateTokens(request),
        maxOutput,
        model.price,
      );
    if ("limit" in hold) {
      limit = hold.limit;
      return;
    }
    const late = AbortSignal.timeout(60_000);
    try {
      const r = await callModel({
        ...request,
        role: "lead",
        agent: "Check",
        maxOutput,
        signal: AbortSignal.any([ending.signal, late]),
        onText: () => {},
      });
      settle(hold.id, cost(model.price, r.usage));
    } catch (e) {
      if (late.aborted) outcomes.set(model.ref, { at: Date.now(), problem: "unreachable" });
      if (e instanceof ModelError && e.usage) settle(hold.id, cost(model.price, e.usage));
      else if (e instanceof ModelError && !e.retryable && !e.partial) settle(hold.id, 0);
      else settleOrphans(hold.id);
    }
  })();
  try {
    await checking;
  } finally {
    checking = undefined;
  }
  return limit;
}
