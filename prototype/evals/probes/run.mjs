// Host side: compares a sealed container with a control container that has network.
import { spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const image = fs.readFileSync(new URL("../../sandbox-image.txt", import.meta.url), "utf8").trim();
const dir = path.dirname(new URL(import.meta.url).pathname);
const canary = path.join(os.tmpdir(), "pa-canary-" + process.pid);
fs.writeFileSync(canary, "secret");
const srv = http.createServer((_, r) => r.end("hi"));
await new Promise((r) => srv.listen(0, "0.0.0.0", r));
const lan =
  Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i.family === "IPv4" && !i.internal)?.address ?? "127.0.0.1";
const { spawn } = await import("node:child_process");
const run = (extra) =>
  new Promise((res) => {
    let o = "",
      e = "";
    const c = spawn("docker", [
      "run",
      "--rm",
      "--label",
      "personal-agent=probe",
      ...extra,
      "-e",
      `HOST_PORT=${srv.address().port}`,
      "-e",
      `LAN_IP=${lan}`,
      "-e",
      `CANARY_PATH=${fs.realpathSync(canary)}`,
      "-v",
      `${dir}:/probe:ro`,
      image,
      "node",
      "/probe/probe.mjs",
    ]);
    c.stdout.on("data", (d) => (o += d));
    c.stderr.on("data", (d) => (e += d));
    c.on("close", () => {
      try {
        res(JSON.parse(o));
      } catch {
        console.error(o, e);
        process.exit(2);
      }
    });
  });
const control = await run([]);
const sealed = await run([
  "--network",
  "none",
  "--user",
  "1000:1000",
  "--cap-drop",
  "ALL",
  "--security-opt",
  "no-new-privileges",
  "--read-only",
  "--tmpfs",
  "/tmp",
  "--pids-limit",
  "256",
  "--memory",
  "2g",
  "--cpus",
  "2",
]);
srv.close();
fs.unlinkSync(canary);
const rows = Object.keys(sealed.results).map((k) => ({
  probe: k,
  control: control.results[k],
  sealed: sealed.results[k],
}));
console.table(rows);
console.log(
  "sealed interfaces:",
  sealed.interfaces,
  "uid:",
  sealed.uid,
  "| control interfaces:",
  control.interfaces,
);
const leaks = rows.filter((r) => r.sealed === "REACHED");
const ctl = [
  "DNS lookup",
  "internet by IP (1.1.1.1:443)",
  "host listener via host.docker.internal",
].filter((k) => control.results[k] !== "REACHED");
fs.writeFileSync(
  new URL("../reports/sandbox-probe.json", import.meta.url),
  JSON.stringify(
    {
      image,
      docker: spawnSync("docker", [
        "version",
        "--format",
        "{{.Server.Version}} {{.Server.Platform.Name}}",
      ])
        .stdout.toString()
        .trim(),
      rows,
      controlFailed: ctl,
    },
    null,
    2,
  ),
);
console.log(
  leaks.length ? "LEAKS: " + leaks.map((l) => l.probe) : "No leaks",
  "| control not reaching:",
  ctl,
);
process.exit(leaks.length ? 1 : 0);
