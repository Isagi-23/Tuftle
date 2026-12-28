import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { config } from "./config.ts";
import { all, exec, one, tx } from "./db.ts";
import { bus, custom, emit, live } from "./events.ts";
import { readAny, shared } from "./files.ts";
import * as loop from "./loop.ts";
import * as memory from "./memory.ts";
import * as suggest from "./suggest.ts";
import * as connection from "./connection.ts";
import * as gmail from "./gmail.ts";
import * as removal from "./remove.ts";
import { sandbox } from "./sandbox.ts";
import { createSchedule } from "./schedule.ts";
import { scrub } from "./secrets.ts";
import { decideSkill } from "./skills.ts";
import { now, sha, token } from "./util.ts";
import { createSession, createWorkspace } from "./workspace.ts";
import type {
  ApprovalRow,
  EventRow,
  MemoryRow,
  OccurrenceRow,
  RunRow,
  ScheduleRow,
  SessionRow,
  SkillRow,
  StepRow,
  WorkspaceRow,
} from "./rows.ts";
class Http extends Error {
  status: number;
  constructor(status: number, m: string) {
    super(m);
    this.status = status;
  }
}
const need = <T>(v: T, m = "Not found"): Exclude<T, undefined | null | false | 0> => {
  if (!v) throw new Http(404, m);
  return v as any;
};

// ---- login: a one-time code becomes a cookie. No tool can read either. ----
const loginFile = path.join(config.dataDir, "login.json"),
  logins = new Set<string>(
    fs.existsSync(loginFile) ? JSON.parse(fs.readFileSync(loginFile, "utf8")) : [],
  );
let code = token();
const testToken = config.test ? token() : "";
if (config.test)
  fs.writeFileSync(path.join(config.dataDir, "api.token"), testToken, { mode: 0o600 });
const same = (a: string, b: string) =>
  a.length === b.length && a.length > 0 && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const loggedIn = (q: http.IncomingMessage) => {
  const c = /(?:^|;\s*)pa=([\w-]+)/.exec(q.headers.cookie ?? "")?.[1];
  return (
    (!!c && logins.has(sha(c))) ||
    (config.test && same(q.headers.authorization ?? "", `Bearer ${testToken}`))
  );
};

type Ctx = { ws: string; id: string; body: any; url: URL };
const session = (c: Ctx) =>
    need(one<SessionRow>("SELECT * FROM session WHERE id = ? AND workspace_id = ?", c.id, c.ws)),
  run = (c: Ctx) =>
    need(one<RunRow>("SELECT * FROM run WHERE id = ? AND workspace_id = ?", c.id, c.ws));
const text = (max: number) => z.string().trim().min(1).max(max);
const approvalView = (a: ApprovalRow) => ({
  id: a.id,
  sessionId: a.session_id,
  runId: a.run_id,
  hash: a.action_hash,
  status: a.status,
  createdAt: a.created_at,
  expiresAt: a.expires_at,
  note: a.note,
  ...JSON.parse(a.card_json),
});

