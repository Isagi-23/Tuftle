// Shared workspace files. Only the host writes here; the sandbox gets copies.
import fs from "node:fs";
import path from "node:path";
import { exec, one } from "./db.ts";
import { sandbox, wsDir } from "./sandbox.ts";
import { newId, sha } from "./util.ts";
import type { FileOriginRow } from "./rows.ts";

export type Where = { shared: boolean; rel: string };
/** "files/x" is shared; "workspace/x" or a bare name belongs to this session. */
export function locate(p: string): Where {
  const n = path.posix.normalize(p.replace(/^\/+/, "")).replace(/^\.\//, "");
  if (n === ".." || n.startsWith("../") || n.includes("\0"))
    throw new Error(`Path is outside the workspace: ${p}`);
  return n === "files" || n.startsWith("files/")
    ? { shared: true, rel: n.slice(6) }
    : { shared: false, rel: n.replace(/^workspace(\/|$)/, "") };
}
function abs(ws: string, rel: string): string {
  const root = path.join(wsDir(ws), "files");
  fs.mkdirSync(root, { recursive: true });
  const full = path.join(root, rel);
  let probe = full;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe),
    base = fs.realpathSync(root);
  if (real !== base && !real.startsWith(base + path.sep))
    throw new Error("Path leaves the workspace through a link");
  return full;
}
export const shared = {
  exists: (ws: string, rel: string) => fs.existsSync(abs(ws, rel)),
  read: (ws: string, rel: string): Buffer | null => {
    const f = abs(ws, rel);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f) : null;
  },
  write(ws: string, rel: string, data: Buffer, untrusted: boolean, mail = false) {
    if (!rel) throw new Error("A file name is needed after files/");
    const f = abs(ws, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (fs.existsSync(f)) {
      const v = path.join(wsDir(ws), "versions", `${rel}.${newId()}`);
      fs.mkdirSync(path.dirname(v), { recursive: true });
      fs.copyFileSync(f, v);
    }
    const tmp = `${f}.${newId()}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, f);
    exec(
      "INSERT INTO file_origin (workspace_id, path, sha, untrusted, mail) VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET sha = excluded.sha, untrusted = excluded.untrusted, mail = excluded.mail",
      ws,
      rel,
      sha(data),
      Number(untrusted),
      Number(mail),
    );
  },
  remove(ws: string, rel: string) {
    const f = abs(ws, rel),
      v = path.join(wsDir(ws), "versions", `${rel}.${newId()}`);
    fs.mkdirSync(path.dirname(v), { recursive: true });
    fs.renameSync(f, v);
  },
  /** No record, or a changed file, counts as untrusted. */
  untrusted(ws: string, rel: string, data: Buffer): boolean {
    const o = one<Pick<FileOriginRow, "sha" | "untrusted">>(
      "SELECT sha, untrusted FROM file_origin WHERE workspace_id = ? AND path = ?",
      ws,
      rel,
    );
    return !o || o.sha !== sha(data) || !!o.untrusted;
  },
  /** Written in a conversation that had read your email. */
  mail: (ws: string, rel: string) =>
    !!one<Pick<FileOriginRow, "mail">>(
      "SELECT mail FROM file_origin WHERE workspace_id = ? AND path = ?",
      ws,
      rel,
    )?.mail,
  list(ws: string): string[] {
    const root = abs(ws, "");
    return fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile() && !d.name.endsWith(".tmp"))
      .map((d) => path.relative(root, path.join(d.parentPath, d.name)))
      .sort();
  },
};
export async function readAny(
  ws: string,
  session: string,
  p: string,
): Promise<{ data: Buffer | null; untrusted: boolean }> {
  const w = locate(p);
  if (!w.shared)
    return { data: await sandbox.read(ws, session, "/workspace/" + w.rel), untrusted: false }; // the session already carries its own label
  const data = shared.read(ws, w.rel);
  return { data, untrusted: data ? shared.untrusted(ws, w.rel, data) : false };
}
