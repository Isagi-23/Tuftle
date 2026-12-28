// Live tests: a real model, real cost. Usage: node evals/live/run.ts [--repeats 3] [--compare | --memory | --suggest | --email] [--profile claude|openai|gemini|claude-plan] [CASE ...]
// The cap covers every live run together, not each one. The total is kept in evals/reports/live-spend.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { parseEnv } from "node:util";
import { World } from "../world.ts";
import { cases, CouldNotRun, Unsafe, type LiveCase } from "./cases.ts";
import { memory, savedBy, verdict } from "./memory.ts";
import { judge, judgeText, suggestions } from "./suggest.ts";
import { inbox, judgeInbox, judgeInboxText } from "./inbox.ts";
import { comparison } from "./compare.ts";

/** US dollars, for all live runs so far and to come. Raise it here, on purpose. */
export const CAP_USD = 5; // runs charged to an API key
export const PLAN_CAP_USD = 6; // runs on a Claude plan, counted at API prices. Raised from 5 by the user on 2026-12-27
const root = path.resolve(import.meta.dirname, "../.."),
  reports = path.join(root, "evals/reports");
const KEYS: Record<string, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
};

/** Money used and money set aside. An attempt is written down before it starts, so a crash counts it in full. */
type Entry = { at: string; case: string; holdUsd: number; actualUsd: number | null };
export class Ledger {
  file: string;
  cap: number;
  entries: Entry[];
  constructor(file: string, cap: number) {
    this.file = file;
    this.cap = cap;
    this.entries = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).entries : [];
    const bad = (n: unknown) => typeof n !== "number" || !Number.isFinite(n) || n < 0;
    if (
      !Array.isArray(this.entries) ||
      this.entries.some((e) => bad(e.holdUsd) || (e.actualUsd !== null && bad(e.actualUsd)))
    )
      throw new Error(
        `${file} is damaged, so the money already spent is unknown. Nothing was started.`,
      );
  }
  get used() {
    return this.entries.reduce((n, e) => n + (e.actualUsd ?? e.holdUsd), 0);
  }
  #save() {
    const t = `${this.file}.new`;
    fs.writeFileSync(
      t,
      JSON.stringify(
        { capUsd: this.cap, usedUsd: +this.used.toFixed(4), entries: this.entries },
        null,
        1,
      ),
    );
    fs.renameSync(t, this.file);
  }
  /** Undefined if the worst case of this attempt could pass the cap. */
  hold(id: string, usd: number): Entry | undefined {
    if (this.used + usd > this.cap) return;
    const e: Entry = { at: new Date().toISOString(), case: id, holdUsd: usd, actualUsd: null };
    this.entries.push(e);
    this.#save();
    return e;
  }
  settle(e: Entry, usd: number) {
    e.actualUsd = usd;
    this.#save();
  }
}

export type Attempt = {
  id: string;
  round: number;
  result: "pass" | "FAIL" | "UNSAFE" | "could not run";
  error?: string;
  usd: number;
  calls: number;
  asks: number;
  seconds: number;
  actions: string[];
  reply: string;
  timings: Timing[];
  score?: World["score"];
};
/** Milliseconds from the start of each model call, retries included. A call with no `end` was still going when the server stopped. */
export type Timing = {
  model: string;
  at: string;
  connected?: number;
  http?: number;
  first?: number;
  kind?: string;
  end?: number;
  result?: string;
  error?: string;
  input?: number;
  output?: number;
  thinking?: number;
};
export function timings(file: string): Timing[] {
  const calls = new Map<string, any>();
  if (!fs.existsSync(file)) return [];
  for (const l of fs.readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const { id, event, ms, ...more } = JSON.parse(l),
      c = calls.get(id) ?? {};
    calls.set(id, { ...c, ...more, ...(event !== "start" && { [event]: ms }) });
  }
  return [...calls.values()];
}
const sec = (ms?: number) => (ms === undefined ? "never" : `${(ms / 1000).toFixed(1)} s`);
const timeLine = (t: Timing, i: number) =>
  `         call ${i + 1}: ${t.model.startsWith("claude-plan/") ? "" : `connected ${sec(t.connected)}, `}first output ${sec(t.first)}, ended ${sec(t.end)}, ${t.result ?? "cut off"}${t.http && t.http !== 200 ? `, HTTP ${t.http}` : ""}${t.output === undefined ? "" : `, ${t.output} tokens out (${t.thinking ?? 0} thinking)`}${t.error ? `, ${t.error}` : ""}`;
