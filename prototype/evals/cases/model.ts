// What the page says about the AI model: which one, how it is reached, and whether it works.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { modelLine, modelNews, modelWays } from "../../web/src/api.ts";
import { check, equal, sleep, type Case, type World } from "../world.ts";

const status = async (w: World) => w.api("GET", `${await w.ws()}/model`);
const checkNow = async (w: World) => w.api("POST", `${await w.ws()}/model/check`);
/** Waits for the line in the menu to say this. */
async function says(w: World, want: string, ms = 12_000) {
  let line = "";
  for (let t = 0; t < ms; t += 100) {
    line = modelLine(await status(w));
    if (line === want) return;
    await sleep(100);
  }
  equal(line, want, "the line in the menu");
}
const KEY = "sk-pretend-0123456789-abcdef";
/** A pretend Anthropic that answers as told, and repeats part of the key when it refuses it, as some providers do. */
async function provider(w: World, env: Record<string, string>) {
  const p = { mode: "ok" as "ok" | 401 | 404 | 429 | 503, calls: 0, close: () => {} };
  const srv = http.createServer((q, r) => {
    q.resume().on("end", () => {
      p.calls++;
      if (p.mode !== "ok") {
        r.writeHead(p.mode, { "content-type": "application/json" });
        return void r.end(
          JSON.stringify({
            type: "error",
            error: { type: "error", message: `Refused for ${KEY.slice(0, 16)}***` },
          }),
        );
      }
      const s = (o: any) => r.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
      r.writeHead(200, { "content-type": "text/event-stream" });
      s({
        type: "message_start",
        message: {
          id: "m",
          type: "message",
          role: "assistant",
          model: "x",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      });
      s({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      s({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ready" } });
      s({ type: "content_block_stop", index: 0 });
      s({
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 5 },
      });
      s({ type: "message_stop" });
      r.end();
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  p.close = () => {
    srv.closeAllConnections();
    srv.close();
  };
  w.baseUrls = { anthropic: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1` };
  fs.writeFileSync(path.join(w.dir, "models.json"), JSON.stringify(w.models()));
  await w.restart({ PA_PROFILE: "claude", ...env });
  return p;
}
/** A pretend Claude Code, first on the PATH. The file `mode` says how it behaves. */
async function claude(w: World) {
  const bin = path.join(w.dir, "bin"),
    mode = (m: "in" | "out" | "limit") => fs.writeFileSync(path.join(bin, "mode"), m),
    line = (o: object) => `echo '${JSON.stringify(o)}'`,
    failed = (result: string) =>
      line({ type: "result", subtype: "success", is_error: true, result }) + "; exit 1";
  fs.mkdirSync(bin);
  mode("in");
  fs.writeFileSync(
    path.join(bin, "claude"),
    [
      "#!/bin/sh",
      `mode=$(cat '${bin}/mode')`,
      'if [ "$1" = auth ]; then',
      `  printf x >> '${bin}/asked'`,
      '  if [ "$mode" = out ]; then echo "Login: Expired — log in again"; echo "Email: private@home.test"; exit 1; fi',
      '  echo "Login method: Claude Pro account"; echo "Email: private@home.test"; exit 0',
      "fi",
      "cat > /dev/null",
      `echo call >> '${bin}/calls'`,
      line({ type: "system", subtype: "init", apiKeySource: "none", tools: [], mcp_servers: [] }),
      `if [ "$mode" = out ]; then ${failed("Failed to authenticate: OAuth session expired and could not be refreshed")}; fi`,
      `if [ "$mode" = limit ]; then ${failed("You have hit your usage limit")}; fi`,
      line({
        type: "result",
        subtype: "success",
        is_error: false,
        structured_output: { text: "ready", calls: [] },
        modelUsage: { x: { inputTokens: 10, outputTokens: 5 } },
      }),
    ].join("\n"),
    { mode: 0o755 },
  );
  const m = w.models(),
    plan = { provider: "claude-plan", model: "claude-sonnet-5-6", maxOutput: 2000 };
  fs.writeFileSync(
    path.join(w.dir, "models.json"),
    JSON.stringify({
      ...m,
      profiles: { ...m.profiles, "claude-plan": { lead: plan, worker: plan, helper: plan } },
      prices: { ...m.prices, "claude-sonnet-5-6": m.prices.scripted },
    }),
  );
  await w.restart({
    PA_PROFILE: "claude-plan",
    PATH: `${bin}:${process.env.PATH}`,
    PA_SIGNIN_MS: "200",
  });
  const calls = () => {
    const f = path.join(bin, "calls");
    return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").length - 1 : 0;
  };
  const asked = () => fs.readFileSync(path.join(bin, "asked"), "utf8").length;
  return { mode, calls, asked };
}
const model = () => ({ text: "Hello from the script" });

export const modelCases: Case[] = [
  {
    id: "N01",
    title: "On a Claude plan, the page follows the sign-in without a model call",
    model,
    async run(w) {
      const c = await claude(w);
      equal(modelLine(await status(w)), "Sonnet 5.6 · Claude plan", "the very first answer");
      equal(c.calls(), 0, "model calls to find out");
      check(
        !JSON.stringify(await status(w)).includes("private@home.test"),
        "the account's address is not passed on",
      );
      c.mode("out");
      const run = await w.until(await w.send(await w.session(), "Hello"), "paused");
      equal(run.status_reason, "model_error", "why it paused");
      equal(modelLine(await status(w)), "Claude is not signed in", "at once after a failed call");
      equal(modelNews(await status(w)).run, "claude auth login", "the command to run");
      const before = c.calls();
      await checkNow(w);
      equal(c.calls(), before, "a check while signed out makes no model call");
      c.mode("in");
      // Being signed in again is not proof that calls work, until one does.
      await says(w, "Sonnet 5.6 · Claude plan, not tested yet");
      await checkNow(w);
      equal(modelLine(await status(w)), "Sonnet 5.6 · Claude plan", "after a call that worked");
    },
  },
  {
    id: "N02",
    title: "A used-up Claude plan is shown until a call works again",
    model,
    async run(w) {
      const c = await claude(w);
      await says(w, "Sonnet 5.6 · Claude plan");
      c.mode("limit");
      equal(modelLine(await checkNow(w)), "Claude plan limit reached", "at the limit");
      // The sign-in is asked about again meanwhile, and is still good. That says nothing about the limit.
      for (const n = c.asked(); c.asked() < n + 3; await sleep(50))
        equal(modelLine(await status(w)), "Claude plan limit reached", "though still signed in");
      c.mode("in");
      equal(modelLine(await checkNow(w)), "Sonnet 5.6 · Claude plan", "after the reset");
    },
  },
  {
    id: "N03",
    title: "An API key is called working only after a call, and no part of it reaches the page",
    model,
    async run(w) {
      const p = await provider(w, { ANTHROPIC_API_KEY: KEY });
      try {
        const seen: unknown[] = [],
          look = async (s: Promise<any>) => {
            const m = await s;
            seen.push(m);
            return modelLine(m);
          };
        equal(await look(status(w)), "Opus 5.6 · API key, not tested yet", "a key never used");
        equal(p.calls, 0, "calls made only by looking");
        for (const [mode, want] of [
          ["ok", "Opus 5.6 · API key"],
          [401, "Anthropic key refused"],
          [429, "Anthropic limit reached"],
          [404, "Opus 5.6 not available"],
          [503, "Anthropic did not answer"],
          ["ok", "Opus 5.6 · API key"],
        ] as const) {
          p.mode = mode;
          equal(await look(checkNow(w)), want, `after the provider said ${mode}`);
        }
        equal(p.calls, 6, "one call for each check");
        p.mode = 401;
        await w.until(await w.send(await w.session(), "Hello"), "paused");
        equal(await look(status(w)), "Anthropic key refused", "after a failed message");
        check(!JSON.stringify(seen).includes(KEY.slice(0, 10)), "no part of the key is sent");
        equal(
          modelWays(await status(w)).map((x) => `${x.name}: ${x.status}`),
          [
            "Anthropic: in use, key added",
            "OpenAI: not set up, needs OPENAI_API_KEY",
            "Google Gemini: not set up, needs GEMINI_API_KEY",
          ],
          "the list of providers",
        );
        const spent = w.rows("SELECT actual_nano n FROM spend WHERE run_id LIKE 'check:%'");
        equal(spent.length, 6, "checks counted in the spending");
        check(spent[0]!.n > 0 && spent[1]!.n === 0, "only an answered check costs money");
      } finally {
        p.close();
      }
    },
  },
  {
    id: "N04",
    title: "A missing key or a wrong profile is named, and a check cannot pass the daily limit",
    model,
    async run(w) {
      const p = await provider(w, {});
      try {
        const m = await checkNow(w);
        equal(modelLine(m), "No Anthropic key", "without a key");
        check(modelNews(m).says.includes("ANTHROPIC_API_KEY="), "it names the line to add");
        await w.restart({ PA_PROFILE: "claude", ANTHROPIC_API_KEY: KEY, PA_DAY_USD: "0.0001" });
        const r = await w.raw("POST", `/api/${await w.ws()}/model/check`, {});
        equal(r.status, 409, "a check past the daily limit");
        await w.restart({ PA_PROFILE: "cluade" });
        const wrong = await status(w);
        equal(modelLine(wrong), "The AI model is not set up", "with a wrong profile name");
        check(modelNews(wrong).says.includes('"cluade"'), "it repeats the wrong name");
        equal(p.calls, 0, "calls made");
      } finally {
        p.close();
      }
    },
  },
  {
    id: "N05",
    title: "The scripted demo says it is not a real model",
    model,
    async run(w) {
      const s = await w.session();
      await w.ask(s, "Hello");
      equal(w.reply(s), "Hello from the script", "the scripted reply");
      equal(modelLine(await status(w)), "Scripted demo, no real model", "the line in the menu");
      const r = await w.raw("POST", `/api/${await w.ws()}/model/check`, {});
      equal(r.status, 409, "a check with nothing to check");
    },
  },
];