let removing = "";
const routes: Record<string, (c: Ctx) => unknown> = {
  "GET workspaces": () =>
    all<Pick<WorkspaceRow, "id" | "name">>("SELECT id, name FROM workspace ORDER BY created_at"),
  "POST workspaces": ({ body }) => ({
    id: createWorkspace(z.object({ name: text(80) }).parse(body).name),
  }),
  "GET :ws/removal": ({ ws }) => removal.preview(ws),
  // One at a time, so two deletions together cannot remove the last workspace.
  "POST :ws/delete": async ({ ws, body }) => {
    const b = z.object({ name: z.string().optional() }).parse(body),
      p = removal.preview(ws);
    if (b.name === undefined && !p.empty)
      throw new Http(409, "This workspace is no longer empty. Look at what is in it first.");
    if (b.name !== undefined && b.name.trim() !== p.name.trim())
      throw new Http(409, "The name does not match, so nothing was deleted");
    if (p.only) throw new Http(409, "This is your only workspace. Create another one first.");
    if (p.gmailOff)
      throw new Http(
        409,
        "Gmail is switched off, but this workspace's sign-in is still stored. Switch Gmail on again first, so the access can be cancelled at Google.",
      );
    if (removing)
      throw new Http(409, "A workspace is already being deleted. Try again in a moment.");
    removing = ws;
    try {
      return await loop.removeSafely(ws);
    } finally {
      removing = "";
    }
  },
  "GET :ws/sessions": ({ ws }) =>
    all<
      Pick<SessionRow, "id" | "title" | "status" | "kind" | "untrusted"> & {
        parent: SessionRow["parent_session_id"];
        run: RunRow["status"] | null;
      }
    >(
      "SELECT s.id, s.title, s.status, s.kind, s.untrusted, s.parent_session_id parent, (SELECT status FROM run WHERE session_id = s.id ORDER BY created_at DESC LIMIT 1) run FROM session s WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200",
      ws,
    ),
  "POST :ws/sessions": ({ ws, body }) => ({
    id: createSession(ws, { title: body.title && String(body.title) }),
  }),
  "GET :ws/sessions/:id": (c) => {
    const s = session(c);
    return {
      session: {
        id: s.id,
        title: s.title,
        status: s.status,
        kind: s.kind,
        private: !!s.private,
        untrusted: !!s.untrusted,
        parent: s.parent_session_id,
      },
      lastSeq: s.last_seq,
      run:
        one<
          Pick<
            RunRow,
            "id" | "status" | "status_reason" | "calls" | "call_limit" | "active_ms" | "mode"
          >
        >(
          "SELECT id, status, status_reason, calls, call_limit, active_ms, mode FROM run WHERE session_id = ? AND status NOT IN ('completed','failed','cancelled') ORDER BY created_at LIMIT 1",
          s.id,
        ) ?? null,
      approvals: all<ApprovalRow>(
        "SELECT * FROM approval WHERE session_id = ? AND status = 'pending'",
        s.id,
      ).map(approvalView),
      uncertain: all<Pick<StepRow, "id" | "tool" | "input_json">>(
        "SELECT step.id, tool, input_json FROM step JOIN run ON run.id = step.run_id WHERE run.session_id = ? AND step.status = 'uncertain' AND run.status = 'waiting'",
        s.id,
      ),
    };
  },
  "POST :ws/sessions/:id/messages": (c) => {
    const s = session(c),
      b = z.object({ clientMessageId: text(100), text: text(50_000) }).parse(c.body);
    if (s.kind === "task")
      throw new Http(409, "This is a specialist's session. Write to the main conversation.");
    if (s.status !== "open") throw new Http(409, "This session is closed. Reopen it first.");
    if (s.title === "New conversation")
      exec("UPDATE session SET title = ? WHERE id = ?", scrub(b.text).slice(0, 60), s.id);
    return loop.postMessage(s.id, b.clientMessageId, b.text);
  },
  "POST :ws/sessions/:id/close": (c) => {
    exec("UPDATE session SET status = 'closed' WHERE id = ?", session(c).id);
    return {};
  },
  "POST :ws/sessions/:id/reopen": (c) => {
    exec("UPDATE session SET status = 'open' WHERE id = ?", session(c).id);
    return {};
  },
  "GET :ws/runs": ({ ws }) =>
    all<
      Pick<
        RunRow,
        | "id"
        | "session_id"
        | "root_run_id"
        | "status"
        | "status_reason"
        | "trigger_type"
        | "mode"
        | "calls"
        | "active_ms"
        | "created_at"
      > &
        Pick<SessionRow, "title"> & { agent: string | null; usd: number }
    >(
      `SELECT r.id, r.session_id, r.root_run_id, r.status, r.status_reason, r.trigger_type, r.mode, r.calls, r.active_ms, r.created_at, s.title, a.name agent, (SELECT COALESCE(SUM(COALESCE(actual_nano,reserved_nano)),0)/1e9 FROM spend WHERE run_id = r.id) usd FROM run r JOIN session s ON s.id = r.session_id LEFT JOIN agent a ON a.id = s.agent_id WHERE r.workspace_id = ? ORDER BY r.created_at DESC LIMIT 100`,
      ws,
    ),
  "GET :ws/runs/:id": (c) => ({
    run: run(c),
    steps: all<
      Pick<
        StepRow,
        | "id"
        | "seq"
        | "kind"
        | "tool"
        | "status"
        | "input_json"
        | "output_json"
        | "policy_json"
        | "usage_json"
        | "started_at"
        | "ended_at"
      >
    >(
      "SELECT id, seq, kind, tool, status, input_json, output_json, policy_json, usage_json, started_at, ended_at FROM step WHERE run_id = ? ORDER BY seq",
      c.id,
    ),
  }),
  "POST :ws/runs/:id/stop": (c) => {
    loop.cancel(run(c).id);
    return {};
  },
  "POST :ws/runs/:id/pause": (c) => {
    const r = run(c);
    if (r.id !== r.root_run_id)
      throw new Http(409, "Pause the main conversation, not a specialist");
    loop.pause(r.id);
    return {};
  },
  "POST :ws/runs/:id/resume": (c) => {
    if (
      !loop.resume(
        run(c).id,
        z.object({ addUsd: z.number().positive().max(50).optional() }).parse(c.body).addUsd,
      )
    )
      throw new Http(409, "This run is not paused");
    return {};
  },
  "GET :ws/approvals": ({ ws }) =>
    all<ApprovalRow>(
      "SELECT * FROM approval WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100",
      ws,
    ).map(approvalView),
  "POST :ws/approvals/:id": (c) => {
    const b = z
        .object({
          decision: z.enum(["approve", "deny"]),
          hash: z.string(),
          note: z.string().max(500).optional(),
        })
        .parse(c.body),
      a = need(
        one<ApprovalRow>("SELECT * FROM approval WHERE id = ? AND workspace_id = ?", c.id, c.ws),
      );
    if (a.status !== "pending" || a.expires_at <= now())
      throw new Http(409, "This request is no longer waiting");
    if (a.action_hash !== b.hash) throw new Http(409, "The action changed. Read it again.");
    const status = b.decision === "approve" ? "approved" : "denied";
    tx(() => {
      exec(
        "UPDATE approval SET status = ?, decided_by = 'owner', decided_at = ?, note = ? WHERE id = ?",
        status,
        now(),
        b.note ?? null,
        a.id,
      );
      emit(a.session_id, a.run_id, custom("approval_closed", { id: a.id, status }));
      loop.wake(a.run_id);
    });
    return { status };
  },
  "POST :ws/steps/:id/resolve": (c) => {
    need(one("SELECT 1 FROM step WHERE id = ? AND workspace_id = ?", c.id, c.ws));
    return need(
      loop.resolveUncertain(c.id, z.object({ happened: z.boolean() }).parse(c.body).happened),
    );
  },
  "GET :ws/memories": ({ ws, url }) => {
    const q = url.searchParams.get("q");
    return (
      q
        ? memory.search(ws, q, 50)
        : all<MemoryRow>(
            "SELECT * FROM memory WHERE workspace_id = ? ORDER BY status = 'pending' DESC, created_at DESC",
            ws,
          )
    ).map((m) => ({
      id: m.id,
      kind: m.kind,
      subject: m.subject,
      text: m.text,
      origin: m.origin,
      untrusted: !!m.untrusted,
      status: m.status,
      session: m.source_session_id,
      createdAt: m.created_at,
      quote: m.quote ?? undefined,
      replaces:
        m.status === "pending"
          ? one<Pick<MemoryRow, "text">>(
              "SELECT text FROM memory WHERE workspace_id = ? AND subject = ? AND status = 'active'",
              ws,
              m.subject,
            )?.text
          : undefined,
    }));
  },
  "GET :ws/memory-settings": ({ ws }) => suggest.settings(ws),
  "POST :ws/memory-settings": ({ ws, body }) => {
    suggest.setSuggest(ws, z.object({ suggest: z.boolean() }).parse(body).suggest);
    return suggest.settings(ws);
  },
  "POST :ws/memories/:id/approve": ({ ws, id, body }) =>
    need(
      memory.review(ws, id, true, z.object({ text: text(300).optional() }).parse(body ?? {}).text),
      "It is no longer waiting, or it contains something that is never stored",
    ),
  "POST :ws/memories/:id/reject": ({ ws, id }) => need(memory.review(ws, id, false)),
  "POST :ws/memories/:id/correct": ({ ws, id, body }) => ({
    id: need(memory.correct(ws, id, z.object({ text: text(300) }).parse(body).text)),
  }),
  "GET :ws/memories/:id/forget": ({ ws, id }) => need(memory.previewForget(ws, id)),
  "POST :ws/memories/:id/forget": async ({ ws, id, body }) => {
    const b = z
        .object({ terms: z.array(z.string().max(100)).max(50), redactMessages: z.boolean() })
        .parse(body),
      r = need(await loop.forgetSafely(ws, id, b.terms, b.redactMessages));
    for (const s of all<Pick<SessionRow, "id">>(
      "SELECT id FROM session WHERE workspace_id = ?",
      ws,
    )) {
      emit(s.id, null, custom("resync_required", {}));
    }
    return r;
  },
  "GET :ws/skills": ({ ws }) =>
    all<
      Pick<
        SkillRow,
        "id" | "name" | "version" | "description" | "body" | "status" | "tested" | "untrusted"
      >
    >(
      "SELECT id, name, version, description, body, status, tested, untrusted FROM skill WHERE workspace_id = ? ORDER BY created_at DESC",
      ws,
    ),
  "POST :ws/skills/:id/approve": ({ ws, id }) => need(decideSkill(ws, id, true)),
  "POST :ws/skills/:id/reject": ({ ws, id }) => need(decideSkill(ws, id, false)),
  "GET :ws/schedules": ({ ws }) =>
    all<ScheduleRow>("SELECT * FROM schedule WHERE workspace_id = ?", ws).map((s) => ({
      ...s,
      history: all<Pick<OccurrenceRow, "scheduled_for" | "outcome" | "run_id">>(
        "SELECT scheduled_for, outcome, run_id FROM occurrence WHERE schedule_id = ? ORDER BY scheduled_for DESC LIMIT 10",
        s.id,
      ),
    })),
  "POST :ws/schedules": ({ ws, body }) => {
    const b = z
      .object({
        title: text(120),
        task: text(10_000),
        cron: z.string().optional(),
        at: z.number().optional(),
        timeZone: z.string(),
        onlyIfChanged: z.array(z.string()).max(20).optional(),
      })
      .parse(body);
    try {
      return { id: createSchedule(ws, b) };
    } catch (e: any) {
      throw new Http(400, e.message);
    }
  },
  "POST :ws/schedules/:id/toggle": ({ ws, id }) => {
    need(
      exec("UPDATE schedule SET enabled = 1 - enabled WHERE id = ? AND workspace_id = ?", id, ws)
        .changes,
    );
    return {};
  },
  "GET :ws/model": async () => {
    await connection.ready();
    return connection.status();
  },
  "POST :ws/model/:id": async ({ ws, id }) => {
    if (id !== "check") throw new Http(404, "Not found");
    const { how } = connection.status();
    if (how === "none") throw new Http(409, "Correct models.json first, then restart Tuftle");
    if (how === "demo")
      throw new Http(409, "The scripted demo uses no real model, so there is nothing to check");
    const limit = await connection.check(ws);
    if (limit) throw new Http(409, "Your daily spending limit is reached, so nothing was checked");
    return connection.status();
  },
  "GET :ws/gmail": ({ ws }) => gmail.status(ws),
  "POST :ws/gmail/:id": async ({ ws, id, body }) => {
    if (id === "connect") {
      const b = z.object({ clientId: text(300), clientSecret: text(300) }).parse(body);
      try {
        return {
          url: gmail.connect(ws, b.clientId, b.clientSecret, (server.address() as any).port),
        };
      } catch (e: any) {
        throw new Http(409, e.message);
      }
    }
    if (id === "disconnect") {
      if (!gmail.status(ws).available)
        throw new Http(409, "Gmail is switched off. Switch it on again, then disconnect.");
      return gmail.disconnect(ws);
    }
    if (id === "delete-text") return loop.clearMail(ws);
    throw new Http(404, "Not found");
  },
  "GET :ws/files": ({ ws }) => shared.list(ws).map((f) => `files/${f}`),
  "POST :ws/files": ({ ws, body }) => {
    const b = z
      .object({ path: z.string().regex(/^files\/./), base64: z.string(), mine: z.boolean() })
      .parse(body);
    shared.write(ws, b.path.slice(6), Buffer.from(b.base64, "base64"), !b.mine);
    return {};
  },
};

