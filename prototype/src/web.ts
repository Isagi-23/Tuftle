// Host-side page fetching. Checks every address and connects to exactly the address it checked.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { config } from "./config.ts";
import type { SessionRow } from "./rows.ts";

const blocked = new net.BlockList();
for (const [a, n] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(a, n, "ipv4");
// Only ordinary public IPv6 (2000::/3) is allowed, minus ranges that wrap an IPv4 address.
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const wrappedV6 = new net.BlockList();
for (const [a, n] of [
  ["2001::", 32],
  ["2002::", 16],
  ["2001:db8::", 32],
] as const)
  wrappedV6.addSubnet(a, n, "ipv6");
export function isPublic(ip: string): boolean {
  return net.isIPv4(ip)
    ? !blocked.check(ip)
    : net.isIPv6(ip) && publicV6.check(ip, "ipv6") && !wrappedV6.check(ip, "ipv6");
}
/** The part of a name that one owner controls, so many subdomains count as one site. An approximation of the public suffix list. */
export function siteOf(host: string): string {
  if (net.isIP(host.replace(/^\[|\]$/g, ""))) return host;
  const p = host.split("."),
    two =
      p.length > 2 &&
      p.at(-1)!.length === 2 &&
      /^(co|com|net|org|gov|ac|edu|go|ne|or)$/.test(p.at(-2)!);
  return p.slice(two ? -3 : -2).join(".");
}
/** Whose visits are counted. Specialists share the limits of the conversation they work for; public-only ones know nothing private, so they have their own. */
export const visitor = (s: SessionRow) => (s.public_only ? s.id : (s.parent_session_id ?? s.id));
export class BlockedAddress extends Error {}

async function resolve(u: URL): Promise<{ ip: string; port: number }> {
  if (u.protocol !== "http:" && u.protocol !== "https:")
    throw new BlockedAddress("Only http and https addresses can be opened");
  if (u.username || u.password)
    throw new BlockedAddress("Addresses with a user name or password are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, ""),
    port = Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  const t = host.endsWith(".test") ? config.testHosts[host] : undefined;
  if (t) {
    const [ip, p] = t.split(":");
    return { ip: ip!, port: Number(p) };
  }
  if (port !== 80 && port !== 443) throw new BlockedAddress("Only ports 80 and 443 are allowed");
  const ips = net.isIP(host)
    ? [host]
    : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!ips.length || !ips.every(isPublic))
    throw new BlockedAddress("That address is private or local, so it is blocked");
  return { ip: ips[0]!, port };
}
export type Page = { url: string; status: number; type: string; body: Buffer };
export async function fetchPage(
  url: string,
  signal?: AbortSignal,
  o: { headers?: Record<string, string>; redirects?: boolean } = {},
): Promise<Page> {
  let u = new URL(url);
  const limit = AbortSignal.timeout(config.pageMs); // for the whole visit, so a page cannot keep it open by sending a little at a time
  signal = signal ? AbortSignal.any([signal, limit]) : limit;
  for (let hop = 0; hop <= 5; hop++) {
    const { ip, port } = await resolve(u); // checked again on every redirect
    const r = await new Promise<{
      status: number;
      headers: http.IncomingHttpHeaders;
      body: Buffer;
    }>((res, rej) => {
      const mod = u.protocol === "https:" ? https : http;
      const q = mod.request(
        {
          host: ip,
          port,
          servername: net.isIP(u.hostname) ? undefined : u.hostname,
          path: u.pathname + u.search,
          method: "GET",
          signal,
          timeout: 30_000,
          headers: {
            host: u.host,
            "user-agent": "Mozilla/5.0 (compatible; personal-agent)",
            accept: "text/html,application/json,text/*;q=0.9",
            ...o.headers,
          },
        },
        (m) => {
          const c: Buffer[] = [];
          let n = 0;
          m.on("data", (d: Buffer) => {
            n += d.length;
            if (n > 3_000_000) {
              m.destroy();
              rej(new Error("Page is larger than 3 MB"));
            } else c.push(d);
          });
          m.on("end", () =>
            res({ status: m.statusCode ?? 0, headers: m.headers, body: Buffer.concat(c) }),
          );
          m.on("error", rej);
        },
      );
      q.on("timeout", () => q.destroy(new Error("Timed out")));
      q.on("error", rej);
      q.end();
    });
    if (r.status >= 300 && r.status < 400 && r.headers.location && o.redirects !== false) {
      u = new URL(r.headers.location, u);
      continue;
    }
    return {
      url: u.href,
      status: r.status,
      type: String(r.headers["content-type"] ?? ""),
      body: r.body,
    };
  }
  throw new Error("Too many redirects");
}
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
  "#39": "'",
};
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => entities[e]!);
/** Readable text plus every link, with links listed so the model can follow them. */
export function pageText(p: Page): { text: string; urls: string[] } {
  const raw = p.body.toString("utf8"),
    urls = new Set<string>([p.url]);
  const add = (h: string) => {
    try {
      const x = new URL(decode(h), p.url);
      if (/^https?:$/.test(x.protocol)) {
        x.hash = "";
        if (urls.size < 2000 && x.href.length <= 2000) urls.add(x.href); // the rest can still be opened, with your yes
        return x.href;
      }
    } catch {
      /* not a link */
    }
    return null;
  };
  if (!/html/i.test(p.type)) {
    for (const m of raw.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) add(m[0]);
    return { text: raw, urls: [...urls] };
  }
  const text = decode(stripTags(raw, add))
    .split("\n")
    .map((line) => line.trim().replace(/ {2,}/g, " "))
    .filter(Boolean)
    .join("\n");
  return { text, urls: [...urls] };
}
/** Goes through a page once, from start to end, so a page made to be slow cannot hold up the app. */
function stripTags(raw: string, link: (href: string) => string | null): string {
  const out: string[] = [],
    neverClosed = new Set<string>();
  let at = 0,
    address: string | null = null;
  const endLink = () => {
    if (address) out.push(` (${address}) `);
    address = null;
  };
  while (at < raw.length) {
    const open = raw.indexOf("<", at);
    if (open < 0) {
      out.push(raw.slice(at));
      break;
    }
    out.push(raw.slice(at, open));
    if (raw.startsWith("<!--", open)) {
      const end = raw.indexOf("-->", open + 4);
      if (end < 0) break; // a browser hides the rest too
      at = end + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(raw[open + 1] ?? "")) {
      out.push("<"); // an ordinary "less than"
      at = open + 1;
      continue;
    }
    const close = raw.indexOf(">", open);
    if (close < 0) break;
    const tag = raw.slice(open, close + 1),
      name = /^<\/?([a-z][a-z0-9-]*)/i.exec(tag)?.[1]?.toLowerCase() ?? "",
      ending = tag[1] === "/";
    at = close + 1;
    if (name === "a") {
      endLink();
      const href = ending ? undefined : /[\s"'/]href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if (href) address = link(href);
      continue;
    }
    if (!ending && /^(script|style|noscript|svg)$/.test(name) && !tag.endsWith("/>")) {
      const end = new RegExp(`</${name}\\s*>`, "gi");
      end.lastIndex = at;
      const found = neverClosed.has(name) ? null : end.exec(raw);
      if (found) at = end.lastIndex;
      else if (name === "script" || name === "style") break;
      else neverClosed.add(name); // looked for once, not once for every tag
    }
    out.push(
      name === "br" || (ending && /^(p|div|li|tr|h[1-6]|section|article)$/.test(name))
        ? "\n"
        : ending && /^t[dh]$/.test(name)
          ? "\t"
          : " ",
    );
  }
  endLink();
  return out.join("");
}
