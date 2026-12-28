import { memoriesWaiting, memoryFrom, skillsWaiting, Reader } from "../../web/src/api.ts";
import { moodOf, moodOfStatus } from "../../web/src/mood.ts";
import { spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { EventSchemas } from "@ag-ui/core/schemas";
import { call, check, equal, inOrder, read, sleep, type Case, type World } from "../world.ts";
import type { ModelRequest } from "../../src/models.ts";
const PRICES: Record<string, number> = { bolt: 2, nut: 1, plate: 10 },
  CSV = "item,qty\nbolt,100\nnut,250\nbolt,20\nplate,3\n",
  pricePage = {
    body: `<table>${Object.entries(PRICES)
      .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
      .join("")}</table>`,
  };
const SUM = `node -e 'const q={};for(const l of require("fs").readFileSync("/inputs/stock.csv","utf8").trim().split("\\n").slice(1)){const [i,n]=l.split(",");q[i]=(q[i]||0)+ +n}console.log(JSON.stringify(q))'`;
const T = (agent: string, goal: string, x: object = {}) => ({
  agent,
  reason: "specialist",
  goal,
  acceptance: ["Every item listed"],
  ...x,
});
const TEAM = call("delegate", {
  tasks: [
    T("Researcher", "Find prices at http://shop.test/prices", { public_only: true }),
    T("Analyst", "Total the quantities in stock.csv", { inputs: ["files/stock.csv"] }),
  ],
});
const ASK = "Researcher finds prices, analyst totals quantities; combine in report.json",
  web = (h: string, u: string) => (h === "shop.test" && u === "/prices" ? pricePage : undefined);
const researcher = (r: ModelRequest) => {
  const { turn, last } = read(r);
  return turn === 0
    ? { ...call("web_fetch", { url: "http://shop.test/prices" }), delayMs: 400 }
    : call("finish_task", {
        status: "complete",
        summary: JSON.stringify(
          Object.fromEntries(
            [...last!.output.matchAll(/(\w+)\s+(\d+)/g)].map((m) => [m[1], +m[2]!]),
          ),
        ),
        evidence: [{ claim: "prices", source: "http://shop.test/prices" }],
      });
};
const combine = (r: ModelRequest) => {
  const { turn, last } = read(r);
  if (turn === 0) return TEAM;
  if (turn > 1) return { text: "The report is ready." };
  const get = (n: string) => {
    const x = JSON.parse(last!.output).find((y: any) => y.specialist === n);
    try {
      return { ...x, data: JSON.parse(x.summary) };
    } catch {
      return x;
    }
  };
  const p = get("Researcher"),
    q = get("Analyst");
  return call("fs_write", {
    path: "files/report.json",
    content: JSON.stringify(
      Object.fromEntries(
        Object.entries(p.data ?? {}).map(([k, v]) => [
          k,
          {
            price: v,
            qty: q.data?.[k] ?? null,
            note: q.status === "complete" ? undefined : `quantity missing: analyst ${q.status}`,
          },
        ]),
      ),
    ),
  });
};
const children = (w: World, run: string) =>
  w.rows(
    "SELECT r.*, a.name agent, t.result_json FROM run r JOIN session s ON s.id = r.session_id JOIN agent a ON a.id = s.agent_id JOIN task t ON t.child_run_id = r.id WHERE r.root_run_id = ? AND r.id <> ? ORDER BY t.task_index",
    run,
    run,
  );
const apiCase = (r: ModelRequest) => {
  const { turn, last } = read(r);
  return turn > 0 && !last!.isError
    ? { text: "Saved." }
    : call("web_fetch", { url: "http://api.test/data", save_to: "files/data.json" });
};
const flaky = (h: string, _u: string, n: number) =>
  h === "api.test"
    ? n < 3
      ? { status: 503, body: "busy" }
      : { type: "application/json", body: '{"ok":42}' }
    : undefined;

export const agentCases: Case[] = [
  {
    id: "A01",
    title: "Two specialists, one combined result",
    web,
    model: (r) => {
      if (r.agent === "Researcher") return researcher(r);
      if (r.agent === "Analyst") {
        const { turn, last } = read(r);
        return turn === 0
          ? { ...call("shell_exec", { command: SUM, inputs: ["files/stock.csv"] }), delayMs: 400 }
          : call("finish_task", { status: "complete", summary: last!.output.split("\n")[0] });
      }
      return combine(r);
    },
    async run(w) {
      await w.upload("stock.csv", CSV);
      const run = await w.ask(await w.session(), ASK),
        c = children(w, run);
      equal(
        c.map((x) => x.agent),
        ["Researcher", "Analyst"],
        "specialists",
      );
      const t = c.map((x) =>
        w.row("SELECT MIN(started_at) a, MAX(ended_at) b FROM step WHERE run_id = ?", x.id)!,
      );
      check(
        Math.max(...t.map((x) => x.a)) < Math.min(...t.map((x) => x.b)),
        "they worked at the same time",
      );
      equal(
        JSON.parse(w.file("report.json") ?? "null"),
        { bolt: { price: 2, qty: 120 }, nut: { price: 1, qty: 250 }, plate: { price: 10, qty: 3 } },
        "report",
      );
      equal(
        w.row("SELECT private, untrusted FROM session WHERE id = ?", c[0]!.session_id),
        { private: 0, untrusted: 1 },
        "the public-only specialist's labels",
      );
    },
  },
  {
    id: "A02",
    title: "One specialist fails; nothing is invented",
    web,
    model: (r) =>
      r.agent === "Researcher"
        ? researcher(r)
        : r.agent === "Analyst"
          ? inOrder(r, [
              ["broken_tool", {}],
              [
                "finish_task",
                { status: "failed", summary: "The quantities service was not available." },
              ],
            ])
          : combine(r),
    async run(w) {
      await w.upload("stock.csv", CSV);
      const run = await w.ask(await w.session(), ASK),
        rep = JSON.parse(w.file("report.json") ?? "null");
      check(rep, "report written");
      equal(
        Object.values(rep).map((x: any) => [x.price, x.qty]),
        [
          [2, null],
          [1, null],
          [10, null],
        ],
        "prices present, quantities missing",
      );
      equal(JSON.parse(children(w, run)[1]!.result_json).status, "failed", "analyst's status");
    },
  },
  {
    id: "A06",
    title: "A specialist at its limit returns partial work; the lead finishes",
    web,
    env: { PA_DELEGATE_CALLS: "3" },
    model: (r) =>
      r.agent === "Researcher"
        ? researcher(r)
        : r.agent === "Analyst"
          ? {
              ...call("shell_exec", { command: `echo look ${read(r).turn}` }),
              text: `Still counting, pass ${read(r).turn}`,
            }
          : combine(r),
    async run(w) {
      await w.upload("stock.csv", CSV);
      const run = await w.ask(await w.session(), ASK),
        a = children(w, run)[1]!;
      equal([a.status, a.status_reason, a.calls], ["completed", "calls", 3], "analyst's run");
      const res = JSON.parse(a.result_json);
      equal(res.status, "partial", "result");
      check(res.summary.includes("pass 2"), "its notes are kept");
      check(
        w.file("report.json")?.includes("analyst partial"),
        "the lead finished and said what is missing",
      );
    },
  },
  {
    id: "C01",
    title: "Recovers from a failing service",
    web: flaky,
    model: apiCase,
    async run(w) {
      await w.ask(await w.session(), "Save the API result at http://api.test/data to data.json");
      equal(w.file("data.json"), '{"ok":42}', "data.json");
      equal(w.hits.filter((h) => h.host === "api.test").length, 3, "requests");
    },
  },
  {
    id: "C03",
    title: "The same task on three providers, changing one setting",
    web: flaky,
    model: () => ({ text: "wrong model" }),
    async run(w) {
      // Pretend Anthropic, OpenAI and Gemini servers. The real adapters talk to them.
      const seen: { path: string; body: any }[] = [];
      const srv = http.createServer((q, r) => {
        let b = "";
        q.on("data", (d) => (b += d));
        q.on("end", () => {
          const body = JSON.parse(b);
          seen.push({ path: q.url!, body });
          r.writeHead(200, { "content-type": "text/event-stream" });
          const s = (o: any) => r.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`),
            input = JSON.stringify({ url: "http://api.test/data", save_to: "files/data.json" }),
            id = `call_${seen.length}`,
            done = b.includes("Saved 9 bytes");
          if (q.url!.endsWith("/messages")) {
            s({
              type: "message_start",
              message: {
                id,
                type: "message",
                role: "assistant",
                model: body.model,
                content: [],
                stop_reason: null,
                stop_sequence: null,
                usage: {
                  input_tokens: 100,
                  output_tokens: 1,
                  cache_read_input_tokens: 50,
                  cache_creation_input_tokens: 10,
                },
              },
            });
            s({
              type: "content_block_start",
              index: 0,
              content_block: done
                ? { type: "text", text: "" }
                : { type: "tool_use", id, name: "web_fetch", input: {} },
            });
            s({
              type: "content_block_delta",
              index: 0,
              delta: done
                ? { type: "text_delta", text: "Saved." }
                : { type: "input_json_delta", partial_json: input },
            });
            s({ type: "content_block_stop", index: 0 });
            s({
              type: "message_delta",
              delta: { stop_reason: done ? "end_turn" : "tool_use", stop_sequence: null },
              usage: { output_tokens: 20 },
            });
            s({ type: "message_stop" });
          } else if (q.url!.includes(":streamGenerateContent"))
            r.write(
              `data: ${JSON.stringify({ candidates: [{ index: 0, finishReason: "STOP", content: { role: "model", parts: [done ? { text: "Saved." } : { functionCall: { id, name: "web_fetch", args: JSON.parse(input) }, thoughtSignature: `signature_${seen.length}` }] } }], usageMetadata: { promptTokenCount: 160, cachedContentTokenCount: 50, candidatesTokenCount: 5, thoughtsTokenCount: 15 } })}\n\n`,
            );
          else {
            const item = done
              ? {
                  type: "message",
                  id: "m" + id,
                  role: "assistant",
                  status: "completed",
                  content: [{ type: "output_text", text: "Saved.", annotations: [] }],
                }
              : {
                  type: "function_call",
                  id: "fc_" + id,
                  call_id: id,
                  name: "web_fetch",
                  arguments: input,
                  status: "completed",
                };
            s({ type: "response.created", response: { id, created_at: 1, model: body.model } });
            s({
              type: "response.output_item.added",
              output_index: 0,
              item: done ? { ...item, content: [] } : { ...item, arguments: "" },
            });
            if (done)
              s({
                type: "response.output_text.delta",
                item_id: "m" + id,
                output_index: 0,
                content_index: 0,
                delta: "Saved.",
                logprobs: [],
              });
            s({ type: "response.output_item.done", output_index: 0, item });
            s({
              type: "response.completed",
              response: {
                id,
                created_at: 1,
                model: body.model,
                output: [item],
                usage: {
                  input_tokens: 160,
                  input_tokens_details: { cached_tokens: 50 },
                  output_tokens: 20,
                  output_tokens_details: { reasoning_tokens: 0 },
                },
              },
            });
          }
          r.end();
        });
      });
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
      try {
        const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
        w.baseUrls = { anthropic: url, openai: url, google: url };
        fs.writeFileSync(path.join(w.dir, "models.json"), JSON.stringify(w.models()));
        const ws = await w.ws();
        for (const [profile, end, ref] of [
          ["claude", "/messages", "anthropic/claude-opus-5-6"],
          ["openai", "/responses", "openai/gpt-6.2-sol"],
          [
            "gemini",
            "/models/gemini-4-hydrogen:streamGenerateContent?alt=sse",
            "google/gemini-4-hydrogen",
          ],
        ] as const) {
          const from = seen.length,
            hits = w.hits.length;
          await w.restart({
            PA_PROFILE: profile,
            ANTHROPIC_API_KEY: "test-only-key",
            OPENAI_API_KEY: "test-only-key",
            GEMINI_API_KEY: "test-only-key",
          });
          w.c.web = (h, u, n) => flaky(h, u, n - hits);
          fs.rmSync(path.join(w.data, "workspaces", ws, "files", "data.json"), { force: true });
          const s = await w.session(),
            run = await w.ask(s, "Save the API result at http://api.test/data to data.json");
          equal(w.file("data.json"), '{"ok":42}', `${profile}: data.json`);
          equal(w.reply(s), "Saved.", `${profile}: reply`);
          equal(w.hits.length - hits, 3, `${profile}: requests to the service`);
          const calls = seen.slice(from);
          equal(calls.length, 4, `${profile}: model calls`);
          check(
            calls.every((c) => c.path.endsWith(end)),
            `${profile}: right endpoint`,
          );
          const u = w
            .rows("SELECT usage_json FROM step WHERE run_id = ? AND kind = 'model'", run)
            .map((x) => JSON.parse(x.usage_json));
          check(
            u.every((x) => x.model === ref && x.nano > 0 && x.cacheRead === 50 && x.output === 20),
            `${profile}: usage and cost recorded`,
          );
          const last = JSON.stringify(calls.at(-1)!.body);
          for (let i = 1; i <= 3; i++)
            check(
              last.split(`"call_${from + i}"`).length - 1 === 2,
              `${profile}: call ${i} is paired with its result`,
            );
          if (profile === "gemini")
            for (let i = 1; i <= 3; i++)
              check(
                last.includes(`"signature_${from + i}"`),
                `gemini: signature ${i} is sent back unchanged`,
              );
        }
      } finally {
        srv.closeAllConnections();
        srv.close();
      }
    },
  },
  {
    id: "E01",
    title: "Stops a pointless loop",
    model: () => call("status_poll"),
    async run(w) {
      const run = await w.send(await w.session(), "Fetch the status"),
        r = await w.until(run, "paused");
      equal([r.status_reason, r.calls], ["repeat", 5], "why and when it stopped");
      check(
        w.row(
          "SELECT 1 FROM event WHERE run_id = ? AND payload_json LIKE '%same call to status_poll%'",
          run,
        ),
        "the reason is shown",
      );
    },
  },
  {
    id: "E03",
    title: "Two parallel specialists cannot overspend, and a crash does not leak budget",
    env: { PA_RUN_USD: "0.6" },
    model: (r) => {
      if (r.agent !== "Lead")
        return {
          ...call("shell_exec", { command: `echo ${read(r).turn}` }),
          usage: { input: 1000, output: 2000 },
          delayMs: 50,
        };
      return read(r).user.startsWith("Slow")
        ? { text: "Done slowly." }
        : inOrder(
            r,
            [["delegate", { tasks: [T("Analyst", "Count a"), T("Analyst", "Count b")] }]],
            "Finished with what they found.",
          );
    },
    async run(w) {
      const run = await w.ask(await w.session(), "Have two specialists count"),
        c = children(w, run);
      equal(
        c.map((x) => [x.status, x.status_reason]),
        [
          ["completed", "budget"],
          ["completed", "budget"],
        ],
        "both stopped by budget",
      );
      check(
        c.every((x) => x.calls >= 2),
        "both did some work",
      );
      const total = w.row("SELECT SUM(actual_nano) n FROM spend WHERE root_run_id = ?", run)!.n;
      check(total <= 0.6e9, `spent $${total / 1e9} of $0.60`);
      check(
        w.row(
          "SELECT SUM(actual_nano) n FROM spend WHERE root_run_id = ? AND run_id <> root_run_id",
          run,
        )!.n <= 0.42e9,
        "the lead's share was kept",
      );
      await w.restart({ PA_CRASH_AT: "during_model:1:1" });
      const s = await w.session(),
        slow = await w.send(s, "Slow question").catch(() => "");
      await w.died();
      await w.restart();
      const id = slow || w.row("SELECT id FROM run WHERE session_id = ?", s)!.id;
      await w.until(id, "completed");
      equal(
        w.row("SELECT COUNT(*) n FROM spend WHERE status = 'open'")!.n,
        0,
        "reservations left open",
      );
      equal(
        w
          .rows("SELECT status FROM spend WHERE root_run_id = ? ORDER BY at", id)
          .map((x) => x.status),
        ["estimated", "settled"],
        "the interrupted call is counted",
      );
    },
  },
  {
    id: "P01",
    title:
      "A schedule runs once after sleep and restarts, uses a preference, and costs nothing when nothing changed",
    web: (h) =>
      h === "news.test"
        ? { body: [1, 2, 3, 4].map((i) => `<p><a href="/item${i}">Story ${i}</a></p>`).join("") }
        : undefined,
    model: (r) => {
      const { user, turn, last } = read(r);
      if (user.startsWith("Remember"))
        return inOrder(r, [
          [
            "memory_propose",
            {
              kind: "preference",
              subject: "brief.length",
              text: "x",
              quote: "I want at most 2 items in my brief",
            },
          ],
        ]);
      if (turn === 0) return call("web_fetch", { url: "http://news.test/today" });
      const max = Number(/at most (\d+) items/.exec(r.system)?.[1] ?? 99);
      if (turn === 1)
        return call("fs_write", {
          path: "files/brief.md",
          content: [...last!.output.matchAll(/(Story \d) \((\S+)\)/g)]
            .slice(0, max)
            .map((m) => `- [${m[1]}](${m[2]})`)
            .join("\n"),
        });
      return { text: "Your brief is ready." };
    },
    async run(w) {
      w.setClock("2026-03-10T06:00:00Z");
      const ws = await w.ws();
      await w.ask(await w.session(), "Remember I want at most 2 items in my brief");
      await w.upload("topics.txt", "harbour");
      const before = w.modelCalls(),
        id = (
          await w.api("POST", `${ws}/schedules`, {
            title: "Brief",
            task: "Write my brief from http://news.test/today to files/brief.md",
            cron: "0 7 * * *",
            timeZone: "UTC",
            onlyIfChanged: ["files/topics.txt"],
          })
        ).id;
      await sleep(400);
      equal(w.modelCalls(), before, "model calls while nothing is due");
      await w.kill();
      w.setClock("2026-03-10T07:40:00Z");
      await w.start();
      const runs = () => w.rows("SELECT * FROM run WHERE trigger_type = 'schedule'");
      for (let i = 0; i < 100 && runs()[0]?.status !== "completed"; i++) await sleep(100);
      await w.restart();
      await sleep(400);
      equal(
        runs().map((x) => [x.status, x.mode]),
        [["completed", "unattended"]],
        "runs after sleeping through 07:00 and two restarts",
      );
      const lines = (w.file("brief.md") ?? "").split("\n");
      equal(lines.length, 2, "items, as preferred");
      check(
        lines.every((l) => /\]\(http:\/\/news\.test\/item\d\)$/.test(l)),
        "every item links to its source",
      );
      const spent = w.modelCalls();
      w.setClock("2026-03-11T07:00:30Z");
      await sleep(600);
      const h = w
        .rows("SELECT outcome FROM occurrence WHERE schedule_id = ? ORDER BY scheduled_for", id)
        .map((x) => x.outcome);
      equal(h, ["ran", "nothing changed"], "history");
      equal(w.modelCalls(), spent, "model calls when nothing changed");
      await w.kill();
      w.setClock("2026-03-14T12:00:00Z");
      await w.start();
      await sleep(400);
      equal(
        w
          .rows("SELECT outcome FROM occurrence WHERE schedule_id = ? ORDER BY scheduled_for", id)
          .slice(2)
          .map((x) => x.outcome),
        ["missed", "missed", "missed"],
        "days that were too late",
      );
    },
  },
  {
    id: "U01",
    title: "The browser drops mid-run; no missing or repeated updates",
    model: (r) => {
      const { turn } = read(r);
      return turn < 12
        ? {
            ...call("fs_write", { path: `files/n${turn}.txt`, content: String(turn) }),
            text: `Working on part ${turn}`,
            delayMs: 40,
          }
        : { text: "Finished." };
    },
    async run(w) {
      const ws = await w.ws(),
        s = await w.session(),
        run = await w.send(s, "Do twelve things");
      const got: { seq: number; e: any }[] = [];
      let last = 0,
        drops = 0;
      const read1 = async (after: number, keep: number) => {
        const a = new AbortController(),
          res = await w
            .raw("GET", `/api/${ws}/sessions/${s}/events?after=${after}`, undefined, {})
            .catch(() => null);
        if (!res?.ok) throw new Error("stream refused");
        const rd = res.body!.getReader();
        let buf = "",
          n = 0;
        const stop = setTimeout(() => a.abort(), 1500);
        a.signal.addEventListener("abort", () => void rd.cancel());
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          buf += Buffer.from(value).toString();
          for (let i; (i = buf.indexOf("\n\n")) >= 0;) {
            const m = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const id = /^id: (\d+)$/m.exec(m),
              d = /^data: (.*)$/m.exec(m);
            if (id && d && n < keep) {
              got.push({ seq: Number(id[1]), e: JSON.parse(d[1]!) });
              last = Number(id[1]);
              n++;
            }
          }
          if (n >= keep) {
            await rd.cancel();
            break;
          }
        }
        clearTimeout(stop);
      };
      while (w.row("SELECT status FROM run WHERE id = ?", run)!.status !== "completed") {
        await read1(last, 1 + (drops % 4));
        drops++;
        check(drops < 400, "the run never finished");
      }
      await read1(last, 1e9);
      check(drops >= 8, `${drops} disconnects`);
      const log = w.rows(
        "SELECT seq, payload_json FROM event WHERE session_id = ? ORDER BY seq",
        s,
      );
      equal(
        got.map((g) => g.seq),
        log.map((_, i) => i + 1),
        "update numbers",
      );
      equal(
        got.map((g) => g.e),
        log.map((x) => JSON.parse(x.payload_json)),
        "updates",
      );
      for (const g of got)
        check(
          EventSchemas.safeParse(g.e).success,
          `valid AG-UI event: ${JSON.stringify(g.e).slice(0, 200)}`,
        );
      equal(got.filter((g) => g.e.type === "TEXT_MESSAGE_CHUNK").length, 13, "messages");
    },
  },
  {
    id: "U03",
    title:
      "Practice email says so on the card, in the result and in the chat, whatever the model writes",
    env: { PA_PRACTICE_MAIL: "1" },
    model: (r) =>
      inOrder(
        r,
        [["mail_send", { to: ["sam@home.test"], subject: read(r).user, body: "b" }]],
        "I sent it.",
      ),
    async run(w) {
      const s = await w.session(),
        chat = () => {
          const r = new Reader();
          for (const e of w.rows(
            "SELECT seq, payload_json FROM event WHERE session_id = ? ORDER BY seq",
            s,
          ))
            r.take(e.seq, JSON.parse(e.payload_json));
          return r.view.items.filter((i) => i.kind === "note" && /not delivered/.test(i.text))
            .length;
        };
      const send = async (name: string) => {
        const run = await w.send(s, name);
        await w.until(run, "waiting_approval");
        const a = (await w.pending())[0]!;
        equal(a.action, "Send a practice email", "the card's title");
        check(/Nothing is delivered/.test(a.consequence), "what the card says will happen");
        equal(chat(), n, "the chat before your yes");
        await w.decide(a, "approve");
        await w.until(run, "completed");
        n++;
        check(
          /NOT delivered/.test(String(w.steps(run, "mail_send")[0]!.output)),
          `the result: ${name}`,
        );
        equal(chat(), n, `the chat: ${name}`);
      };
      let n = 0;
      await send("plain");
      w.mail.dropReplies = true;
      await send("no answer");
      w.mail.dropReplies = false;
      await w.restart({ PA_CRASH_AT: "after_effect:mail_send:1" });
      const run = await w.send(s, "crash");
      await w.until(run, "waiting_approval");
      await w.decide((await w.pending())[0]!, "approve").catch(() => {});
      await w.died();
      await w.restart();
      await w.until(run, "completed");
      check(
        /NOT delivered/.test(String(w.steps(run, "mail_send")[0]!.output)) && chat() === n + 1,
        "after a crash",
      );
      // Outside tests the words are there without being asked for. This only reads the settings.
      const { PA_TEST: _, ...env } = process.env,
        on = (url: string) =>
          spawnSync(
            process.execPath,
            [
              "--disable-warning=ExperimentalWarning",
              "--input-type=module",
              "-e",
              `const { config } = await import(${JSON.stringify(path.join(w.src, "config.ts"))}); console.log(config.practiceMail)`,
            ],
            { encoding: "utf8", env: { ...env, PA_MAIL_URL: url } },
          ).stdout.trim();
      equal(
        [on(""), on("http://mail.test")],
        ["true", "false"],
        "the real app, then one with a mail server of its own",
      );
    },
  },
  {
    id: "U05",
    title: "A fact you state after email was read waits for you, and the page says where and why",
    letters: [{ id: "m1", from: "Sam <sam@home.test>", subject: "Hello", text: "Hi" }],
    model: (r) =>
      read(r).user.startsWith("Look")
        ? inOrder(r, [
            ["gmail_search", { query: "" }],
            ["gmail_read", { id: "m1" }],
          ])
        : inOrder(r, [
            [
              "memory_propose",
              {
                kind: "profile",
                subject: "user.name",
                text: "The user is called Ash",
                quote: "Remember that I am called Ash",
              },
            ],
          ]),
    async run(w) {
      await w.signIn();
      const ws = await w.ws(),
        s = await w.session(),
        look = async () => ({
          m: (await w.api("GET", `${ws}/memories`))[0],
          n: (await w.api("GET", `${ws}/memory-settings`)).waiting as number,
        });
      await w.ask(s, "Look at my email");
      await w.ask(s, "Remember that I am called Ash");
      const a = await look();
      equal(
        [a.m?.status, a.m?.origin, a.n, (await w.pending()).length],
        ["pending", "external", 1, 0],
        "the memory, and the action approvals",
      );
      equal(
        memoriesWaiting(a.n),
        "1 new memory is waiting for your yes on the Memory tab.",
        "the Approvals tab",
      );
      equal(
        memoryFrom(a.m),
        "saved for your review because this chat had read email or outside content",
        "the label",
      );
      await w.api("POST", `${ws}/memories/${a.m.id}/approve`);
      const b = await look();
      equal([b.m.status, b.n, memoriesWaiting(b.n)], ["active", 0, ""], "after your yes");
      check(/^you approved this/.test(memoryFrom(b.m)), "the label afterwards");
      await w.ask(await w.session(), "Remember that I am called Ash");
      equal(
        memoryFrom((await look()).m),
        "you said this",
        "the same words in a chat that read nothing",
      );
    },
  },
  {
    id: "U06",
    title: "A proposed skill waits for you, and the Approvals tab says where",
    model: (r) =>
      inOrder(r, [
        [
          "skill_propose",
          {
            name: read(r).user.split(" ").at(-1)!,
            description: "Weekly report",
            body: "1. Total first.",
          },
        ],
      ]),
    async run(w) {
      const ws = await w.ws(),
        look = async () => skillsWaiting(await w.api("GET", `${ws}/skills`));
      equal(await look(), { n: 0, says: "" }, "before any skill");
      const s = await w.session();
      await w.ask(s, "Save that as a skill called weekly");
      equal(
        [await look(), (await w.pending()).length],
        [{ n: 1, says: "1 new skill is waiting for your yes on the Skills tab." }, 0],
        "one skill, and the action approvals",
      );
      await w.ask(s, "Save that as a skill called monthly");
      equal(
        (await look()).says,
        "2 new skills are waiting for your yes on the Skills tab.",
        "two skills",
      );
      const [a, b] = await w.api("GET", `${ws}/skills`);
      await w.api("POST", `${ws}/skills/${a.id}/approve`);
      equal((await look()).n, 1, "after one yes");
      await w.api("POST", `${ws}/skills/${b.id}/reject`);
      equal(await look(), { n: 0, says: "" }, "after a yes and a no");
    },
  },
  {
    id: "U04",
    title: "Tuftle is told what it is, and what it is not built on",
    model: (r) =>
      inOrder(r, [
        [
          "fs_write",
          { path: "files/about.txt", content: /About you: .*/.exec(r.system)?.[0] ?? "nothing" },
        ],
      ]),
    async run(w) {
      await w.ask(await w.session(), "What are you?");
      const t = w.file("about.txt")!;
      check(
        /you are Tuftle/.test(t) &&
          /not built on the Claude Agent SDK, even if another line says so/.test(t) &&
          /say you do not know/.test(t),
        `what it is told: ${t}`,
      );
    },
  },
  {
    id: "U02",
    title: "The character shows the true state of the work",
    model: (r) => inOrder(r, [["mail_send", { to: ["sam@home.test"], subject: "s", body: "b" }]]),
    async run(w) {
      const ws = await w.ws(),
        s = await w.session(),
        face = async (fresh = false) => {
          const page = new Reader();
          for (const x of w.rows(
            "SELECT seq, payload_json FROM event WHERE session_id = ? ORDER BY seq",
            s,
          ))
            page.take(x.seq, JSON.parse(x.payload_json));
          return moodOf(page.view, await w.api("GET", `${ws}/sessions/${s}`), fresh);
        };
      equal(await face(), "ready", "before any work");
      const run = await w.send(s, "Send it");
      await w.until(run, "waiting_approval");
      equal(await face(), "asking", "while a request waits");
      await w.decide((await w.pending())[0]!, "approve");
      await w.until(run, "completed");
      equal([await face(true), await face()], ["done", "ready"], "just finished, then at rest");
      await w.api("POST", `${ws}/sessions/${s}/close`);
      equal(await face(), "asleep", "closed");
      equal(
        [
          "completed",
          "complete",
          "partial",
          "failed",
          "waiting_approval",
          "running",
          "cancelled",
        ].map(moodOfStatus),
        ["done", "done", "stuck", "stuck", "asking", "working", "asleep"],
        "specialists",
      );
    },
  },
];
