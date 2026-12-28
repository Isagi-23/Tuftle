// A pretend mail server. Nothing leaves this computer. It never removes duplicates, so a repeated send is visible.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
export type Mail = {
  key: string;
  to: string[];
  subject: string;
  body: string;
  attachments: { name: string; base64: string }[];
};
export function startMail(file?: string) {
  const s = {
    mails: [] as Mail[],
    ledger: [] as { key: string; item: string }[],
    ledgerCalls: 0,
    dropReplies: false,
    url: "",
    close: () => {},
  };
  if (file && fs.existsSync(file)) s.mails = JSON.parse(fs.readFileSync(file, "utf8"));
  const srv = http.createServer((q, r) => {
    let b = "";
    q.on("data", (d) => (b += d));
    q.on("end", () => {
      const u = new URL(q.url!, "http://x"),
        ok = (v: unknown) => {
          r.writeHead(200, { "content-type": "application/json" });
          r.end(JSON.stringify(v));
        };
      if (q.method === "POST" && u.pathname === "/send") {
        s.mails.push(JSON.parse(b));
        if (file) fs.writeFileSync(file, JSON.stringify(s.mails, null, 1));
        return s.dropReplies ? void q.socket.destroy() : ok({ sent: true });
      }
      if (u.pathname === "/sent")
        return ok({ found: s.mails.some((m) => m.key === u.searchParams.get("key")) });
      if (q.method === "POST" && u.pathname === "/forget") {
        const { keys } = JSON.parse(b) as { keys: string[] };
        s.mails = s.mails.filter((m) => !keys.includes(m.key));
        if (file) fs.writeFileSync(file, JSON.stringify(s.mails, null, 1));
        return ok({});
      }
      if (u.pathname === "/ledger") {
        const x = JSON.parse(b);
        s.ledgerCalls++;
        if (!s.ledger.some((l) => l.key === x.key)) s.ledger.push(x);
        return ok({});
      } // honours its key, as such services promise
      r.writeHead(404).end();
    });
  });
  return new Promise<typeof s>((res) =>
    srv.listen(0, "127.0.0.1", () => {
      s.url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      s.close = () => {
        srv.closeAllConnections();
        srv.close();
      };
      res(s);
    }),
  );
}
