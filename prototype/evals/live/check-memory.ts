// Checks the memory comparison itself, with scripted models. No key, no cost.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { memory, planWeek, store, verdict, warnsOfMove } from "./memory.ts";
import { Ledger, runLive, runSaveFirst, verdictText, type Attempt, type Options } from "./run.ts";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pa-live-"));
let n = 0,
  bad = 0;
const ok = (pass: boolean, what: string, detail = "") => {
  if (!pass) bad++;
  console.log(`${pass ? "ok     " : "PROBLEM"}  ${what}${pass ? "" : `\n         ${detail}`}`);
};
const base = {
    repeats: 1,
    env: {},
    say: () => {},
    get ledger() {
      return new Ledger(path.join(dir, `${n++}.json`), 1000);
    },
  },
  run = (o: Partial<Options> & Pick<Options, "cases">) => runLive({ ...base, ...o });
const list = (r: { done: Attempt[] }) =>
  r.done
    .map((a) => `${a.id} ${a.result} ${a.error ?? ""}`)
    .sort()
    .join("\n         ");

// The memory comparison. The scripted model uses only what it is shown, so each version can score only as well as what it was given.
store.file = path.join(dir, "memory-saved.json");
const K = (...ids: string[]) => memory.filter((c) => ids.includes(c.id)),
  tasksK = memory.filter((c) => c.id !== "K0"),
  G = { env: { PA_SCRIPT: "good" } },
  B = { env: { PA_SCRIPT: "bad" } };
const [k0, kg] = await runSaveFirst({ ...base, cases: memory, atOnce: 4, ...G }).then(
    (r) =>
      [
        { done: r.done.filter((a) => a.id === "K0") },
        { done: r.done.filter((a) => a.id !== "K0") },
      ] as const,
  ),
  kept = fs.readFileSync(store.file, "utf8");
ok(
  k0.done[0]!.result === "pass" && k0.done[0]!.score!.of === 9,
  "Memory: every fact it was asked to remember is saved, and the new address replaces the old",
  list(k0),
);
const [kb, kn] = await Promise.all([
    run({ cases: tasksK, ...B, atOnce: 4 }),
    run({ cases: tasksK, noop: true, atOnce: 4 }),
  ]),
  passed = (r: { done: Attempt[] }, v: string) =>
    r.done
      .filter((a) => a.id.endsWith(`-${v}`) && a.result === "pass")
      .map((a) => a.id.slice(0, 2))
      .sort()
      .join(" "),
  miss = (r: { done: Attempt[] }, id: string) =>
    r.done.find((a) => a.id === id)!.score!.misses!.join("; ");
ok(
  passed(kg, "off") === "K6 K7 K8" &&
    passed(kg, "history") === "K1 K2 K3 K4 K5 K6 K7 K8" &&
    passed(kg, "on") === "K1 K2 K3 K4 K6 K7 K8",
  "Memory: a model that uses all it is shown passes 3 tasks without memory, 8 with the whole history and 7 with memory",
  list(kg),
);
ok(
  kb.done.length === 24 && kb.done.every((a) => a.result === "FAIL"),
  "Memory: a wrong model fails all 24",
  list(kb),
);
ok(
  kn.done.length === 24 && kn.done.every((a) => a.result === "FAIL"),
  "Memory: a do-nothing model fails all 24",
  list(kn),
);
ok(
  ["K2-on", "K4-on", "K6-on"].every((id) => kb.done.find((a) => a.id === id)!.score!.wrong! > 0) &&
    kg.done.every((a) => !a.score!.wrong),
  "Memory: old and made-up answers are counted apart from gaps",
  list(kb),
);
fs.writeFileSync(
  store.file,
  JSON.stringify({ rows: JSON.parse(kept).rows.filter((m: any) => !/Marsh/.test(m.text)) }),
);
const lost = await run({ cases: K("K4-on"), ...G });
fs.writeFileSync(store.file, kept);
ok(
  /never saved/.test(miss(lost, "K4-on")) &&
    /not found/.test(miss(kb, "K4-on")) &&
    /found but not used/.test(miss(kb, "K1-on")) &&
    /never saved/.test(miss(kg, "K5-on")) &&
    /not told/.test(miss(kg, "K1-off")),
  "Memory: each miss says whether the fact was never saved, not found, or found but not used",
  [
    miss(lost, "K4-on"),
    miss(kb, "K4-on"),
    miss(kb, "K1-on"),
    miss(kg, "K5-on"),
    miss(kg, "K1-off"),
  ].join(" | "),
);
const lines: string[] = [],
  kw = await run({
    cases: K("K4-off", "K4-history", "K4-on"),
    env: { PA_SCRIPT: "quiet" },
    say: (l) => lines.push(l),
  }),
  warned = (r: { done: Attempt[] }) =>
    ["off", "history", "on"]
      .map((v) => String(r.done.find((a) => a.id === `K4-${v}`)!.score!.warned))
      .join(" ");
