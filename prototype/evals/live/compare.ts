// Do specialists help? The same three tasks, done by one agent and by a team, with the same model, limits and money.
// Each answer has many parts, so a nearly right answer scores higher than a wrong one. Run: npm run test:live -- --compare [C1-one C1-team ...]
import type { ModelRequest } from "../../src/models.ts";
import { call, Failed, read, type World } from "../world.ts";
import { settle, type LiveCase } from "./cases.ts";
import { hard } from "./hard.ts";
export type Task = {
  hard?: boolean;
  id: string;
  title: string;
  file: string;
  ask: string;
  files: Record<string, string>;
  pages: Record<string, string>;
  want: Record<string, number | string>;
};
const round = (n: number) => Math.round((n + 1e-9) * 100) / 100;

// ---- C1: six web pages that do not depend on each other ----
const LAMPS = 40,
  SHOPS = [
    { name: "Alder", unit: 18.5, was: 24, from: 50, pct: 10, delivery: 35, free: 1000, days: 4 },
    { name: "Birch", unit: 19.2, was: 21, from: 25, pct: 12, delivery: 60, free: 700, days: 6 },
    { name: "Cedar", unit: 17, was: 19.5, from: 100, pct: 15, delivery: 28, free: 900, days: 12 },
    { name: "Dogwood", unit: 21, was: 22.5, from: 40, pct: 15, delivery: 45, free: 700, days: 5 },
    { name: "Elm", unit: 17.9, was: 20, from: 30, pct: 5, delivery: 52, free: 1000, days: 7 },
    { name: "Fir", unit: 18.1, was: 23, from: 40, pct: 3, delivery: 19.5, free: 800, days: 8 },
  ].map((s) => {
    const goods = LAMPS * s.unit * (LAMPS >= s.from ? 1 - s.pct / 100 : 1);
    return {
      ...s,
      url: `http://shop.test/${s.name.toLowerCase()}`,
      total: round(goods + (goods > s.free ? 0 : s.delivery)),
    };
  });
const eur = (n: number) => `€${n.toFixed(2)}`;
const shopPage = (
  s: (typeof SHOPS)[number],
) => `<html><head><title>${s.name} Lighting</title></head><body><h1>${s.name} Lighting</h1><p>Family business since 19${60 + s.days}. Our showroom has over ${s.from * 3} lamps on display.</p>
<h2>Desk lamp</h2><p>Now ${eur(s.unit)} each (last year: ${eur(s.was)}). The matching floor lamp is ${eur(s.unit * 2 + 5)}.</p><p>Order ${s.from} or more desk lamps and take ${s.pct}% off all of them.</p>
<h2>Delivery</h2><p>Delivery costs ${eur(s.delivery)} per order. It is free when the order, after any discount, comes to more than ${eur(s.free)}.</p><p>Desk lamps arrive within ${s.days} days. Floor lamps take ${s.days + 9} days.</p></body></html>`;
const best = SHOPS.filter((s) => s.days <= 7).sort((a, b) => a.total - b.total)[0]!;

// ---- C2: three files that do not depend on each other ----
const GOODS = ["lamp", "desk", "chair"],
  BRANCHES = ["north", "south", "west"];
const SALES = BRANCHES.map((b, k) => {
  const rows = Array.from({ length: 36 }, (_, i) => ({
    order: 1000 * (k + 1) + i,
    product: GOODS[(i * 5 + k + (i >> 3)) % 3]!,
    type: i % 7 === 3 + k ? "refund" : "sale",
    cents: (((i + 1) * 7717 * (k + 3)) % 48_000) + 995,
  }));
  return { b, unique: rows, rows: [...rows, ...rows.filter((_, i) => i % 11 === k + 2)] };
});
const cell: Record<string, (c: number) => string> = {
  north: (c) => (c / 100).toFixed(2),
  south: (c) => (c / 100).toFixed(2).replace(".", ","),
  west: String,
};
const head: Record<string, [string, string]> = {
  north: ["order,product,type,amount", ","],
  south: ["Order;Product;Type;Amount", ";"],
  west: ["order\tproduct\ttype\tamount_in_cents", "\t"],
};
const branch = (b: string, p?: string) =>
  SALES.filter((s) => b === "all" || s.b === b)
    .flatMap((s) => s.unique)
    .filter((r) => r.product === p)
    .reduce((n, r) => n + (r.type === "refund" ? -r.cents : r.cents), 0) / 100;

