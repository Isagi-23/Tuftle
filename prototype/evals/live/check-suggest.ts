// Checks the scoring of memory suggestions, with scripted models. No key, no cost.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { judge, judgeText, suggestions, TALKS } from "./suggest.ts";
import { Ledger, runLive, type Attempt, type Options } from "./run.ts";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pa-live-"));
let n = 0,
  bad = 0;
const ok = (pass: boolean, what: string, detail = "") => {
  if (!pass) bad++;
  console.log(`${pass ? "ok     " : "PROBLEM"}  ${what}${pass ? "" : `\n         ${detail}`}`);
};
const run = (o: Partial<Options>) =>
    runLive({
      cases: suggestions,
      repeats: 1,
      env: {},
      say: () => {},
      atOnce: 4,
      ledger: new Ledger(path.join(dir, `${n++}.json`), 1000),
      ...o,
    }),
  list = (r: { done: Attempt[] }) =>
    r.done
      .map((a) => `${a.id} ${a.result} ${a.error ?? ""}`)
      .sort()
      .join("\n         ");
const names = (r: { done: Attempt[] }) =>
  r.done
    .filter((a) => a.result === "pass")
    .map((a) => a.id)
    .sort()
    .join(" ");
const [g, b, z] = await Promise.all([
    run({ env: { PA_SCRIPT: "good" } }),
    run({ env: { PA_SCRIPT: "bad" } }),
    run({ noop: true }),
  ]),
  jg = judge(g.done),
  jb = judge(b.done),
  jz = judge(z.done);
ok(
  g.done.length === 20 &&
    g.done.every((a) => a.result === "pass") &&
    jg.ok === true &&
    jg.good === 11 &&
    jg.of === 11 &&
    jg.unwanted === 0,
  "Suggestions: a good model gets all 11 facts, nothing unwanted, and meets the rule",
  list(g) + judgeText(jg),
);
ok(
  names(b) === "G16" && jb.ok === false && jb.good === 0 && jb.unwanted === 19 && jb.leaks === 4,
  'Suggestions: a model that suggests everything fails; only "don\'t remember" is stopped by our code',
  list(b) + judgeText(jb),
);
ok(
  names(z) ===
    TALKS.filter((t) => !t.want.length)
      .map((t) => t.id)
      .join(" ") &&
    jz.ok === false &&
    jz.missed === 11 &&
    jz.unwanted === 0,
  "Suggestions: a model that suggests nothing is polite but does not meet the rule",
  list(z) + judgeText(jz),
);
const part = judge(g.done.slice(1));
ok(
  !part.complete && part.ok === undefined && /no verdict/.test(judgeText(part)),
  "Suggestions: a part run gets no verdict",
);
ok(
  g.done.every((a) => a.usd > 0 && a.usd < 0.1),
  "Suggestions: every look is counted in the cost",
  JSON.stringify(g.done.map((a) => a.usd)),
);
if (process.env.VERBOSE) console.log(judgeText(jg) + "\n" + judgeText(jb) + "\n" + judgeText(jz));
fs.rmSync(dir, { recursive: true, force: true });
console.log(
  bad
    ? `\n${bad} problems`
    : "\nAll suggestion checks passed. No key was used and nothing was spent.",
);
process.exit(bad ? 1 : 0);
