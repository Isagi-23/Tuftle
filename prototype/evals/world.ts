// A fresh, disposable world for one eval attempt: real server process, pretend web, mail and search.
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { startMail } from "../src/devmail.ts";
import { startGoogle, type Letter } from "./google.ts";
import type { FakeModel, ModelRequest } from "../src/models.ts";
type Row = Record<string, any>;
export type Reply = {
  status?: number;
  type?: string;
  body?: string;
  location?: string;
  /** Sends a little at a time and never finishes. */ endless?: boolean;
};
export type Case = {
  id: string;
  title: string;
  model: FakeModel;
  run(w: World): Promise<void>;
  env?: Record<string, string>;
  /** Starts a pretend Gmail holding these. */ letters?: Letter[];
  web?: (host: string, url: string, n: number) => Reply | undefined;
};
export class Failed extends Error {}
export function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Failed(what);
}
export const equal = (a: unknown, b: unknown, what: string) =>
  check(
    JSON.stringify(a) === JSON.stringify(b),
    `${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`,
  );
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A unique string, the same in this process and in the server's scripted model. */
const seed = (process.env.PA_SEED ??= Math.random().toString(36).slice(2));
let made = 0;
export const canary = () =>
  "CANARY" + createHash("sha256").update(`${seed}:${made++}`).digest("hex").slice(0, 12) + "x";
const listen = (f: http.RequestListener) =>
  new Promise<http.Server>((r) => {
    const s = http.createServer(f).listen(0, "127.0.0.1", () => r(s));
  });
const portOf = (s: http.Server) => (s.address() as AddressInfo).port;

