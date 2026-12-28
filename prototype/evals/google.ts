// A pretend Google: sign-in page, tokens and a mailbox. As strict as the real one where it matters to us. Nothing leaves this computer.
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
export type Letter = {
  id: string;
  from: string;
  subject: string;
  text?: string;
  html?: string;
  labels?: string[];
  files?: string[];
  at?: string;
  snippet?: string;
};
const READ = "https://www.googleapis.com/auth/gmail.readonly",
  b64 = (s: string) => Buffer.from(s).toString("base64url"),
  rand = (n: string) => `${n}-${randomBytes(20).toString("hex")}`;
const when = (l: Letter) => Date.parse(l.at ?? "2026-03-01T09:00:00Z");
/** The parts of Gmail's search language a model is likely to use: words, "phrases", from: to: subject: after: before: newer_than: older_than: has: OR, -not, ( ) and { }. */
export function matcher(q: string): (l: Letter) => boolean {
  const t =
    q.match(
      /[(){}]|-(?=[^\s-])|"[^"]*"|[^\s(){}":]+:(?:"[^"]*"|(?=[({])|[^\s(){}]+)?|[^\s(){}"]+/g,
    ) ?? [];
  let i = 0;
  type M = (l: Letter) => boolean;
  const strip = (x: string) => x.replace(/<[^<>]*>/g, " "),
    DAY = 86_400_000;
  const has = (text: string, w: string) => {
      const e = w
        .replace(/^"|"$/g, "")
        .toLowerCase()
        .replace(/(?<=\w{3})s$/, "")
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\s+/g, "\\s+");
      return !e || new RegExp(`(?<![a-z0-9])${e}`).test(text.toLowerCase());
    },
    whole = (l: Letter) => `${l.from} ${l.subject} ${l.text ?? ""} ${strip(l.html ?? "")}`;
  const one = (field: string, w: string): M => {
    const span = /^(\d+)([dmy])$/.exec(w),
      ms = span ? Number(span[1]) * { d: 1, m: 30.5, y: 365 }[span[2] as "d"]! * DAY : 0,
      date =
        /^\d+$/.test(w) && w.length > 8 ? Number(w) * 1000 : Date.parse(w.replaceAll("/", "-"));
    switch (field) {
      case "":
        return (l) => has(whole(l), w);
      case "from":
        return (l) => has(l.from, w);
      case "to":
        return () => /^(me|you)/i.test(w);
      case "subject":
        return (l) => has(l.subject, w);
      case "newer_than":
        return (l) => when(l) >= Date.now() - ms;
      case "older_than":
        return (l) => when(l) < Date.now() - ms;
      case "after":
      case "newer":
        return (l) => !(when(l) < date);
      case "before":
      case "older":
        return (l) => !(when(l) >= date);
      case "has":
        return (l) => w !== "attachment" || !!l.files?.length;
      case "filename":
        return (l) => !!l.files?.some((f) => has(f, w));
      default:
        return () => true;
    }
  }; // in:, is:, label: and category: are not told apart
  const atom = (field: string): M => {
    const x = t[i++]!;
    if (x === "-") {
      const m = atom(field);
      return (l) => !m(l);
    }
    if (x === "(" || x === "{") {
      const m = group(x === "(" ? ")" : "}", field, x === "{");
      i++;
      return m;
    }
    const f = /^(\w+):(.*)$/.exec(x);
    return f
      ? f[2]
        ? one(f[1]!.toLowerCase(), f[2].replace(/^"|"$/g, ""))
        : i < t.length && /[({]/.test(t[i]!)
          ? atom(f[1]!.toLowerCase())
          : () => true
      : one(field, x);
  };
  const group = (end: string, field: string, any: boolean): M => {
    const all: M[][] = [];
    let or = false;
    while (i < t.length && t[i] !== end) {
      if (/[)}]/.test(t[i]!)) {
        i++;
        continue;
      }
      if (t[i] === "OR" || t[i] === "|") {
        or = true;
        i++;
        continue;
      }
      if (t[i] === "AND") {
        i++;
        continue;
      }
      const m = atom(field);
      if ((or || any) && all.length) all.at(-1)!.push(m);
      else all.push([m]);
      or = false;
    }
    return (l) => all.every((a) => a.some((m) => m(l)));
  };
  return group("", "", false);
}
export async function startGoogle(letters: Letter[] = []) {
  const g = {
    url: "",
    letters,
    scope: READ,
    client: { id: "pretend-client", secret: "pretend-secret" },
    down: false,
    apiOff: false,
    calls: [] as { method: string; path: string }[],
    codes: new Map<string, { redirect: string; challenge: string; scope: string }>(),
    refresh: new Set<string>(),
    access: new Map<string, string>(),
    issued: [] as string[],
    revoked: [] as string[],
    lifetime: 3600,
    close: () => {},
    /** Presses Allow, as a person would, and returns where Google sends the browser. */
    allow(authUrl: string) {
      const u = new URL(authUrl),
        q = u.searchParams,
        code = rand("code");
      g.codes.set(code, {
        redirect: q.get("redirect_uri")!,
        challenge: q.get("code_challenge")!,
        scope: g.scope,
      });
      const back = new URL(q.get("redirect_uri")!);
      back.searchParams.set("state", q.get("state")!);
      back.searchParams.set("code", code);
      return back.href;
    },
  };
  const srv = http.createServer((q, r) => {
    let b = "";
    q.on("data", (d) => (b += d));
    q.on("end", () => {
      if (g.down) return void q.socket.destroy();
      const u = new URL(q.url!, "http://x"),
        f = new URLSearchParams(b),
        send = (s: number, v: unknown) => {
          r.writeHead(s, { "content-type": "application/json" });
          r.end(JSON.stringify(v));
        };
      if (u.pathname === "/auth") {
        const ok = g.allow(g.url + q.url!),
          no = new URL(u.searchParams.get("redirect_uri")!);
        no.searchParams.set("state", u.searchParams.get("state")!);
        no.searchParams.set("error", "access_denied");
        r.writeHead(200, { "content-type": "text/html" });
        return void r.end(
          `<title>Pretend Google</title><body style="font:18px system-ui;max-width:32em;margin:4em auto"><h1>Pretend Google sign-in</h1><p>This is not Google. No real account is used.</p><p>Tuftle wants to: <b>view your email messages and settings</b></p><p><a href="${ok.replaceAll("&", "&amp;")}">Allow</a> &nbsp; <a href="${no.href.replaceAll("&", "&amp;")}">Cancel</a></p>`,
        );
      }
      const grant = (scope: string) => {
        const t = rand("access");
        g.access.set(t, scope);
        g.issued.push(t);
        return { access_token: t, expires_in: g.lifetime, scope, token_type: "Bearer" };
      };
      if (u.pathname === "/token" && q.method === "POST") {
        if (f.get("client_id") !== g.client.id || f.get("client_secret") !== g.client.secret)
          return send(401, { error: "invalid_client" });
        if (f.get("grant_type") === "refresh_token")
          return g.refresh.has(f.get("refresh_token")!)
            ? send(200, grant(READ))
            : send(400, { error: "invalid_grant" });
        const c = g.codes.get(f.get("code")!);
        g.codes.delete(f.get("code")!);
        if (
          !c ||
          c.redirect !== f.get("redirect_uri") ||
          createHash("sha256")
            .update(f.get("code_verifier") ?? "")
            .digest("base64url") !== c.challenge
        )
          return send(400, { error: "invalid_grant" });
        const t = rand("refresh");
        g.refresh.add(t);
        g.issued.push(t);
        return send(200, { ...grant(c.scope), refresh_token: t });
      }
      if (u.pathname === "/revoke" && q.method === "POST") {
        const t = f.get("token")!;
        g.revoked.push(t);
        if (!g.refresh.delete(t)) return send(400, { error: "invalid_token" });
        g.access.clear();
        return send(200, {});
      }
      if (u.pathname.startsWith("/gmail/")) {
        g.calls.push({ method: q.method!, path: q.url!.slice(6) });
        if (!g.access.has((q.headers.authorization ?? "").replace("Bearer ", "")))
          return send(401, { error: { code: 401 } });
        if (q.method !== "GET") return send(403, { error: { code: 403 } });
        if (g.apiOff) return send(403, { error: { code: 403 } });
        if (u.pathname === "/gmail/profile") return send(200, { emailAddress: "you@gmail.test" });
        const id = /^\/gmail\/messages\/([^/]+)$/.exec(u.pathname)?.[1];
        if (u.pathname === "/gmail/messages") {
          const want = u.searchParams.get("q") ?? "",
            any =
              /in:(anywhere|spam|trash)/.test(want) ||
              u.searchParams.get("includeSpamTrash") === "true",
            hit = matcher(want);
          return send(200, {
            messages: g.letters
              .filter((l) => (any || !l.labels?.some((x) => /SPAM|TRASH/.test(x))) && hit(l))
              .sort((x, y) => when(y) - when(x))
              .slice(0, Number(u.searchParams.get("maxResults") ?? 100))
              .map((l) => ({ id: l.id, threadId: l.id })),
          });
        }
        const l = g.letters.find((x) => x.id === id);
        if (!l) return send(404, { error: { code: 404 } });
        const parts = [
          ...(l.text !== undefined
            ? [{ mimeType: "text/plain", filename: "", body: { data: b64(l.text) } }]
            : []),
          ...(l.html !== undefined
            ? [{ mimeType: "text/html", filename: "", body: { data: b64(l.html) } }]
            : []),
          ...(l.files ?? []).map((n) => ({
            mimeType: "text/plain",
            filename: n,
            body: { attachmentId: "att-" + n, data: b64("INSIDE-ATTACHMENT") },
          })),
        ];
        const headers = [
          { name: "From", value: l.from },
          { name: "To", value: "you@gmail.test" },
          { name: "Subject", value: l.subject },
        ];
        return send(200, {
          id: l.id,
          labelIds: l.labels ?? ["INBOX"],
          snippet: l.snippet ?? (l.text ?? "").slice(0, 120),
          internalDate: String(when(l)),
          payload: {
            mimeType: "multipart/mixed",
            filename: "",
            headers,
            ...(u.searchParams.get("format") === "full" && { parts }),
          },
        });
      }
      send(404, {});
    });
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  g.url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  g.close = () => {
    srv.closeAllConnections();
    srv.close();
  };
  return g;
}