function download(res: http.ServerResponse, name: string, data: Buffer) {
  // never shown inside the app, so it can never act as you
  res.writeHead(200, {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.posix.basename(name))}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'",
  });
  res.end(data);
}
/** Replays the saved log after a number, then follows it. Text being typed is sent without a number. */
function stream(q: http.IncomingMessage, res: http.ServerResponse, s: SessionRow, after: number) {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });
  let cursor = after;
  const pump = () => {
    for (;;) {
      const rows = all<Pick<EventRow, "seq" | "payload_json">>(
        "SELECT seq, payload_json FROM event WHERE session_id = ? AND seq > ? ORDER BY seq LIMIT 500",
        s.id,
        cursor,
      );
      if (!rows.length) return;
      for (const e of rows) {
        res.write(`id: ${e.seq}\ndata: ${e.payload_json}\n\n`);
        cursor = e.seq;
      }
    }
  };
  const typing = (t: unknown) => res.write(`event: live\ndata: ${JSON.stringify(t)}\n\n`),
    beat = setInterval(() => res.write(": still here\n\n"), 15_000);
  bus.on(s.id, pump);
  bus.on("live:" + s.id, typing);
  pump();
  if (live.has(s.id)) typing(live.get(s.id));
  q.on("close", () => {
    bus.off(s.id, pump);
    bus.off("live:" + s.id, typing);
    clearInterval(beat);
  });
}
const dist = path.join(config.root, "web", "dist"),
  types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  };