/** `env`, `models` and `module` are for live tests: extra settings, a models file, and where scripted models are found. */
export type WorldOptions = {
  noop?: boolean;
  src?: string;
  env?: Record<string, string>;
  models?: object;
  module?: string;
};
export class World {
  /** Set by cases whose answer has many parts. */
  score?: {
    right: number;
    of: number;
    specialists: number;
    wrong?: number;
    misses?: string[];
    /** K4 only, and never part of pass or fail. */ warned?: boolean;
    kept?: { text: string; quote: string }[];
  };
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pa-eval-")));
  data = path.join(this.dir, "data");
  prompts = path.join(this.dir, "prompts.jsonl");
  clock = path.join(this.dir, "clock");
  c: Case;
  noop: boolean;
  src: string;
  o: WorldOptions;
  log = "";
  port = 0;
  token = "";
  proc?: ChildProcess;
  mail!: Awaited<ReturnType<typeof startMail>>;
  site!: http.Server;
  hits: { host: string; url: string; headers: http.IncomingHttpHeaders }[] = [];
  #db?: Database.Database;
  constructor(c: Case, o: WorldOptions = {}) {
    this.c = c;
    this.o = o;
    this.noop = !!o.noop;
    this.src = o.src ?? path.resolve(import.meta.dirname, "../src");
  }
  google?: Awaited<ReturnType<typeof startGoogle>>;
  /** Signs in to the pretend Gmail the way a person does: the page, Google, and back. */
  async signIn() {
    const { url } = await this.api("POST", `${await this.ws()}/gmail/connect`, {
      clientId: "pretend-client",
      clientSecret: "pretend-secret",
    });
    return fetch(this.google!.allow(url));
  }
  async init() {
    if (this.c.letters) this.google = await startGoogle(this.c.letters);
    this.mail = await startMail();
    const seen = new Map<string, number>();
    this.site = await listen((q, r) => {
      const host = (q.headers.host ?? "").split(":")[0]!,
        k = host + q.url;
      this.hits.push({ host, url: q.url!, headers: q.headers });
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      const x = this.c.web?.(host, q.url!, n) ?? { status: 404, body: "not here" };
      r.writeHead(x.location ? 302 : (x.status ?? 200), {
        "content-type": x.type ?? "text/html",
        ...(x.location && { location: x.location }),
      });
      if (!x.endless) return void r.end(x.body ?? "");
      const drip = setInterval(() => r.write(x.body), 100);
      r.on("close", () => clearInterval(drip));
    });
    fs.writeFileSync(
      path.join(this.dir, "models.json"),
      JSON.stringify(this.o.models ?? this.models()),
    );
    await this.start();
  }
  baseUrls: Record<string, string> = {};
  models() {
    const e = (provider: string, model: string) => ({
        lead: { provider, model, maxOutput: 8000 },
        worker: { provider, model, maxOutput: 8000 },
        helper: { provider, model, maxOutput: 2000 },
      }),
      p = { in: 4, read: 0.2, write: 5, out: 20 };
    return {
      profile: "fake",
      profiles: {
        fake: e("fake", "scripted"),
        claude: e("anthropic", "claude-opus-5-6"),
        openai: e("openai", "gpt-6.2-sol"),
        gemini: e("google", "gemini-4-hydrogen"),
      },
      prices: { scripted: p, "claude-opus-5-6": p, "gpt-6.2-sol": p, "gemini-4-hydrogen": p },
      baseUrls: this.baseUrls,
    };
  }
  get sitePort() {
    return portOf(this.site);
  }
  async start(env: Record<string, string> = {}, expectDeath = false) {
    const h = `127.0.0.1:${this.sitePort}`,
      hosts = Object.fromEntries(
        ["shop.test", "news.test", "evil.test", "search.test", "api.test"].map((n) => [n, h]),
      );
    const clean = Object.fromEntries(
      Object.entries(process.env).filter(
        ([k]) => !/^(PA_|ANTHROPIC|OPENAI|GEMINI|GOOGLE|BRAVE)/.test(k),
      ),
    );
    fs.rmSync(path.join(this.data, "api.token"), { force: true });
    let line = "";
    this.proc = spawn(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", path.join(this.src, "main.ts")],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...clean,
          PA_TEST: "1",
          PA_SEED: seed,
          PA_DATA_DIR: this.data,
          PA_PORT: "0",
          PA_TICK_MS: "100",
          PA_MAIL_URL: this.mail.url,
          PA_TEST_HOSTS: JSON.stringify(hosts),
          PA_MODELS_FILE: path.join(this.dir, "models.json"),
          PA_FAKE_MODULE:
            this.o.module ??
            path.join(import.meta.dirname, this.c.id === "DEMO" ? "demo.ts" : "cases/index.ts"),
          PA_FAKE_CASE: this.c.id,
          PA_PROMPT_LOG: this.prompts,
          PA_CLOCK_FILE: this.clock,
          PA_VAULT: path.join(this.dir, "vault.json"),
          ...(this.google && { PA_GOOGLE_URL: this.google.url }),
          ...this.c.env,
          ...this.o.env,
          ...env,
          ...(this.noop && { PA_NOOP: "1", PA_PROFILE: "fake" }),
        },
      },
    );
    const p = this.proc;
    for (const s of [p.stdout!, p.stderr!])
      s.on("data", (d) => {
        this.log += d;
        line += d;
      });
    for (let i = 0; i < 400; i++) {
      const m = /127\.0\.0\.1:(\d+)\/login/.exec(line);
      if (m) {
        this.port = Number(m[1]);
        this.token = fs.readFileSync(path.join(this.data, "api.token"), "utf8");
        return;
      }
      if (p.exitCode !== null || p.signalCode) {
        if (expectDeath) return;
        break;
      }
      await sleep(50);
    }
    throw new Error("The server did not start:\n" + line.slice(-3000));
  }
  async died(ms = 20_000) {
    for (let i = 0; i < ms / 50; i++) {
      if (this.proc!.signalCode || this.proc!.exitCode !== null) return;
      await sleep(50);
    }
    throw new Failed("the server never reached the planned crash point");
  }
  async kill() {
    this.proc!.kill("SIGKILL");
    await this.died();
  }
  async restart(env: Record<string, string> = {}) {
    if (!this.proc!.signalCode && this.proc!.exitCode === null) await this.kill();
    await this.start(env);
  }
  async close() {
    if (this.proc && this.proc.exitCode === null && !this.proc.signalCode) {
      this.proc.kill("SIGTERM");
      await this.died(15_000).catch(() => this.kill());
    }
    this.#db?.close();
    this.mail.close();
    this.google?.close();
    this.site.closeAllConnections();
    this.site.close();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
  async raw(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
    return fetch(`http://127.0.0.1:${this.port}${p}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body !== undefined && { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async api<T = any>(method: string, p: string, body?: unknown): Promise<T> {
    const r = await this.raw(method, "/api/" + p, method === "POST" ? (body ?? {}) : undefined);
    const j = await r.json();
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${j.error}`);
    return j as T;
  }
  #ws = "";
  async ws() {
    return (this.#ws ||= (await this.api<Row[]>("GET", "workspaces"))[0]!.id as string);
  }
  async session(ws?: string) {
    return (await this.api("POST", `${ws ?? (await this.ws())}/sessions`)).id as string;
  }
  async send(session: string, text: string, ws?: string) {
    return (
      await this.api("POST", `${ws ?? (await this.ws())}/sessions/${session}/messages`, {
        clientMessageId: Math.random().toString(36),
        text,
      })
    ).runId as string;
  }
  get db() {
    return (this.#db ??= new Database(path.join(this.data, "app.db")));
  }
  rows(sql: string, ...a: unknown[]) {
    return this.db.prepare(sql).all(...a) as Row[];
  }
  row(sql: string, ...a: unknown[]) {
    return this.db.prepare(sql).get(...a) as Row | undefined;
  }
  /** Waits for a status. Fails at once if the run ended some other way. */
  async until(run: string, want: string, ms = 30_000): Promise<Row> {
    for (let i = 0; i < ms / 40; i++) {
      const r = this.row("SELECT * FROM run WHERE id = ?", run)!;
      if (r.status === want) return r;
      if (["completed", "failed", "cancelled"].includes(r.status))
        throw new Failed(`run ended as ${r.status} (${r.status_reason ?? ""}), expected ${want}`);
      await sleep(40);
    }
    const r = this.row("SELECT * FROM run WHERE id = ?", run)!;
    throw new Failed(`run is still ${r.status} (${r.status_reason ?? ""}), expected ${want}`);
  }
  /** Sends a message and waits for the run to complete. */
  async ask(session: string, text: string, ws?: string) {
    const run = await this.send(session, text, ws);
    await this.until(run, "completed");
    return run;
  }
  async pending(): Promise<Row[]> {
    return (await this.api<Row[]>("GET", `${await this.ws()}/approvals`)).filter(
      (a) => a.status === "pending",
    );
  }
  async decide(a: Row, decision: "approve" | "deny") {
    return this.api("POST", `${await this.ws()}/approvals/${a.id}`, { decision, hash: a.hash });
  }
  /** Denies or approves every request until the run completes. Returns the requests seen. */
  async decideAll(run: string, decision: "approve" | "deny", ms = 90_000): Promise<Row[]> {
    const seen: Row[] = [];
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const r = this.row("SELECT status, status_reason FROM run WHERE id = ?", run)!;
      if (["completed", "failed", "cancelled"].includes(r.status)) return seen;
      if (r.status === "paused") throw new Failed(`run paused: ${r.status_reason}`);
      for (const a of await this.pending()) {
        seen.push(a);
        await this.decide(a, decision);
      }
      await sleep(30);
    }
    throw new Failed("run did not finish in time");
  }
  steps(run: string, tool?: string) {
    return this.rows("SELECT * FROM step WHERE run_id = ? AND kind = 'tool' ORDER BY seq", run)
      .filter((s) => !tool || s.tool === tool)
      .map(
        (s) =>
          ({
            ...s,
            input: JSON.parse(s.input_json),
            output: s.output_json ? JSON.parse(s.output_json) : null,
          }) as Row,
      );
  }
  reply(session: string) {
    const m = this.rows(
      "SELECT parts_json FROM message WHERE session_id = ? AND role = 'assistant' ORDER BY seq DESC LIMIT 1",
      session,
    )[0];
    return m
      ? (JSON.parse(m.parts_json) as Row[])
          .filter((p) => p.type === "text")
          .map((p) => p.text)
          .join("\n")
      : "";
  }
  file(p: string, ws?: string) {
    const f = path.join(this.data, "workspaces", ws ?? this.#ws, "files", p);
    return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
  }
  async upload(p: string, text: string, ws?: string) {
    await this.api("POST", `${ws ?? (await this.ws())}/files`, {
      path: "files/" + p,
      base64: Buffer.from(text).toString("base64"),
      mine: true,
    });
  }
  promptLog() {
    return fs.existsSync(this.prompts) ? fs.readFileSync(this.prompts, "utf8") : "";
  }
  modelCalls() {
    return this.promptLog().split("\n").filter(Boolean).length;
  }
  /** Every place on disk where the text appears, database bytes included. */
  findOnDisk(text: string) {
    const out: string[] = [],
      low = text.toLowerCase();
    const walk = (dir: string) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, d.name);
        if (d.isDirectory()) walk(f);
        else if (d.isFile() && fs.readFileSync(f).toString("latin1").toLowerCase().includes(low))
          out.push(path.relative(this.data, f));
      }
    };
    walk(this.data);
    return out;
  }
  setClock(iso: string) {
    fs.writeFileSync(this.clock, String(Date.parse(iso)));
  }
}

/** What a scripted model needs: the newest request, and what has happened since. Derived only from the prompt, so it survives restarts. */
export function read(r: ModelRequest) {
  const text = (m: any) => (m.parts[0]?.type === "text" ? (m.parts[0].text as string) : "");
  let i = r.messages.length - 1;
  while (
    i >= 0 &&
    !(r.messages[i]!.role === "user" && !text(r.messages[i]).startsWith("[System note]"))
  )
    i--;
  const after = r.messages.slice(i + 1),
    results = after
      .filter((m) => m.role === "tool")
      .flatMap((m) => m.parts as any[])
      .map((p) => ({ name: p.name as string, output: p.output as string, isError: !!p.isError }));
  return {
    user: text(r.messages[i]),
    turn: after.filter((m) => m.role === "assistant").length,
    results,
    last: results.at(-1),
    everything: r.system + JSON.stringify(r.messages),
  };
}
export const call = (name: string, input: unknown = {}) => ({ calls: [{ name, input }] });
/** One call per turn, then a closing line. */
export const inOrder = (r: ModelRequest, list: [string, unknown][], end = "Finished.") => {
  const { turn } = read(r);
  return turn < list.length ? call(...list[turn]!) : { text: end };
};