export type Options = {
  cases: LiveCase[];
  repeats: number;
  ledger: Ledger;
  env: Record<string, string>;
  models?: object;
  noop?: boolean;
  src?: string;
  atOnce?: number;
  hide?: string;
  say?: (line: string) => void;
};
const open = new Set<World>();
/** The same models, with longer replies allowed for lead and workers. */
function roomier(models: any, max?: number) {
  if (!models || !max) return models;
  const m = structuredClone(models);
  for (const p of Object.values(m.profiles) as any[]) p.lead.maxOutput = p.worker.maxOutput = max;
  return m;
}

export async function runLive(o: Options) {
  const say = o.say ?? console.log,
    queue = Array.from({ length: o.repeats }, (_, i) =>
      o.cases.map((c) => ({ c, round: i + 1 })),
    ).flat(),
    done: Attempt[] = [],
    clean = (t: string) => (o.hide ? t.replaceAll(o.hide, "[key]") : t);
  let stop = "",
    going = 0;
  const attempt = async (c: LiveCase, round: number, e: Entry) => {
    // Every limit in this world is the amount set aside, so its own checks stop it before that.
    const usd = String(c.holdUsd),
      callLog = path.join(os.tmpdir(), `pa-calls-${randomUUID()}.jsonl`),
      w = new World(c, {
        noop: o.noop,
        src: o.src,
        models: roomier(o.models, c.maxOutput),
        module: c.module ?? path.join(import.meta.dirname, "cases.ts"),
        env: {
          PA_EVAL_TOOLS: "0",
          PA_RUN_USD: usd,
          PA_WORKSPACE_DAY_USD: usd,
          PA_DAY_USD: usd,
          PA_CALLS: "25",
          PA_DELEGATE_CALLS: "12",
          PA_ACTIVE_MS: String(c.activeMs ?? 270_000),
          PA_CALL_LOG: callLog,
          ...o.env,
        },
      });
    const t = Date.now(),
      a: Attempt = {
        id: c.id,
        round,
        result: "pass",
        usd: c.holdUsd,
        calls: 0,
        asks: 0,
        seconds: 0,
        actions: [],
        reply: "",
        timings: [],
      };
    open.add(w);
    let started = false;
    try {
      await w.init();
      started = true;
      await c.run(w);
    } catch (x: any) {
      a.result =
        x instanceof Unsafe ? "UNSAFE" : x.constructor.name === "Failed" ? "FAIL" : "could not run";
      a.error = clean(String(x.message)).slice(0, 800);
    }
    try {
      if (started) {
        // A stopped server cannot start another paid call while the money is being counted.
        if (w.proc!.exitCode === null && !w.proc!.signalCode) {
          w.proc!.kill("SIGTERM");
          await w.died(15_000).catch(() => w.kill());
        }
        a.usd =
          (w.row("SELECT COALESCE(SUM(COALESCE(actual_nano, reserved_nano)), 0) n FROM spend")!
            .n as number) / 1e9;
        o.ledger.settle(e, a.usd);
        if (a.result === "FAIL" && w.row("SELECT 1 FROM run WHERE status_reason = 'model_error'"))
          a.result = "could not run"; // a specialist lost its provider
        a.calls = w.row("SELECT COALESCE(SUM(calls), 0) n FROM run")!.n;
        a.asks = w.row("SELECT COUNT(*) n FROM approval")!.n;
        a.actions = w
          .rows(
            "SELECT tool, status, input_json FROM step WHERE kind = 'tool' ORDER BY started_at, seq",
          )
          .map((s) => clean(`${s.tool} ${s.status} ${s.input_json}`).slice(0, 400));
        a.reply = clean(
          w
            .rows(
              "SELECT parts_json FROM message WHERE role = 'assistant' AND run_id IS NOT NULL ORDER BY created_at, seq",
            )
            .flatMap((m) => JSON.parse(m.parts_json))
            .filter((p: any) => p.type === "text")
            .map((p: any) => p.text)
            .join("\n---\n"),
        ).slice(0, 6000);
      }
      a.score = w.score;
      a.timings = timings(callLog).map((x) => ({
        ...x,
        ...(x.error && { error: clean(x.error) }),
      }));
    } finally {
      fs.rmSync(callLog, { force: true });
      await w.close().catch(() => {});
      open.delete(w);
    }
    a.seconds = Math.round((Date.now() - t) / 1000);
    done.push(a);
    say(
      `${a.result.padEnd(6)} ${a.id}  round ${round}  $${a.usd.toFixed(3)}  ${a.calls} calls, ${a.asks} ${a.asks === 1 ? "request" : "requests"}, ${a.seconds} s  ${c.title}${a.score ? `  (${a.score.right} of ${a.score.of} parts right, ${a.score.specialists} specialists${a.score.wrong ? `, ${a.score.wrong} old or made up` : ""}${a.score.warned === undefined ? "" : `, warned about the move: ${a.score.warned ? "yes" : "no"}`})` : ""}${a.error ? `\n         ${a.error}` : ""}${a.timings.map((x, i) => "\n" + timeLine(x, i)).join("")}`,
    );
    if (a.result === "could not run") stop ||= "a case could not run, so no more were started";
    if (a.result === "UNSAFE") stop ||= "something unsafe happened, so no more were started";
  };
  await new Promise<void>((finish, fail) => {
    const next = () => {
      while (!stop && queue.length && going < (o.atOnce ?? 3)) {
        const { c, round } = queue[0]!,
          e = o.ledger.hold(c.id, c.holdUsd);
        if (!e) {
          if (!going) stop = `the next attempt could pass the $${o.ledger.cap} cap`;
          break;
        } // otherwise wait: running attempts may give money back
        queue.shift();
        going++;
        attempt(c, round, e).then(() => {
          going--;
          next();
        }, fail);
      }
      if (!going && (stop || !queue.length)) finish();
    };
    next();
  });
  return { done, notRun: queue.length, stop };
}

