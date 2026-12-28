// Runs agent code in a container with no network. The host never opens files the container can change.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { one } from "./db.ts";
import { sha } from "./util.ts";
import type { SessionRow } from "./rows.ts";

export type ExecResult = { code: number; stdout: Buffer; stderr: string; timedOut: boolean };
const tag = sha(config.dataDir).slice(0, 12),
  label = `personal-agent=${tag}`;
const LIMIT = 8 * 1024 * 1024;

function docker(
  args: string[],
  o: { stdin?: Buffer; signal?: AbortSignal; max?: number } = {},
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((res, rej) => {
    const c = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"], signal: o.signal });
    const out: Buffer[] = [];
    let n = 0,
      err = "";
    c.stdout.on("data", (d: Buffer) => {
      if (n < (o.max ?? LIMIT)) out.push(d);
      n += d.length;
    });
    c.stderr.on("data", (d) => {
      if (err.length < 64_000) err += d;
    });
    c.on("error", rej);
    c.on("close", (code) => res({ code: code ?? 1, stdout: Buffer.concat(out), stderr: err }));
    c.stdin.on("error", () => {});
    c.stdin.end(o.stdin);
  });
}

export const wsDir = (ws: string) => path.join(config.dataDir, "workspaces", ws);
export const sessionDir = (ws: string, s: string) => path.join(wsDir(ws), "sessions", s);
const started = new Map<string, Promise<string>>(),
  ending = new Map<string, Promise<unknown>>();

async function start(ws: string, s: string): Promise<string> {
  const name = `pa-${tag}-${s}`,
    dir = sessionDir(ws, s),
    skills = path.join(wsDir(ws), "skills");
  for (const d of [path.join(dir, "scratch"), path.join(dir, "inputs"), skills])
    fs.mkdirSync(d, { recursive: true });
  const m = (src: string, dst: string, ro: boolean) => [
    "--mount",
    `type=bind,source=${fs.realpathSync(src)},target=${dst}${ro ? ",readonly" : ""}`,
  ];
  await ending.get(s);
  await docker(["rm", "-f", name]);
  // A public-only specialist may browse freely, so it must not see your skills.
  const skillMount = one<Pick<SessionRow, "public_only">>(
    "SELECT public_only FROM session WHERE id = ?",
    s,
  )?.public_only
    ? []
    : m(skills, "/skills", true);
  const r = await docker([
    "run",
    "-d",
    "--name",
    name,
    "--label",
    label,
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
    "/tmp:size=256m",
    "--pids-limit",
    "256",
    "--memory",
    "2g",
    "--cpus",
    "2",
    "--init",
    "-e",
    "HOME=/tmp",
    "-w",
    "/workspace",
    ...m(path.join(dir, "scratch"), "/workspace", false),
    ...m(path.join(dir, "inputs"), "/inputs", true),
    ...skillMount,
    config.image,
    "sleep",
    "infinity",
  ]);
  if (r.code) throw new Error("Could not start the sandbox: " + r.stderr.trim());
  return name;
}
function ensure(ws: string, s: string): Promise<string> {
  let p = started.get(s);
  if (!p) {
    p = start(ws, s);
    started.set(s, p);
    p.catch(() => started.delete(s));
  }
  return p;
}

export const sandbox = {
  async exec(
    ws: string,
    s: string,
    cmd: string,
    o: { timeoutS?: number; signal?: AbortSignal; stdin?: Buffer } = {},
  ): Promise<ExecResult> {
    const name = await ensure(ws, s),
      t = o.timeoutS ?? 120;
    // The time limit runs inside the container, so it holds even if this process dies.
    const r = await docker(
      ["exec", "-i", name, "timeout", "-k", "5", String(t), "bash", "-c", cmd],
      { signal: o.signal, stdin: o.stdin },
    );
    return { ...r, timedOut: r.code === 124 || r.code === 137 };
  },
  /** File access goes through the container, so a planted link can only point inside it. */
  async read(ws: string, s: string, p: string): Promise<Buffer | null> {
    const r = await docker(["exec", await ensure(ws, s), "cat", "--", p]);
    return r.code ? null : r.stdout;
  },
  async write(ws: string, s: string, p: string, data: Buffer): Promise<void> {
    const r = await docker(
      [
        "exec",
        "-i",
        await ensure(ws, s),
        "bash",
        "-c",
        'mkdir -p -- "$(dirname -- "$1")" && cat > "$1"',
        "_",
        p,
      ],
      { stdin: data },
    );
    if (r.code) throw new Error(r.stderr.trim() || "write failed");
  },
  /** Each command sees only the shared files it names. */
  clearInputs(ws: string, s: string) {
    const d = path.join(sessionDir(ws, s), "inputs");
    if (fs.existsSync(d))
      for (const f of fs.readdirSync(d))
        fs.rmSync(path.join(d, f), { recursive: true, force: true });
  },
  /** Copies chosen shared files in. The folder is read-only inside the container. */
  stage(ws: string, s: string, name: string, data: Buffer) {
    const f = path.join(sessionDir(ws, s), "inputs", name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  },
  /** Moves a specialist's results into its lead's folder without the host opening them. */
  async copyResults(ws: string, from: string, to: string, folder: string): Promise<string[]> {
    const own = path.join(sessionDir(ws, from), "scratch");
    if (!fs.existsSync(own) || !fs.readdirSync(own).length) return []; // works after a restart too
    const a = await ensure(ws, from),
      list = (
        await docker(["exec", a, "bash", "-c", "cd /workspace && find . -type f | head -100"])
      ).stdout
        .toString()
        .split("\n")
        .filter(Boolean);
    if (!list.length) return [];
    const tar = await docker(["exec", a, "tar", "-C", "/workspace", "-cf", "-", "."], {
      max: 64 * 1024 * 1024,
    });
    const b = await ensure(ws, to);
    await docker(
      [
        "exec",
        "-i",
        b,
        "bash",
        "-c",
        'mkdir -p "/workspace/$1" && tar -C "/workspace/$1" -xf -',
        "_",
        folder,
      ],
      { stdin: tar.stdout },
    );
    return list.map((f) => `workspace/${folder}/${f.slice(2)}`);
  },
  async destroy(s: string) {
    const was = started.get(s);
    if (!was) return;
    started.delete(s);
    const p = was
      .catch(() => {})
      .then(() => docker(["rm", "-f", `pa-${tag}-${s}`]))
      .catch(() => {});
    ending.set(s, p);
    await p;
    if (ending.get(s) === p) ending.delete(s);
  },
  /** Removes every sandbox of this data folder, including any left by a crash. */
  async destroyAll() {
    started.clear();
    const ids = (await docker(["ps", "-aq", "--filter", `label=${label}`])).stdout
      .toString()
      .split("\n")
      .filter(Boolean);
    if (ids.length) await docker(["rm", "-f", ...ids]);
  },
};
