import { jsonSchema, streamText, tool as aiTool, type ModelMessage } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogle } from "@ai-sdk/google";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { all, exec, insert, one, tx } from "./db.ts";
import { newId, now, sleep } from "./util.ts";
import { callPlan } from "./plan.ts";
import type { RunRow, SpendRow } from "./rows.ts";

export type Part =
  | { type: "text"; text: string }
  | { type: "toolCall"; id: string; name: string; input: any }
  | { type: "toolResult"; id: string; name: string; output: string; isError?: boolean };
/** `raw` is the provider's own message, replayed unchanged to that same model only. */
export type Msg = {
  role: "user" | "assistant" | "tool";
  parts: Part[];
  raw?: { model: string; messages: unknown[] };
};
export type ToolDef = { name: string; description: string; inputSchema: Record<string, unknown> };
export type Role = "lead" | "worker" | "helper";
export type ModelRequest = {
  role: Role;
  agent: string;
  system: string;
  tools: ToolDef[];
  messages: Msg[];
  maxOutput: number;
  signal: AbortSignal;
  onText: (d: string) => void;
};
export type Usage = { input: number; cacheRead: number; cacheWrite: number; output: number };
export type ModelReply = { parts: Part[]; raw?: Msg["raw"]; usage: Usage; modelRef: string };
/** Why the provider could not be used, as far as we can tell. */
export type Problem =
  "signin" | "missing" | "nokey" | "key" | "limit" | "model" | "unreachable" | "setup" | "other";
