// Where sign-in tokens live: the Mac's Keychain. Tests use a file of their own, or a Keychain made for the test.
// This keeps tokens out of the database, the sandbox and backups of this folder. It does not stop a program running as you.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { config } from "./config.ts";
const SERVICE = "Tuftle Gmail",
  file = config.vaultFile,
  chain = config.keychain;
function security(args: string[], input?: string): Promise<{ code: number; out: string }> {
  return new Promise((res, rej) => {
    const p = spawn("/usr/bin/security", args, {
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 60_000,
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", rej);
    p.on("close", (c) => res({ code: c ?? 1, out }));
    p.stdin.on("error", () => {});
    p.stdin.end(input ?? "");
  });
}
const where = chain ? [chain] : [],
  load = (): Record<string, string> =>
    fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {},
  store = (v: object) => fs.writeFileSync(file, JSON.stringify(v), { mode: 0o600 });
export async function get(ws: string): Promise<any | null> {
  if (file) {
    const v = load()[ws];
    return v ? JSON.parse(v) : null;
  }
  const r = await security(["find-generic-password", "-a", ws, "-s", SERVICE, "-w", ...where]);
  if (r.code === 44) return null;
  if (r.code) throw new Error("The Mac Keychain did not open");
  return JSON.parse(Buffer.from(r.out.trim(), "base64url").toString("utf8"));
}
export async function set(ws: string, value: object) {
  if (file) return store({ ...load(), [ws]: JSON.stringify(value) });
  // Sent as input, not as an argument, because any program can read the arguments of another.
  const v = Buffer.from(JSON.stringify(value)).toString("base64url");
  if (v.length > 3500) throw new Error("The sign-in token is too long to keep");
  await security(
    ["-i"],
    `add-generic-password -U -a "${ws}" -s "${SERVICE}" -w ${v}${chain ? ` "${chain}"` : ""}\n`,
  );
  if (JSON.stringify(await get(ws)) !== JSON.stringify(value))
    throw new Error("The Mac Keychain did not save the sign-in"); // that command reports no failures
}
export async function remove(ws: string) {
  if (file) {
    const v = load();
    delete v[ws];
    return store(v);
  }
  await security(["delete-generic-password", "-a", ws, "-s", SERVICE, ...where]);
  if (await get(ws)) throw new Error("The Mac Keychain did not delete the sign-in");
}
