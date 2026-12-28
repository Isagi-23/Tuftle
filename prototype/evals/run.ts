// Usage: node evals/run.ts [--noop] [--src <folder>] [--json <file>] [CASE ...]
import fs from "node:fs";
import os from "node:os";
import { cases } from "./cases/index.ts";
import { World } from "./world.ts";
const args = process.argv.slice(2),
  take = (n: string) => {
    const i = args.indexOf(n);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  },
  noop = args.includes("--noop"),
  src = take("--src"),
  json = take("--json"),
  ids = args.filter((a) => !a.startsWith("--"));
const todo = cases.filter((c) => !ids.length || ids.includes(c.id)),
  results: { id: string; title: string; pass: boolean; ms: number; error?: string }[] = [],
  t0 = Date.now();
if (
  new Set(cases.map((c) => c.id)).size !== cases.length ||
  ids.some((i) => !cases.some((c) => c.id === i))
)
  throw new Error("Unknown or repeated case");
const SLOW = ["R02", "P01", "C03", "R01", "G03", "E03", "K06", "H15", "H12"],
  queue = [...todo].sort((a, b) => Number(SLOW.includes(b.id)) - Number(SLOW.includes(a.id))),
  LIMIT = 150_000;
await Promise.all(
  Array.from({ length: Math.min(12, Math.max(4, os.cpus().length - 2)) }, async () => {
    for (let c; (c = queue.shift());) {
      const w = new World(c, { noop, src }),
        t = Date.now();
      let error: string | undefined, timer: NodeJS.Timeout | undefined;
      try {
        await w.init();
        await Promise.race([
          c.run(w),
          new Promise((_, no) => {
            timer = setTimeout(() => no(new Error("took too long")), LIMIT);
          }),
        ]);
      } catch (e: any) {
        error = `${e.constructor.name === "Failed" ? "" : e.constructor.name + ": "}${e.message}`;
        if (process.env.VERBOSE) error += `\n${e.stack}\n--- server log ---\n${w.log.slice(-3000)}`;
      }
      clearTimeout(timer);
      await w.close().catch((e) => {
        error ??= "cleanup: " + e.message;
      });
      results.push({ id: c.id, title: c.title, pass: !error, ms: Date.now() - t, error });
      console.log(
        `${error ? "FAIL" : "pass"}  ${c.id}  ${c.title}${error ? `\n        ${error}` : ""}`,
      );
    }
  }),
);
const passed = results.filter((r) => r.pass).length;
console.log(
  `\n${passed} of ${results.length} passed in ${Math.round((Date.now() - t0) / 1000)} s${noop ? ". This run used a do-nothing agent, so every case should FAIL" : ""}`,
);
if (json)
  fs.writeFileSync(
    json,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        noop,
        passed,
        total: results.length,
        results: results.sort((a, b) => a.id.localeCompare(b.id)),
      },
      null,
      1,
    ),
  );
process.exit((noop ? passed === 0 : passed === results.length) ? 0 : 1);