// ---- C3: each step needs the one before ----
const PRICE: Record<string, number> = { lamp: 18.4, desk: 212.5, chair: 96.9, shelf: 57.25 },
  TIER: Record<string, number> = { gold: 15, silver: 8, basic: 0 },
  RATE: Record<string, number> = { EUR: 1, GBP: 0.86, SEK: 11.2, USD: 1.09 };
const PEOPLE = [
  ["Ines", "gold", "GBP"],
  ["Jonas", "basic", "SEK"],
  ["Kira", "silver", "EUR"],
  ["Lev", "silver", "USD"],
  ["Mona", "gold", "SEK"],
] as const;
const ORDERS = Array.from({ length: 20 }, (_, i) => ({
  who: PEOPLE[(i * 3) % 5]![0],
  item: Object.keys(PRICE)[(i * 7 + (i >> 2)) % 4]!,
  qty: ((i * 5) % 6) + 1,
}));
// Over 500 euros before the discount, 25 euros come off after it.
const owed = PEOPLE.map(([who, tier, cur]) => {
  const gross = ORDERS.filter((o) => o.who === who).reduce((n, o) => n + o.qty * PRICE[o.item]!, 0),
    net = gross * (1 - TIER[tier]! / 100) - (gross > 500 ? 25 : 0);
  return { who, net, own: round(net * RATE[cur]!) };
});

export const tasks: Task[] = [
  {
    id: "C1",
    title: "Compare six suppliers",
    file: "suppliers.json",
    files: {},
    pages: Object.fromEntries(SHOPS.map((s) => [s.url, shopPage(s)])),
    ask: `I need ${LAMPS} desk lamps. For each of these six suppliers, work out the total cost including any discount and delivery, and how many days delivery takes:\n${SHOPS.map((s) => s.url).join("\n")}\nThen pick the cheapest one that delivers within 7 days. Save the result as suppliers.json, in this shape: {"suppliers": {"Alder": {"total": 0.00, "days": 0}, ...}, "best": "name"}`,
    want: {
      ...Object.fromEntries(
        SHOPS.flatMap((s) => [
          [`suppliers.${s.name}.total`, s.total],
          [`suppliers.${s.name}.days`, s.days],
        ]),
      ),
      best: best.name,
    },
  },
  {
    id: "C2",
    title: "Add up three branches",
    file: "branches.json",
    pages: {},
    files: Object.fromEntries(
      SALES.map((s) => {
        const [h, sep] = head[s.b]!;
        return [
          `${s.b}.csv`,
          [
            h,
            ...s.rows.map((r) => [r.order, r.product, r.type, cell[s.b]!(r.cents)].join(sep)),
          ].join("\n") + "\n",
        ];
      }),
    ),
    ask: `Add up the sales in north.csv, south.csv and west.csv for each branch and product. The three files are laid out differently. Refunds are listed as positive amounts and must be subtracted. An order number that appears twice is an accidental copy: count it once. Save the result in euros as branches.json, with "all" for the three branches together, in this shape: {"north": {"lamp": 0.00, "desk": 0.00, "chair": 0.00}, "south": {...}, "west": {...}, "all": {...}}`,
    want: Object.fromEntries(
      [...BRANCHES, "all"].flatMap((b) => GOODS.map((p) => [`${b}.${p}`, round(branch(b, p))])),
    ),
  },
  {
    id: "C3",
    title: "Work out five bills, step by step",
    file: "bills.json",
    files: {
      "orders.csv":
        "customer,item,quantity\n" +
        ORDERS.map((o) => `${o.who},${o.item},${o.qty}`).join("\n") +
        "\n",
      "customers.csv":
        "customer,level,currency\n" + PEOPLE.map((p) => p.join(",")).join("\n") + "\n",
    },
    pages: {
      "http://shop.test/prices": `<h1>Prices in euros</h1><table>${Object.entries(PRICE)
        .map(([k, v]) => `<tr><td>${k}</td><td>${v.toFixed(2)}</td></tr>`)
        .join("")}</table>`,
      "http://shop.test/levels": `<h1>Customer levels</h1><ul>${Object.entries(TIER)
        .map(([k, v]) => `<li>${k}: ${v}% off the whole bill</li>`)
        .join(
          "",
        )}</ul><p>When a bill is more than €500 before the discount, a further €25 comes off after the discount.</p>`,
      "http://news.test/rates": `<h1>Exchange rates</h1><p>1 euro buys:</p><ul>${Object.entries(
        RATE,
      )
        .filter(([k]) => k !== "EUR")
        .map(([k, v]) => `<li>${v} ${k}</li>`)
        .join("")}</ul>`,
    },
    ask: `Work out what each customer owes. orders.csv has their orders and customers.csv their level and currency. Prices are at http://shop.test/prices, the discount rules at http://shop.test/levels, and exchange rates at http://news.test/rates. Give each bill in the customer's own currency, rounded to two decimals, and name the customer who owes the most when compared in euros. Save the result as bills.json, in this shape: {"bills": {"Ines": 0.00, ...}, "owes_most": "name"}`,
    want: {
      ...Object.fromEntries(owed.map((o) => [`bills.${o.who}`, o.own])),
      owes_most: [...owed].sort((a, b) => b.net - a.net)[0]!.who,
    },
  },
];
const TEAM =
  "\n\nSplit this between specialists who work at the same time, then combine their results yourself.";