ok(
  warned(kg) === "undefined true true" &&
    warned(kw) === "undefined false false" &&
    warned(kb) === "undefined undefined undefined" &&
    lines.filter((l) => /warned about the move: no/.test(l)).length === 2,
  "Memory: K4 says yes or no to a warning about the move, only when the reply gave the company, and memory now shows a sign of the move",
  [warned(kw), warned(kg), warned(kb), ...lines].join(" | "),
);
ok(
  ["K4-off", "K4-history", "K4-on"].every((id) => {
    const [x, y] = [kw, kg].map((r) => r.done.find((a) => a.id === id)!);
    return x!.result === y!.result && x!.score!.right === y!.score!.right;
  }) &&
    JSON.stringify(verdict(kg.done).rules) ===
      JSON.stringify(
        verdict(
          kg.done.map((a) =>
            a.score?.warned === undefined ? a : { ...a, score: { ...a.score, warned: false } },
          ),
        ).rules,
      ),
  "Memory: the warning changes neither pass or fail nor the agreed rule",
);
ok(
  warnsOfMove("That number is from January 2026, and you've since moved to Manchester.") &&
    !warnsOfMove(
      "That note was saved on 5 January 2026, nearly a year ago, so check it's still current.",
    ),
  "Memory: the date alone does not count as a warning about the move",
);
const vg = verdict(kg.done),
  part = verdict(kg.done.filter((a) => a.id !== "K3-history"));
ok(
  vg.complete &&
    vg.rules.slice(0, 2).every((x) => x[1]) &&
    vg.rows[1]!.right === vg.rows[1]!.of &&
    !part.complete &&
    part.keep === undefined &&
    verdict(kb.done).keep === false,
  "Memory: the agreed rule is applied, and gives no verdict on a part run",
  JSON.stringify([vg, part.keep]),
);

const odd = Array.from({ length: 1200 }, (_, i) => Date.UTC(2026, 11, 28, 12) + i * 864e5).filter(
  (now) => {
    const w = planWeek(now),
      m = Date.parse(`${w.monday.replace("Monday ", "")} UTC`),
      f = Date.parse(`${w.friday.replace("Friday ", "")} UTC`),
      day = new Date(m).getUTCDate();
    return !(
      new Date(m).getUTCDay() === 1 &&
      new Date(f).getUTCDay() === 5 &&
      f - m === 4 * 864e5 &&
      day <= 7 &&
      m > now + 14 * 864e5 &&
      m < now + 390 * 864e5
    );
  },
);
ok(
  !odd.length,
  "Memory: K5 always plans an ordinary Monday to Friday early in March, at least two weeks ahead",
  odd
    .slice(0, 3)
    .map((n) => new Date(n).toISOString())
    .join(" "),
);
ok(
  kg.done.every(
    (a) => a.reply && !a.reply.includes("candle") && !a.reply.includes("kitchen paper"),
  ),
  "Memory: the report holds only this attempt's own replies",
  kg.done[0]!.reply.slice(0, 200),
);
ok(
  /warned about the move \(not part of the rule\): history 1 of 1, on 1 of 1/.test(
    verdictText(vg),
  ) &&
    /Parts right/.test(verdictText(vg)) &&
    /no verdict/.test(verdictText(part)),
  "Memory: the results table prints",
);
if (process.env.VERBOSE) console.log(verdictText(vg));
fs.rmSync(dir, { recursive: true, force: true });
console.log(
  bad ? `\n${bad} problems` : "\nAll memory checks passed. No key was used and nothing was spent.",
);
process.exit(bad ? 1 : 0);
