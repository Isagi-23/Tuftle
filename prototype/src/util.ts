import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";

/** Time-ordered ID: 48-bit time followed by randomness (UUIDv7 layout). */
export function newId(): string {
  const t = Date.now().toString(16).padStart(12, "0"),
    r = randomBytes(10).toString("hex");
  return `${t.slice(0, 8)}-${t.slice(8)}-7${r.slice(0, 3)}-a${r.slice(3, 6)}-${r.slice(6, 18)}`;
}
export const token = () => randomUUID() + randomUUID();
export const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export const hmac = (key: string, s: string) => createHmac("sha256", key).update(s).digest("hex");

/** JSON with sorted keys, so equal values always hash equally. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** Web addresses in plain text, without closing punctuation. */
export const urlsIn = (t: string) =>
  (t.match(/https?:\/\/(?:\[[0-9a-f:.]+\])?[^\s"'<>)\]]*/gi) ?? []).map((u) =>
    u.replace(/[.,;:!?]+$/, ""),
  );

/** The only clock in the program. Tests can control it with a file. */
export function now(): number {
  const f = process.env.PA_CLOCK_FILE;
  return f && fs.existsSync(f) ? Number(fs.readFileSync(f, "utf8")) : Date.now();
}
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Tests kill the process at named points: PA_CRASH_AT="after_effect:mail_send:1". */
const hits = new Map<string, number>();
export function crashPoint(name: string, detail: string) {
  const want = process.env.PA_CRASH_AT;
  if (!want) return;
  const key = `${name}:${detail}`,
    n = (hits.get(key) ?? 0) + 1;
  hits.set(key, n);
  if (want === `${key}:${n}`) process.kill(process.pid, "SIGKILL");
}