const page = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

async function handle(q: http.IncomingMessage, res: http.ServerResponse) {
  const port = (server.address() as any).port,
    hosts = [`127.0.0.1:${port}`, `localhost:${port}`],
    url = new URL(q.url!, `http://${hosts[0]}`);
  if (!hosts.includes(q.headers.host ?? "")) throw new Http(403, "Unknown host");
  if (q.headers.origin && !hosts.some((h) => q.headers.origin === `http://${h}`))
    throw new Http(403, "Unknown origin");
  if (url.pathname === "/login") {
    if (q.method !== "GET" || !same(url.searchParams.get("code") ?? "", code))
      throw new Http(403, "This login link was already used. Restart the server to get a new one.");
    code = token();
    const t = token();
    logins.add(sha(t));
    fs.writeFileSync(loginFile, JSON.stringify([...logins].slice(-5)), { mode: 0o600 });
    res.writeHead(303, {
      location: "/",
      "set-cookie": `pa=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`,
    });
    return void res.end();
  }
  // Google sends the browser here. The login cookie is not sent when arriving from another site, so the one-time state is the proof.
  if (url.pathname === "/google" && q.method === "GET") {
    let title = "Gmail is connected",
      say = "";
    try {
      say = `Tuftle can now read ${await gmail.finish(url.searchParams)}. You can close this tab.`;
    } catch (e: any) {
      title = "Gmail is not connected";
      say = scrub(String(e.message));
    }
    res.writeHead(title === "Gmail is connected" ? 200 : 400, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    return void res.end(
      `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 1.5em"><h1>${title}</h1><p>${say.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p><p><a href="/">Go back to Tuftle</a></p></body></html>`,
    );
  }
  if (!loggedIn(q)) throw new Http(401, "Log in with the link printed in the terminal");
  if (!url.pathname.startsWith("/api/")) {
    const f = path.join(dist, path.normalize(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!f.startsWith(dist + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile())
      throw new Http(
        404,
        fs.existsSync(dist) ? "Not found" : "The page is not built yet. Run: npm run build",
      );
    res.writeHead(200, {
      ...page,
      "content-type": types[path.extname(f)] ?? "application/octet-stream",
    });
    return void res.end(fs.readFileSync(f));
  }
  const p = url.pathname.slice(5).split("/"),
    ws =
      p[0] === "workspaces"
        ? ""
        : (need(one<Pick<WorkspaceRow, "id">>("SELECT id FROM workspace WHERE id = ?", p[0]))!
            .id as string),
    id = p[2] ?? "";
  const there = () => {
    if (!ws) return;
    if (removing === ws) throw new Http(409, "This workspace is being deleted");
    need(one("SELECT 1 FROM workspace WHERE id = ?", ws));
  };
  there();
  if (q.method === "GET" && ws && p[1] === "sessions" && p[3] === "events")
    return stream(
      q,
      res,
      session({ ws, id, body: null, url }),
      Math.max(0, Number(q.headers["last-event-id"] ?? url.searchParams.get("after") ?? 0) || 0),
    );
  if (q.method === "GET" && ws && p[1] === "download") {
    const name = url.searchParams.get("path") ?? "",
      sid = url.searchParams.get("session");
    let data: Buffer | null;
    if (sid) {
      const s = session({ ws, id: sid, body: null, url });
      ({ data } = await readAny(ws, s.id, name));
      if (
        !one(
          "SELECT 1 FROM run WHERE session_id = ? AND status IN ('running','waiting','waiting_approval','paused')",
          s.id,
        )
      )
        await sandbox.destroy(s.id);
    } else {
      if (!name.startsWith("files/")) throw new Http(400, "Name a shared file");
      ({ data } = await readAny(ws, "", name));
    }
    return download(res, name, need(data));
  }
  let body: any = {};
  if (q.method === "POST") {
    if (!/^application\/json/.test(q.headers["content-type"] ?? ""))
      throw new Http(415, "Send JSON");
    const c: Buffer[] = [];
    let n = 0;
    for await (const d of q) {
      n += d.length;
      if (n > 20_000_000) throw new Http(413, "Too large");
      c.push(d);
    }
    body = JSON.parse(Buffer.concat(c).toString() || "{}");
  }
  there();
  const f = need(
      routes[
        `${q.method} ${[ws ? ":ws" : "workspaces", p[1], p[2] && ":id", p[3]].filter(Boolean).join("/")}`
      ],
    ),
    out = await f({ ws, id, body, url });
  res.writeHead(200, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(out));
}
export const server = http.createServer((q, res) => {
  handle(q, res).catch((e) => {
    const status =
      e instanceof Http
        ? e.status
        : e instanceof z.ZodError || e instanceof SyntaxError
          ? 400
          : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) {
      res.writeHead(status, {
        "content-type": "application/json",
        "x-content-type-options": "nosniff",
      });
      res.end(
        JSON.stringify({
          error: status === 500 ? "Something went wrong; see the terminal" : e.message,
        }),
      );
    } else res.end();
  });
});
export const loginLink = () =>
  `http://127.0.0.1:${(server.address() as any).port}/login?code=${code}`;