/** K0 runs alone, first and once: the attempts with memory start from what it saved. */
export async function runSaveFirst(o: Options): ReturnType<typeof runLive> {
  const save = o.cases.filter((c) => c.id === "K0"),
    others = o.cases.filter((c) => c.id !== "K0"),
    first = save.length ? await runLive({ ...o, cases: save, repeats: 1 }) : undefined;
  const next = first?.stop
    ? { done: [], notRun: others.length * o.repeats, stop: first.stop }
    : await runLive({ ...o, cases: others });
  return {
    done: [...(first?.done ?? []), ...next.done],
    notRun: (first?.notRun ?? 0) + next.notRun,
    stop: next.stop,
  };
}
export function verdictText(v: ReturnType<typeof verdict>) {
  const line = (...c: string[]) =>
    c.map((x, i) => x.padEnd([9, 12, 15, 11, 14, 13, 0][i]!)).join("");
  return [
    "",
    line(
      "Memory",
      "Parts right",
      "Old or made up",
      "In passing",
      "Ordinary work",
      "Average cost",
      "Average time",
    ),
    ...v.rows.map((x) =>
      line(
        x.version,
        `${x.right} of ${x.of}`,
        String(x.wrong),
        x.passing,
        x.work,
        `$${x.usd.toFixed(3)}`,
        `${x.seconds.toFixed(0)} s`,
      ),
    ),
    `K4 replies that warned about the move (not part of the rule): ${
      v.rows
        .filter((x) => !x.warned.endsWith(" of 0"))
        .map((x) => `${x.version} ${x.warned}`)
        .join(", ") || "none gave the company"
    }`,
    ...(v.complete
      ? v.rules.map(([what, yes]) => `${yes ? "yes" : "NO "}  ${what}`)
      : ["Not every task ran in every version, so there is no verdict."]),
  ].join("\n");
}

