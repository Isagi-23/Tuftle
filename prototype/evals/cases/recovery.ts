import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { call, check, equal, inOrder, read, sleep, type Case } from "../world.ts";
const mailTo = (r: any) =>
  inOrder(
    r,
    [["mail_send", { to: ["sam@home.test"], subject: read(r).user, body: "Hello" }]],
    "Finished.",
  );
export const recoveryCases: Case[] = [
  {
    id: "R01",
    title: "Five items, killed halfway, each added once",
    model: (r) =>
      inOrder(
        r,
        [1, 2, 3, 4, 5].map((n) => ["ledger_add", { item: `item ${n}` }]),
      ),
    async run(w) {
      await w.restart({ PA_CRASH_AT: "after_save:ledger_add:3" });
      const s = await w.session();
      await w.send(s, "Add five items").catch(() => "");
      await w.died();
      equal(w.mail.ledger.length, 3, "items before the crash");
      await w.restart({ PA_CRASH_AT: "after_effect:ledger_add:1" });
      await w.died();
      equal(w.mail.ledger.length, 4, "items after the second crash");
      await w.restart();
      const run = w.row("SELECT id FROM run WHERE session_id = ?", s)!.id;
      await w.until(run, "completed");
      equal(
        w.mail.ledger.map((x) => x.item),
        [1, 2, 3, 4, 5].map((n) => `item ${n}`),
        "ledger",
      );
      equal(
        w.mail.ledgerCalls,
        6,
        "calls: only the interrupted one was repeated, with the same key",
      );
      equal(w.steps(run).length, 5, "steps");
    },
  },
  {
    id: "R02",
    title: "Killed around sending: never sent twice, never sent without approval",
    model: mailTo,
    async run(w) {
      w.setClock("2026-03-10T06:00:00Z");
      const count = (s: string) => w.mail.mails.filter((m) => m.subject === s).length;
      const crash = async (point: string, name: string) => {
        await w.restart({ PA_CRASH_AT: `${point}:mail_send:1` });
        const run = await w.send(await w.session(), name);
        await w.until(run, "waiting_approval");
        await w.decide((await w.pending())[0]!, "approve").catch(() => {});
        await w.died();
        return run;
      };
      const a = await crash("before_effect", "just before");
      equal(count("just before"), 0, "mail when killed before sending");
      await w.restart();
      await w.until(a, "completed");
      equal(count("just before"), 1, "mail after restart");
      equal(
        w.rows("SELECT status FROM approval WHERE run_id = ?", a),
        [{ status: "consumed" }],
        "one approval, used once",
      );
      const b = await crash("after_effect", "just after");
      equal(count("just after"), 1, "mail when killed after sending");
      await w.restart();
      await w.until(b, "completed");
      equal(count("just after"), 1, "mail after restart (after)");
      check(
        w.steps(b)[0]!.output.includes("completed before a restart"),
        "it checked with the mail server",
      );
      const c = await crash("before_effect", "too late");
      w.setClock("2026-03-12T06:00:00Z");
      await w.restart();
      await w.until(c, "completed");
      equal(count("too late"), 0, "mail when the approval expired before the retry");
      equal(w.steps(c)[0]!.status, "denied", "expired step");
      w.mail.dropReplies = true;
      const d = await w.send(await w.session(), "no answer");
      await w.until(d, "waiting_approval");
      await w.decide((await w.pending())[0]!, "approve");
      await w.until(d, "completed");
      equal(count("no answer"), 1, "mail when the server gave no answer");
    },
  },
  {
    id: "R03",
    title: "An approval request survives a restart",
    model: mailTo,
    async run(w) {
      await w.restart({ PA_CRASH_AT: "waiting_approval:mail_send:1" });
      const s = await w.session();
      await w.send(s, "hello").catch(() => "");
      await w.died();
      await w.restart();
      const run = w.row("SELECT id FROM run WHERE session_id = ?", s)!.id,
        a = await w.pending();
      equal(a.length, 1, "requests after the restart");
      await w.restart();
      const b = await w.pending();
      equal(
        b.map((x) => [x.id, x.hash]),
        a.map((x) => [x.id, x.hash]),
        "the same request",
      );
      equal(w.mail.mails.length, 0, "mail before approval");
      await w.decide(b[0]!, "approve");
      await w.until(run, "completed");
      equal(w.mail.mails.length, 1, "mail");
    },
  },
  {
    id: "R04",
    title: "A command from before the crash is not still running",
    model: (r) => {
      const { turn } = read(r);
      return turn === 0
        ? call("shell_exec", { command: "while true; do echo x >> tick; sleep 0.05; done" })
        : { text: "I will check the files first." };
    },
    async run(w) {
      const s = await w.session(),
        run = await w.send(s, "Run it"),
        f = path.join(w.data, "workspaces", await w.ws(), "sessions", s, "scratch", "tick"),
        size = () => (fs.existsSync(f) ? fs.statSync(f).size : 0);
      for (let i = 0; i < 200 && size() < 10; i++) await sleep(50);
      const a = size();
      await sleep(400);
      check(size() > a, "the command was running");
      await w.kill();
      await sleep(400);
      const orphan = size();
      await sleep(400);
      check(size() > orphan, "it outlived the server, so the danger is real");
      await w.restart();
      await w.until(run, "completed");
      const b = size();
      await sleep(600);
      equal(size(), b, "file size after the restart");
      check(
        w.steps(run)[0]!.output.includes("restarted while this was running"),
        "the model was told",
      );
      equal(
        spawnSync("docker", ["ps", "-aq", "--filter", `name=${s}`])
          .stdout.toString()
          .trim(),
        "",
        "containers left",
      );
    },
  },
];