export class ModelError extends Error {
  retryable: boolean;
  problem?: Problem;
  retryAfterMs?: number;
  partial = false; // partial: the reply had started, so it may be billed
  usage?: Usage;
  tooLong = false; // usage: what a failed call is known to have used. tooLong: asking again would end the same way
  constructor(m: string, retryable: boolean, retryAfterMs?: number, problem?: Problem) {
    super(m);
    this.problem = problem;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

type Entry = {
  provider: "anthropic" | "openai" | "google" | "claude-plan" | "local" | "fake";
  model: string;
  maxOutput: number;
};
/** USD per million tokens. An unknown price blocks the call. `above` is a size tier for the whole request. */
type Price = {
  in: number;
  read: number;
  write: number;
  out: number;
  above?: { tokens: number; inX: number; outX: number };
};
type ModelsFile = {
  profile: string;
  profiles: Record<string, Record<Role, Entry>>;
  prices: Record<string, Price>;
  baseUrls?: Record<string, string>;
};
const file = JSON.parse(
  fs.readFileSync(process.env.PA_MODELS_FILE ?? path.join(config.root, "models.json"), "utf8"),
) as ModelsFile;
export const activeProfile = process.env.PA_PROFILE ?? file.profile;
export const profiles = file.profiles;

export function pick(role: Role, profile = activeProfile): Entry & { ref: string; price: Price } {
  const e = file.profiles[profile]?.[role];
  if (!e) throw new ModelError(`No model for role ${role} in profile ${profile}`, false);
  const price = file.prices[e.model];
  if (!price) throw new ModelError(`No price for ${e.model}; add one to models.json`, false);
  return { ...e, ref: `${e.provider}/${e.model}`, price };
}

type FakeTurn = {
  text?: string;
  calls?: { name: string; input: unknown }[];
  delayMs?: number;
  usage?: Partial<Usage>;
  error?: string;
};
export type FakeModel = (r: ModelRequest) => FakeTurn | Promise<FakeTurn>;
let fake: FakeModel | undefined;
async function callFake(r: ModelRequest, ref: string): Promise<ModelReply> {
  if (process.env.PA_PROMPT_LOG)
    fs.appendFileSync(
      process.env.PA_PROMPT_LOG,
      JSON.stringify({
        agent: r.agent,
        tools: r.tools.map((t) => t.name),
        system: r.system,
        messages: r.messages,
      }) + "\n",
    );
  if (process.env.PA_NOOP === "1")
    return {
      parts: [{ type: "text", text: "Done." }],
      usage: { input: 10, cacheRead: 0, cacheWrite: 0, output: 5 },
      modelRef: ref,
    };
  if (!fake) {
    const m = await import(process.env.PA_FAKE_MODULE!);
    fake = (m.demo ?? m.cases.find((c: any) => c.id === process.env.PA_FAKE_CASE))
      .model as FakeModel;
  }
  const t = await fake(r);
  if (t.text) r.onText(t.text.slice(0, 5));
  for (let left = t.delayMs ?? 0; left > 0; left -= 20) {
    if (r.signal.aborted) throw new Error("aborted");
    await sleep(20);
  }
  if (t.error) throw new ModelError(t.error, true, 10);
  return {
    modelRef: ref,
    usage: { input: 1000, cacheRead: 0, cacheWrite: 0, output: 100, ...t.usage },
    parts: [
      ...(t.text ? [{ type: "text" as const, text: t.text }] : []),
      ...(t.calls ?? []).map((c) => ({
        type: "toolCall" as const,
        id: newId(),
        name: c.name,
        input: c.input,
      })),
    ],
  };
}

function toSdk(messages: Msg[], ref: string): ModelMessage[] {
  const out: any[] = messages.flatMap((m): any[] => {
    if (m.role === "assistant" && m.raw?.model === ref)
      return structuredClone(m.raw.messages) as any[];
    if (m.role === "tool")
      return [
        {
          role: "tool",
          content: m.parts.map(
            (p) =>
              p.type === "toolResult" && {
                type: "tool-result",
                toolCallId: p.id,
                toolName: p.name,
                output: { type: p.isError ? "error-text" : "text", value: p.output },
              },
          ),
        },
      ];
    return [
      {
        role: m.role,
        content: m.parts
          .map((p) =>
            p.type === "text"
              ? { type: "text", text: p.text }
              : p.type === "toolCall"
                ? { type: "tool-call", toolCallId: p.id, toolName: p.name, input: p.input }
                : null,
          )
          .filter(Boolean),
      },
    ];
  });
  const last = out.at(-1); // cache everything up to the newest message
  if (last)
    last.providerOptions = {
      ...last.providerOptions,
      anthropic: { ...last.providerOptions?.anthropic, cacheControl: { type: "ephemeral" } },
    };
  return out;
}
/** For the live tests: when each call started, connected, first produced something and ended. Never holds prompts or replies. */
function timer(model: string) {
  const to = process.env.PA_CALL_LOG,
    id = newId(),
    t0 = performance.now();
  let first = false;
  const mark = (event: string, more: object = {}) => {
    if (to)
      fs.appendFileSync(
        to,
        JSON.stringify({ id, event, ms: Math.round(performance.now() - t0), ...more }) + "\n",
      );
  };
  mark("start", { model, at: new Date().toISOString() });
  return {
    mark,
    output: (kind: string) => {
      if (!first) {
        first = true;
        mark("first", { kind });
      }
    },
    fetch: (async (u: any, o: any) => {
      const r = await fetch(u, o);
      mark("connected", { http: r.status });
      return r;
    }) as typeof fetch,
  };
}
const toolName = (n: string) => n.replace(/[^a-zA-Z0-9_-]/g, "_");

/** What a provider's refusal means. Google answers 400 to a bad key, and Anthropic 400 when credit has run out. */
function problemOf(http: number | undefined, said: string): Problem | undefined {
  if (http === 401 || http === 403 || /api[ _-]?key/i.test(said)) return "key";
  if (http === 402 || http === 429 || /credit balance|quota/i.test(said)) return "limit";
  if (http === 404) return "model";
  if (http === undefined || http >= 500) return "unreachable";
  return undefined; // about this one request, not about the connection
}

async function callSdk(r: ModelRequest, e: ReturnType<typeof pick>): Promise<ModelReply> {
  const key =
    e.provider === "anthropic"
      ? process.env.ANTHROPIC_API_KEY
      : e.provider === "openai"
        ? process.env.OPENAI_API_KEY
        : e.provider === "google"
          ? process.env.GEMINI_API_KEY
          : "local";
  if (!key)
    throw new ModelError(`No API key for ${e.provider}. Add it to .env`, false, undefined, "nokey");
  const baseURL = file.baseUrls?.[e.provider],
    time = timer(e.ref);
  const model =
    e.provider === "anthropic"
      ? createAnthropic({ apiKey: key, baseURL, fetch: time.fetch })(e.model)
      : e.provider === "google"
        ? createGoogle({ apiKey: key, baseURL, fetch: time.fetch })(e.model)
        : e.provider === "openai"
          ? createOpenAI({ apiKey: key, baseURL, fetch: time.fetch })(e.model)
          : createOpenAI({ apiKey: key, baseURL, fetch: time.fetch }).chat(e.model);
  let failure: any;
  const s = streamText({
    model,
    maxRetries: 0,
    maxOutputTokens: r.maxOutput,
    abortSignal: r.signal,
    allowSystemInMessages: true,
    messages: [
      {
        role: "system",
        content: r.system,
        providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      },
      ...toSdk(r.messages, e.ref),
    ],
    tools: Object.fromEntries(
      r.tools.map((t) => [
        toolName(t.name),
        aiTool({ description: t.description, inputSchema: jsonSchema(t.inputSchema as any) }),
      ]),
    ),
    onError: ({ error }) => {
      failure = error;
    },
  });
  const parts: Part[] = [];
  let text = "",
    finished = false,
    usable = true;
  for await (const p of s.fullStream) {
    if (/^(text|reasoning|tool)/.test(p.type)) time.output(p.type.split("-")[0]!);
    if (p.type === "text-delta") {
      text += p.text;
      r.onText(p.text);
    } else if (p.type === "tool-call") {
      const ok = !!p.input && typeof p.input === "object";
      usable &&= ok;
      parts.push({
        type: "toolCall",
        id: p.toolCallId,
        name: toolName(p.toolName),
        input: ok ? p.input : { unreadable: true },
      });
    } else if (p.type === "finish") finished = true;
  }
  if (failure || !finished) {
    // a broken stream is discarded whole; no tool runs from it
    const c = failure?.statusCode as number | undefined,
      ra = Number(failure?.responseHeaders?.["retry-after"]);
    const e = new ModelError(
      failure?.message ?? "The model's reply was cut off",
      c === undefined || c === 429 || c >= 500,
      ra ? ra * 1000 : undefined,
      problemOf(c, String(failure?.message ?? "")),
    );
    e.partial = c === undefined && (!!text || parts.length > 0);
    time.mark("end", {
      result: r.signal.aborted ? "stopped" : "error",
      http: c,
      error: failure ? String(failure.message).slice(0, 300) : undefined,
    });
    throw e;
  }
  if (text) parts.unshift({ type: "text", text });
  const u = await s.usage,
    d = u.inputTokenDetails,
    read = d?.cacheReadTokens ?? 0,
    write = d?.cacheWriteTokens ?? 0;
  time.mark("end", {
    result: "ok",
    input: u.inputTokens,
    output: u.outputTokens,
    thinking: u.outputTokenDetails?.reasoningTokens,
  });
  return {
    parts,
    modelRef: e.ref, // Only the model's own messages: the library adds results of its own for calls it does not know.
    raw: usable
      ? {
          model: e.ref,
          messages: (await s.response).messages.filter((m) => m.role === "assistant"),
        }
      : undefined,
    usage: {
      input: d?.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - read - write),
      cacheRead: read,
      cacheWrite: write,
      output: u.outputTokens ?? 0,
    },
  };
}

/** How the last call to each model went, since the start. Only the page's status uses it. */
export const outcomes = new Map<string, { at: number; problem?: Problem }>();
/** One attempt. Retries belong to the caller, so every attempt is budgeted. */
export async function callModel(r: ModelRequest, profile?: string): Promise<ModelReply> {
  const e = pick(r.role, profile);
  if (e.provider === "fake") return callFake(r, e.ref);
  try {
    const reply = await (e.provider === "claude-plan"
      ? callPlan(r, e.model, e.ref, timer(e.ref), file.baseUrls?.["claude-plan"])
      : callSdk(r, e));
    outcomes.set(e.ref, { at: Date.now() });
    return reply;
  } catch (x) {
    if (x instanceof ModelError && x.problem && !r.signal.aborted)
      outcomes.set(e.ref, { at: Date.now(), problem: x.problem });
    throw x;
  }
}

// ---- money, in whole nano-dollars (1 USD = 1e9) ----
export const estimateTokens = (r: Pick<ModelRequest, "system" | "tools" | "messages">) =>
  Math.ceil(
    (Buffer.byteLength(r.system) +
      Buffer.byteLength(JSON.stringify(r.tools)) +
      Buffer.byteLength(JSON.stringify(r.messages.map((m) => m.raw?.messages ?? m.parts)))) /
      3.5,
  ); // bytes, so other alphabets are not undercounted
export function cost(p: Price, u: Usage): number {
  const total = u.input + u.cacheRead + u.cacheWrite,
    big = p.above && total > p.above.tokens;
  return Math.round(
    (u.input * p.in + u.cacheRead * p.read + u.cacheWrite * p.write) *
      1000 *
      (big ? p.above!.inX : 1) +
      u.output * p.out * 1000 * (big ? p.above!.outX : 1),
  );
}
const spent = (where: string, ...a: unknown[]) =>
  one<{ n: number }>(
    `SELECT COALESCE(SUM(COALESCE(actual_nano, reserved_nano)), 0) n FROM spend WHERE ${where}`,
    ...a,
  )!.n;
export const spentOnRoot = (root: string) => spent("root_run_id = ?", root);
export const spentOnRun = (run: string) => spent("run_id = ?", run);

/** A Claude plan is shared with your other Claude work, so a run on it asks before making many calls. */
export const callAllowance = (profile: string, mode: "attended" | "unattended", child: boolean) => {
  const L = config.limits,
    n = (child ? L.delegateCalls : L.calls)[mode];
  return file.profiles[profile]?.lead.provider === "claude-plan"
    ? Math.min(n, child ? L.planDelegateCalls : L.planCalls)
    : n;
};

/** Reserve the worst case before the call. Refuses if any limit could be passed. */
export function reserve(
  run: any,
  inputTokens: number,
  maxOutput: number,
  price: Price,
): { id: string } | { limit: string } {
  const worst = {
    input: 0,
    cacheRead: 0,
    cacheWrite: Math.ceil(inputTokens * 1.1),
    output: maxOutput,
  };
  const dear = { ...price, write: Math.max(price.write, price.in) },
    amount = cost(dear, worst),
    input = cost(dear, { ...worst, output: 0 });
  const day = new Date(now()).toISOString().slice(0, 10),
    L = config.limits;
  return tx(() => {
    const root = one<Pick<RunRow, "budget_nano">>(
      "SELECT budget_nano FROM run WHERE id = ?",
      run.root_run_id,
    ) ?? {
      budget_nano: run.budget_nano,
    }; // memory suggestions are not part of a run
    const isRoot = run.id === run.root_run_id;
    if (spentOnRoot(run.root_run_id) + amount > root.budget_nano) return { limit: "run" };
    if (!isRoot && spentOnRun(run.id) + amount > run.budget_nano) return { limit: "delegate" };
    // Delegates together may not touch the lead's share.
    if (
      !isRoot &&
      spent("root_run_id = ? AND run_id <> root_run_id", run.root_run_id) + amount >
        root.budget_nano * L.delegateShare
    )
      return { limit: "delegate" };
    if (
      spent("workspace_id = ? AND day = ?", run.workspace_id, day) + amount >
      L.workspaceDayUsd * 1e9
    )
      return { limit: "workspace day" };
    if (spent("day = ?", day) + amount > L.dayUsd * 1e9) return { limit: "day" };
    const id = newId();
    insert("spend", {
      id,
      workspace_id: run.workspace_id,
      root_run_id: run.root_run_id,
      run_id: run.id,
      day,
      input_nano: input,
      reserved_nano: amount,
      status: "open",
      at: now(),
    });
    return { id };
  });
}
export const settle = (id: string, nano: number) =>
  exec("UPDATE spend SET actual_nano = ?, status = 'settled' WHERE id = ?", nano, id);
/** After a crash or a stop we cannot know what was billed, so assume the input estimate plus full output. */
export function settleOrphans(id?: string): number {
  const open = all<SpendRow>(
    "SELECT * FROM spend WHERE status = 'open' AND id = COALESCE(?, id)",
    id ?? null,
  );
  for (const s of open)
    exec(
      "UPDATE spend SET actual_nano = ?, status = 'estimated' WHERE id = ?",
      Math.round(s.input_nano / 1.1) + (s.reserved_nano - s.input_nano),
      s.id,
    );
  return open.length;
}