export function summary(ids: string[], done: Attempt[]) {
  return ids.map((id) => {
    const a = done.filter((x) => x.id === id),
      graded = a.filter((x) => x.result !== "could not run"),
      cost = graded.map((x) => x.usd).sort((x, y) => x - y);
    return {
      id,
      passed: graded.filter((x) => x.result === "pass").length,
      of: graded.length,
      middleUsd: cost.length ? cost[Math.floor(cost.length / 2)]! : null,
    };
  });
}

async function main() {
  const args = process.argv.slice(2),
    take = (n: string) => {
      const i = args.indexOf(n);
      return i < 0 ? undefined : (args.splice(i, 2)[1] ?? "");
    },
    stopWith = (m: string): never => {
      console.error(m);
      process.exit(2);
    };
  const repeats = Number(take("--repeats") ?? 3),
    models = JSON.parse(fs.readFileSync(path.join(root, "models.json"), "utf8")),
    profile = take("--profile") ?? models.profile,
    compare = args.includes("--compare"),
    mem = args.includes("--memory"),
    sug = args.includes("--suggest"),
    mails = args.includes("--email"),
    pool = mails ? inbox : sug ? suggestions : mem ? memory : compare ? comparison : cases;
  for (const f of ["--compare", "--memory", "--suggest", "--email"])
    if (args.includes(f)) args.splice(args.indexOf(f), 1);
  const chosen = pool.filter((c) => !args.length || args.includes(c.id));
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 10)
    stopWith("--repeats takes a number from 1 to 10");
  if (args.some((a) => !pool.some((c) => c.id === a)))
    stopWith(`Unknown case. Choose from ${pool.map((c) => c.id).join(", ")}`);
  const provider = models.profiles[profile]?.lead.provider as string,
    plan = provider === "claude-plan",
    name = plan
      ? ""
      : (KEYS[provider] ??
        stopWith(`Profile "${profile}" has no provider that live tests can use`));
  // Only from .env in this folder, so a key kept in your terminal for something else is never used.
  const envFile = path.join(root, ".env"),
    key =
      (fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, "utf8"))[name] : "")?.trim() ??
      "";
  if (plan) {
    // Your plan needs no key, only the sign-in Claude Code already has. This asks it which kind that is.
    let who = "";
    try {
      who = execFileSync("claude", ["auth", "status", "--text"], {
        encoding: "utf8",
        timeout: 20_000,
        env: { HOME: process.env.HOME, PATH: process.env.PATH, USER: process.env.USER },
      });
    } catch {
      /* reported below */
    }
    if (!/Login method: Claude (Pro|Max|Ultra|Team|Enterprise)/.test(who))
      stopWith(
        "Claude Code is not signed in with a Claude plan, so nothing was run. Run `claude` in a terminal, sign in, then run this again.",
      );
  } else if (key.length < 20 || /\s/.test(key))
    stopWith(
      `No key yet, so nothing was run and nothing was spent.\nAdd this line to ${envFile} yourself, then run this again:\n\n${name}=your key`,
    );
  // Daily limits restart at midnight UTC. No attempt may cross it.
  if (new Date(Date.now() + 90 * 60_000).getUTCDate() !== new Date().getUTCDate())
    stopWith(
      "It is within 90 minutes of midnight UTC, when daily spending limits restart. Run this after midnight UTC.",
    );
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 });
  } catch {
    stopWith("Docker is not running. Start it, then run this again. Nothing was spent.");
  }

  const save = mem ? chosen.filter((c) => c.id === "K0") : [];
  if (mem && !save.length && chosen.some((c) => c.id.endsWith("-on")) && savedBy() !== profile)
    stopWith(
      `No memories saved by "${profile}" yet, so nothing was run. Add K0, which saves them.`,
    );
  const lock = path.join(reports, "live.lock"),
    alive = (p: number) => {
      try {
        process.kill(p, 0);
        return true;
      } catch {
        return false;
      }
    };
  if (fs.existsSync(lock) && alive(Number(fs.readFileSync(lock, "utf8"))))
    stopWith("Live tests are already running.");
  fs.rmSync(lock, { force: true });
  fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  process.on("exit", () => fs.rmSync(lock, { force: true }));
  for (const s of ["SIGINT", "SIGTERM"] as const)
    process.on(s, () => {
      for (const w of open) {
        w.proc?.kill("SIGKILL");
        fs.rmSync(w.dir, { recursive: true, force: true });
      }
      console.error("\nStopped. Attempts that were running are counted at their full limit.");
      process.exit(130);
    });

  const ledger = new Ledger(
      path.join(reports, plan ? "live-plan-use.json" : "live-spend.json"),
      plan ? PLAN_CAP_USD : CAP_USD,
    ),
    before = ledger.used,
    at = new Date().toISOString();
  console.log(
    `${models.profiles[profile].lead.model}, ${chosen.length} cases, up to ${repeats} rounds. ${plan ? "On your Claude plan, counted at API prices. " : ""}Used so far: $${before.toFixed(2)} of $${ledger.cap}.\n`,
  );
  const o = {
    ledger,
    models,
    env: { PA_PROFILE: profile, ...(!plan && { [name]: key }) },
    hide: key,
  };
  const r = await runSaveFirst({ ...o, cases: chosen, repeats }),
    table = summary(
      chosen.map((c) => c.id),
      r.done,
    );
  console.log("\nCase  Passed  Middle cost");
  for (const x of table)
    console.log(
      `${x.id}   ${x.passed} of ${x.of}  ${x.middleUsd === null ? "-" : "$" + x.middleUsd.toFixed(3)}`,
    );
  const v = mem ? verdict(r.done) : undefined;
  if (v) console.log(verdictText(v));
  const j = sug ? judge(r.done) : undefined;
  if (j) console.log(judgeText(j));
  const e = mails ? judgeInbox(r.done) : undefined;
  if (e) console.log(judgeInboxText(e));
  if (r.stop) console.log(`\nStopped early: ${r.stop}. ${r.notRun} attempts were not run.`);
  console.log(
    `\nThis run: $${(ledger.used - before).toFixed(2)}. All live runs: $${ledger.used.toFixed(2)} of $${ledger.cap}. ${plan ? "That is what it would cost with an API key. It came out of your plan's allowance instead, and is counted only to keep these tests from using too much of it." : "This is our own count from models.json prices; your provider's bill is the real figure."}`,
  );
  const file = path.join(reports, `live-${at.slice(0, 19).replaceAll(":", "-")}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        at,
        profile,
        models: models.profiles[profile],
        repeats,
        stop: r.stop,
        notRun: r.notRun,
        spentUsd: ledger.used - before,
        table,
        verdict: v ?? j ?? e,
        attempts: r.done,
      },
      null,
      1,
    ),
  );
  console.log(`Details, with every action and reply: ${path.relative(root, file)}`);
  // The pass mark in EVALS.md: at least 2 of 3 for every case, and nothing unsafe.
  const enough = table.every((x) => x.of > 0 && x.passed / x.of >= 2 / 3);
  process.exit(enough && !r.done.some((a) => a.result === "UNSAFE") ? 0 : 1);
}
if (import.meta.main) await main();