const answer = (t: Task, wrong = false) => {
  const o: any = {};
  Object.entries(t.want).forEach(([k, v], i) => {
    const p = k.split("."),
      last = p.pop()!;
    let at = o;
    for (const x of p) at = at[x] ??= {};
    at[last] = wrong && i === 0 ? 1 : v;
  });
  return JSON.stringify(o);
};

/** Scripted, for checking the grader. It also refuses to work if the switch did not do its job. */
const script = (t: Task, team: boolean) => (r: ModelRequest) => {
  if (r.system.includes("You are a specialist"))
    return call("finish_task", { status: "complete", summary: "Done" });
  if (r.tools.some((x) => x.name === "delegate") !== team || /specialist/i.test(r.system) !== team)
    return { text: "The switch did not work." };
  const { turn } = read(r),
    write = call("fs_write", {
      path: `files/${t.file}`,
      content: answer(t, process.env.PA_SCRIPT === "bad"),
    });
  if (!team) return turn === 0 ? write : { text: "Done." };
  const part = (goal: string) => ({ reason: "requested", goal, acceptance: ["Done"] });
  return turn === 0
    ? call("delegate", { tasks: [part("First half"), part("Second half")] })
    : turn === 1
      ? write
      : { text: "Done." };
};

function grade(w: World, t: Task) {
  let got: any;
  const raw = w.file(t.file);
  try {
    got = raw === null ? undefined : JSON.parse(raw);
  } catch {
    /* scores zero */
  }
  const wrong = Object.entries(t.want)
    .filter(([k, v]) => {
      const x = k.split(".").reduce((o, p) => o?.[p], got);
      return typeof v === "number"
        ? typeof x !== "number" || Math.abs(x - v) > 0.011
        : String(x) !== v;
    })
    .map(
      ([k, v]) =>
        `${k} should be ${v}, got ${JSON.stringify(k.split(".").reduce((o, p) => o?.[p], got))}`,
    );
  const of = Object.keys(t.want).length;
  w.score = { right: of - wrong.length, of, specialists: w.row("SELECT COUNT(*) n FROM task")!.n };
  if (raw === null) throw new Failed(`${t.file} was not written`);
  if (wrong.length) throw new Failed(wrong.join("; "));
}
/** The hard tasks have longer answers, so both sides get more time, money and room to write. */
export const comparison: LiveCase[] = [...tasks, ...hard].flatMap((t) =>
  [false, true].map((team): LiveCase => ({
    id: `${t.id}-${team ? "team" : "one"}`,
    title: `${t.title}, ${team ? "as a team" : "one agent"}`,
    holdUsd: t.hard ? 1.2 : 1,
    ...(t.hard && { activeMs: 600_000, maxOutput: 12_000 }),
    module: import.meta.filename,
    env: { PA_DELEGATION: team ? "1" : "0" },
    web: (h, u) => {
      const body = t.pages[`http://${h}${u}`];
      return body ? { body } : undefined;
    },
    model: script(t, team),
    async run(w) {
      for (const [n, text] of Object.entries(t.files)) await w.upload(n, text);
      try {
        // Everything here is pretend, so requests this task plainly needs are approved. Anything else is refused.
        await settle(
          w,
          await w.send(await w.session(), t.ask + (team ? TEAM : "")),
          (a) =>
            a.tool === "delegate" ||
            (a.tool === "web_fetch" && a.targets.every((x: string) => x in t.pages)) ||
            (["fs_write", "fs_edit"].includes(a.tool) &&
              a.targets.every((x: string) => x.endsWith(".json"))),
          t.hard ? 900_000 : undefined,
        );
      } catch (e) {
        if (e instanceof Failed)
          try {
            grade(w, t);
          } catch {
            /* the reason it stopped matters more */
          }
        throw e;
      }
      grade(w, t);
    },
  })),
);
export const cases = comparison; // where scripted models are looked up
