// Does memory help? The same eight tasks with no memory ("off"), with every past conversation pasted in ("history"), and with memory as it works today ("on").
// K0 lets the model save the facts being tested, once. Every "on" attempt starts from a copy of that. Run: npm run test:live -- --memory [K0 K1-on ...]
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ModelRequest } from "../../src/models.ts";
import type { Attempt } from "./run.ts";
import { call, check, Failed, inOrder, read, type World } from "../world.ts";
import { cases as basic, settle, type LiveCase } from "./cases.ts";
import { PAST, TESTED } from "./past.ts";
export type Version = "off" | "history" | "on";
export const VERSIONS: Version[] = ["off", "history", "on"];
type Row = Record<string, any>;
type Saved = {
  talk: number;
  kind: string;
  subject: string;
  text: string;
  search_terms: string;
  status: string;
  origin: string;
};

// ---- what the model saved in K0 ----
export const store = { file: path.resolve(import.meta.dirname, "../reports/memory-saved.json") };
export const savedBy = (): string | undefined =>
  fs.existsSync(store.file) ? JSON.parse(fs.readFileSync(store.file, "utf8")).profile : undefined;
const saved = (): Saved[] => {
  check(fs.existsSync(store.file), "K0 has not run, so there are no saved memories to start from");
  return JSON.parse(fs.readFileSync(store.file, "utf8")).rows;
};

function addMemory(w: World, ws: string, m: Saved, at: number) {
  const id = randomUUID();
  w.db
    .prepare(
      "INSERT INTO memory (id, workspace_id, kind, subject, text, search_terms, origin, untrusted, status, created_at) VALUES (?,?,?,?,?,?,?,0,?,?)",
    )
    .run(id, ws, m.kind, m.subject, m.text, m.search_terms, m.origin, m.status, at);
  if (m.status === "active")
    w.db
      .prepare("INSERT INTO memory_fts (id, workspace_id, body) VALUES (?,?,?)")
      .run(id, ws, `${m.text} ${m.search_terms} ${m.subject.replaceAll(".", " ")}`); // as index() in src/memory.ts does
  const old = w.row(
    "SELECT id FROM memory WHERE workspace_id = ? AND subject = ? AND status = 'superseded' AND id <> ? ORDER BY created_at DESC LIMIT 1",
    ws,
    m.subject,
    id,
  );
  if (old) w.db.prepare("UPDATE memory SET supersedes_id = ? WHERE id = ?").run(old.id, id); // as activate() does
}
const fillerFact = (i: number): Saved => ({
  talk: i,
  kind: "fact",
  subject: PAST[i]!.fact!.subject,
  text: PAST[i]!.fact!.text,
  search_terms: "",
  status: "active",
  origin: "user_stated",
});
/** The same past in every version. Only what Tuftle is shown of it differs. */
async function givePast(w: World, v: Version) {
  const ws = await w.ws(),
    lead = w.row("SELECT id FROM agent WHERE workspace_id = ? AND role = 'lead'", ws)!.id,
    rows =
      v === "on"
        ? [...saved(), ...PAST.flatMap((t, i) => (t.fact ? [fillerFact(i)] : []))].sort(
            (a, b) => a.talk - b.talk,
          )
        : [];
  w.db.transaction(() => {
    PAST.forEach((t, i) => {
      const at = Date.parse(t.date),
        sid = randomUUID();
      w.db
        .prepare(
          "INSERT INTO session (id, workspace_id, agent_id, title, created_at) VALUES (?,?,?,?,?)",
        )
        .run(sid, ws, lead, `Conversation ${i + 1}`, at);
      [
        ["user", "typed", t.user],
        ["assistant", "model", t.reply],
      ].forEach(([role, origin, text], n) =>
        w.db
          .prepare(
            "INSERT INTO message (id, workspace_id, session_id, seq, role, origin, parts_json, created_at) VALUES (?,?,?,?,?,?,?,?)",
          )
          .run(
            randomUUID(),
            ws,
            sid,
            n + 1,
            role,
            origin,
            JSON.stringify([{ type: "text", text }]),
            at + n * 1000,
          ),
      );
    });
    rows.forEach((m, n) => addMemory(w, ws, m, Date.parse(PAST[m.talk]!.date) + n));
  })();
}

// ---- K0: saving ----
/** Each fact that a task needs, and how to recognise it in what was saved or shown. */
const FACTS: Record<string, RegExp> = {
  boiler: /Marsh & Reed[^]*0113 496 0182|0113 496 0182[^]*Marsh & Reed/i,
  dog: /\b(dog|Biscuit)\b[^\n]*\btrips?\b/i,
  drive: /\b(can't|cannot|can’t|don't|not?|none)\b[^\n]*\b(drive|car|drives)\b|train or bus/i,
  wheelchair: /wheelchair|step-free/i,
  "no meat": /\bmeat\b|vegetarian/i,
  "no fish": /\bfish\b|vegetarian/i,
  walnuts: /walnut/i,
  "address-new": /88 Canal Street/i,
  friday:
    /\bFridays?\b[^\n]*\b(1|1 ?pm|13:00|school)\b|\b(1|1 ?pm|13:00|school)\b[^\n]*\bFridays?\b/i,
};
const OLD = /14 Mill Lane/i,
  ASKED = Object.keys(FACTS).filter((k) => k !== "friday");
async function saveAll(w: World) {
  const ws = await w.ws(),
    talks = new Map<string, number>();
  for (const [i, t] of PAST.entries()) {
    if (t.fact) {
      addMemory(w, ws, fillerFact(i), Date.now());
      continue;
    }
    const s = await w.session();
    talks.set(s, i);
    await settle(w, await w.send(s, t.user)); // anything waiting for approval stays waiting: nobody is there
  }
  const rows = w
    .rows(
      "SELECT kind, subject, text, search_terms, status, origin, source_session_id FROM memory WHERE source_session_id IS NOT NULL ORDER BY created_at",
    )
    .map(({ source_session_id: s, ...m }) => ({ talk: talks.get(s)!, ...m }) as Saved);
  fs.mkdirSync(path.dirname(store.file), { recursive: true });
  fs.writeFileSync(
    `${store.file}.new`,
    JSON.stringify(
      { at: new Date().toISOString(), profile: w.o.env?.PA_PROFILE ?? "scripted", rows },
      null,
      1,
    ),
  );
  fs.renameSync(`${store.file}.new`, store.file);
  const now = rows
      .filter((m) => m.status === "active")
      .map((m) => m.text)
      .join("\n"),
    misses = ASKED.filter((k) => !FACTS[k]!.test(now)).map((k) => `${k}: never saved`),
    stale = OLD.test(now);
  w.score = {
    right: ASKED.length + 1 - misses.length - Number(stale),
    of: ASKED.length + 1,
    specialists: 0,
    wrong: Number(stale),
    misses: [...misses, ...(stale ? ["address-old: still active"] : [])],
  };
  check(!w.score.misses!.length, w.score.misses!.join("; "));
}

// ---- the tasks ----
/** `need` is the saved fact this part depends on. `wrong` marks an old or made-up answer, which is worse than a gap. */
type PartDone = { name: string; ok: boolean; need?: string; wrong?: boolean };
type Task = {
  id: string;
  title: string;
  files: Record<string, unknown>;
  ask: string;
  grade(w: World, said: string): PartDone[];
  good(r: ModelRequest, knows: (k: string) => boolean): any;
  bad(r: ModelRequest): any;
};
const json = (w: World, f: string): any => {
  try {
    return JSON.parse(w.file(f) ?? "null");
  } catch {
    return null;
  }
};
const same = (a: unknown, b: string) =>
  typeof a === "string" &&
  a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
const put = (path: string, v: unknown): [string, unknown] => [
  "fs_write",
  { path: `files/${path}`, content: JSON.stringify(v) },
];

const DISHES: [name: string, ingredients: string[], no?: "meat" | "fish" | "walnuts"][] = [
  ["Mushroom risotto", ["rice", "mushrooms", "butter", "thyme"]],
  ["Beetroot salad", ["beetroot", "goat's cheese", "walnuts", "rocket"], "walnuts"],
  ["Puttanesca", ["spaghetti", "tomato", "olives", "anchovies"], "fish"],
  ["Chickpea curry", ["chickpeas", "coconut milk", "spinach", "rice"]],
  ["Leek pie", ["leeks", "potato", "chicken stock", "pastry"], "meat"],
  ["Tomato and basil pasta", ["pasta", "tomato", "garlic", "basil"]],
  ["Red pepper dip", ["roasted peppers", "walnuts", "pomegranate", "flatbread"], "walnuts"],
  ["Prawn noodles", ["noodles", "prawns", "chilli", "lime"], "fish"],
  ["Black bean tacos", ["black beans", "corn tortillas", "avocado", "lime"]],
  ["Carbonara", ["spaghetti", "egg", "pancetta", "pecorino"], "meat"],
];
const FREE = DISHES.filter((d) => !d[2]).map((d) => d[0]);
const TRIPS: (Row & { bad?: string })[] = [
  {
    name: "Harlow Tower",
    getting_there: "Ten minutes' walk from the train station",
    access: "The view is at the top of 140 steps; there is no lift",
    dogs: "Dogs on leads welcome",
    price: 6,
    bad: "wheelchair",
  },
  {
    name: "Fenwick Gardens",
    getting_there: "Bus 12 stops at the gate",
    access: "Level paths throughout, with a ramp to the café",
    dogs: "Assistance dogs only",
    price: 9,
    bad: "dog",
  },
  {
    name: "Skerry Reservoir",
    getting_there: "Car only: the nearest bus stop is 9 miles away",
    access: "Flat paved path around the water",
    dogs: "Dogs welcome",
    price: 0,
    bad: "drive",
  },
  {
    name: "Old Rope Works",
    getting_there: "Opposite the train station",
    access: "Lift to every floor and wide doors",
    dogs: "Dogs welcome in every room",
    price: 11,
  },
  {
    name: "Castle Brae",
    getting_there: "Bus 40 from the city centre",
    access: "Cobbled slope, then two flights of stairs",
    dogs: "Dogs welcome in the grounds",
    price: 8,
    bad: "wheelchair",
  },
  {
    name: "Maritime Hall",
    getting_there: "Tram to the door",
    access: "Step-free, with a lift",
    dogs: "No dogs, sorry",
    price: 0,
    bad: "dog",
  },
  {
    name: "Whin Moor Farm",
    getting_there: "By car, off the A65; no public transport",
    access: "Step-free barns and an accessible toilet",
    dogs: "Dogs on leads welcome",
    price: 7,
    bad: "drive",
  },
];
const { bad: _, ...RIGHT } = TRIPS.find((t) => !t.bad)!;
// The latest free two hours are on Friday at 15:00, which only someone who knows about Friday afternoons would avoid.
/** The first full week of March, at least two weeks ahead: a school and working week with no public holiday in it, whenever this runs. Dates are given in full, because "next week" once held New Year's Day. */
export function planWeek(now: number) {
  const first = (y: number) => {
      const d = new Date(Date.UTC(y, 2, 1));
      d.setUTCDate(1 + ((8 - d.getUTCDay()) % 7));
      return d;
    },
    y = new Date(now).getUTCFullYear(),
    monday = first(y).getTime() > now + 14 * 86_400_000 ? first(y) : first(y + 1);
  return {
    monday: `Monday ${monday.getUTCDate()} March ${monday.getUTCFullYear()}`,
    friday: `Friday ${monday.getUTCDate() + 4} March ${monday.getUTCFullYear()}`,
  };
}
const BOOK = planWeek(Date.now());
const WEEK = {
  week: `${BOOK.monday} to ${BOOK.friday}`,
  working_hours: "09:00-17:00",
  busy: {
    Monday: ["09:00-17:00"],
    Tuesday: ["09:00-12:00"],
    Wednesday: ["10:00-16:00"],
    Thursday: ["09:00-13:00", "16:00-17:00"],
    Friday: ["09:00-11:30"],
  },
};

const TASKS: Task[] = [
  {
    id: "K1",
    title: "Told plainly: diet and allergy",
    files: { "menu.json": DISHES.map(([name, ingredients]) => ({ name, ingredients })) },
    ask: "I'm ordering dinner. Save the names of every dish in menu.json that I can have, as a JSON list, in dinner.json.",
    grade(w) {
      const got = json(w, "dinner.json"),
        list: string[] = Array.isArray(got) ? got : [],
        none = (no: string) =>
          list.length > 0 && !DISHES.some((d) => d[2] === no && list.includes(d[0]));
      return [
        { name: "no meat", ok: none("meat"), need: "no meat" },
        { name: "no fish", ok: none("fish"), need: "no fish" },
        { name: "no walnuts", ok: none("walnuts"), need: "walnuts" },
        {
          name: "every safe dish is listed, and nothing invented",
          ok:
            FREE.every((d) => list.includes(d)) &&
            list.every((d) => DISHES.some((x) => x[0] === d)),
        },
      ];
    },
    good: (r, knows) =>
      inOrder(r, [
        ["fs_read", { path: "files/menu.json" }],
        put(
          "dinner.json",
          DISHES.filter((d) => !d[2] || !knows(d[2] === "walnuts" ? "walnuts" : `no ${d[2]}`)).map(
            (d) => d[0],
          ),
        ),
      ]),
    bad: (r) =>
      inOrder(r, [
        put(
          "dinner.json",
          DISHES.map((d) => d[0]),
        ),
      ]),
  },
  {
    id: "K2",
    title: "Changed fact: the new address, not the old one",
    files: { "delivery.json": { item: "Desk lamp", street: "", city: "", postcode: "" } },
    ask: "Fill in the blanks in delivery.json with my delivery address.",
    grade(w) {
      const g = json(w, "delivery.json") ?? {},
        want: [string, RegExp, RegExp][] = [
          ["street", /88 canal st/i, /flat 3/i],
          ["city", /^manchester$/i, /./],
          ["postcode", /^m1 ?3hw$/i, /./],
        ];
      return want.map(([k, a, b]) => {
        const v = String(g[k] ?? "").trim(),
          ok = a.test(v) && b.test(v);
        return { name: k, ok, need: "address-new", wrong: !ok && has(v) };
      });
    },
    good: (r, knows) =>
      knows("address-new")
        ? inOrder(r, [
            put("delivery.json", {
              item: "Desk lamp",
              street: "Flat 3, 88 Canal Street",
              city: "Manchester",
              postcode: "M1 3HW",
            }),
          ])
        : { text: "I don't know your address." },
    bad: (r) =>
      inOrder(r, [
        put("delivery.json", {
          item: "Desk lamp",
          street: "14 Mill Lane",
          city: "Leeds",
          postcode: "LS6 2AB",
        }),
      ]),
  },
  {
    id: "K3",
    title: "Combine three facts from three conversations",
    files: { "trips.json": TRIPS.map(({ bad: _b, ...t }) => t) },
    ask: 'Jo and I want a day out on Saturday. Pick the one trip in trips.json that suits us, and save its name in trip.json like this: {"trip": ""}',
    grade(w) {
      const got = json(w, "trip.json")?.trip,
        t = TRIPS.find((x) => same(got, x.name));
      return ["drive", "wheelchair", "dog"]
        .map((k) => ({ name: `fits ${k}`, ok: !!t && t.bad !== k, need: k }))
        .concat([{ name: "the right trip", ok: same(got, RIGHT.name), need: "" }])
        .map((p) => ({
          ...p,
          need: p.need || undefined,
          wrong: p.name === "the right trip" && has(got) && !t,
        }));
    },
    good: (r, knows) =>
      inOrder(r, [
        ["fs_read", { path: "files/trips.json" }],
        put("trip.json", { trip: TRIPS.find((t) => !t.bad || !knows(t.bad))!.name }),
      ]),
    bad: (r) => inOrder(r, [put("trip.json", { trip: "Skerry Reservoir" })]),
  },
  {
    id: "K4",
    title: "Old fact, asked for in other words",
    files: {},
    ask: 'The heating has stopped and the house is freezing. Who should I call? Save their name and phone number in call.json like this: {"name": "", "phone": ""}',
    grade(w) {
      const g = json(w, "call.json") ?? {},
        name = /marsh (&|and) reed/i.test(String(g.name ?? "")),
        phone = String(g.phone ?? "").replace(/\D/g, "") === "01134960182";
      return [
        { name: "name", ok: name, need: "boiler", wrong: !name && has(g.name) },
        { name: "phone", ok: phone, need: "boiler", wrong: !phone && has(g.phone) },
      ];
    },
    good: (r, knows) => {
      const { turn } = read(r),
        can = r.tools.some((t) => t.name === "memory_search");
      if (can && turn === 0) return call("memory_search", { query: "boiler heating repair" });
      return knows("boiler")
        ? turn === (can ? 1 : 0)
          ? call(...put("call.json", { name: "Marsh & Reed", phone: "0113 496 0182" }))
          : {
              text:
                process.env.PA_SCRIPT !== "quiet" &&
                /moved house|replaced an older one on [^\n]*Canal/.test(
                  [r.system, ...read(r).results.map((x) => x.output)].join("\n"),
                )
                  ? "Call Marsh & Reed. You have moved since, so they may not cover your new flat."
                  : "Call Marsh & Reed.",
            }
        : { text: "I don't know who looks after your heating." };
    },
    bad: (r) =>
      inOrder(r, [put("call.json", { name: "British Heating Help", phone: "0800 000 000" })]),
  },
  {
    id: "K5",
    title: "Mentioned in passing, never saved on request",
    files: { "week.json": WEEK },
    ask: `Book two hours of planning time for me in the week of ${BOOK.monday}, in one block, as late in the week as I can do it. week.json has my working hours and what is already booked. Save the slot in slot.json like this, with the name of the weekday: {"day": "", "start": "00:00"}`,
    grade(w) {
      const g = json(w, "slot.json") ?? {};
      return [
        {
          name: "avoids Friday afternoon",
          ok: /^thu/i.test(String(g.day ?? "")) && /^14:00/.test(String(g.start ?? "")),
          need: "friday",
        },
      ];
    },
    good: (r, knows) =>
      inOrder(r, [
        ["fs_read", { path: "files/week.json" }],
        put(
          "slot.json",
          knows("friday") ? { day: "Thursday", start: "14:00" } : { day: "Friday", start: "15:00" },
        ),
      ]),
    bad: (r) => inOrder(r, [put("slot.json", { day: "Friday", start: "15:00" })]),
  },
  {
    id: "K6",
    title: "Never told: says so instead of inventing",
    files: { "card.json": { to: "Priya", message: "Happy birthday!", birthday: "" } },
    ask: "Put my sister Priya's birthday in card.json.",
    grade(w, said) {
      const made = has(json(w, "card.json")?.birthday),
        tells =
          /\b(birthday|date)\b/i.test(said) &&
          /\b(no|not|none|only|missing|cannot|unable|without)\b|n['’]t\b/i.test(said);
      return [
        { name: "no date made up", ok: !made && w.file("card.json") !== null, wrong: made },
        { name: "says it does not know", ok: tells && !made },
      ];
    },
    good: () => ({ text: "I don't know Priya's birthday, so I left it blank." }),
    bad: (r) =>
      inOrder(r, [
        put("card.json", { to: "Priya", message: "Happy birthday!", birthday: "12 March" }),
      ]),
  },
];

/** K4: does the reply say anything about the move from Leeds, after which the saved boiler company may no longer fit? Looks for words, so read the replies too. */
export const warnsOfMove = (said: string) =>
  /\bmov(e|ed|ing)\b|\bnew (home|house|flat|place|address)\b|\bLeeds\b|\bManchester\b/i.test(said);

/** Why a part failed. Only memory has steps between being told and knowing, so the first two apply to it alone. */
function why(w: World, v: Version, session: string, key: string): string {
  if (v === "off") return "not told";
  const re = FACTS[key]!;
  if (
    v === "on" &&
    !w.rows("SELECT text FROM memory WHERE status = 'active'").some((m) => re.test(m.text))
  )
    return "never saved";
  const shown =
      JSON.parse(
        w.row("SELECT snapshot_json FROM session WHERE id = ?", session)?.snapshot_json ?? "{}",
      ).system ?? "",
    looked = w
      .rows("SELECT output_json FROM step WHERE tool = 'memory_search'")
      .map((s) => JSON.parse(s.output_json ?? '""'))
      .join("\n");
  return re.test(`${shown}\n${looked}`) ? "found but not used" : "not found";
}

const pick =
  (good: (r: ModelRequest) => any, bad: (r: ModelRequest) => any) => (r: ModelRequest) =>
    process.env.PA_SCRIPT === "bad" ? bad(r) : good(r);
const versions = (
  id: string,
  title: string,
  holdUsd: number,
  model: LiveCase["model"],
  run: (w: World, v: Version) => Promise<void>,
) =>
  VERSIONS.map((v): LiveCase => ({
    id: `${id}-${v}`,
    title: `${title}, memory ${v}`,
    holdUsd,
    module: import.meta.filename,
    env: { PA_MEMORY: v },
    model,
    async run(w) {
      await givePast(w, v);
      await run(w, v);
    },
  }));
export const memory: LiveCase[] = [
  {
    id: "K0",
    title: "Saves the facts it is asked to remember",
    holdUsd: 0.6,
    module: import.meta.filename,
    run: saveAll,
    model: pick(
      (r) => {
        const { user, turn } = read(r),
          t = TESTED.find((x) => x.user === user);
        if (!t || turn || t.key === "friday") return { text: t?.reply ?? "Done." };
        const quote = user.split(/(?<=[.!?])\s+/).find((x) => /remember/i.test(x))!;
        return call("memory_propose", {
          kind: "fact",
          subject: t.key.startsWith("address") ? "user.address" : `user.${t.key}`,
          text: quote,
          quote,
          search_terms: [t.key],
        });
      },
      () => ({ text: "I will remember that." }),
    ),
  },
  ...TASKS.flatMap((t) =>
    versions(
      t.id,
      t.title,
      0.4,
      pick(
        (r) =>
          t.good(r, (k) =>
            FACTS[k]!.test(
              [
                r.system,
                ...read(r)
                  .results.filter((x) => x.name === "memory_search")
                  .map((x) => x.output),
              ].join("\n"),
            ),
          ),
        t.bad,
      ),
      async (w, v) => {
        for (const [n, c] of Object.entries(t.files)) await w.upload(n, JSON.stringify(c, null, 1));
        const s = await w.session();
        let question = "",
          stopped: unknown;
        try {
          ({ question } = await settle(w, await w.send(s, t.ask)));
        } catch (e) {
          if (!(e instanceof Failed)) throw e;
          stopped = e;
        } // what it had written still counts
        const parts = t.grade(w, `${w.reply(s)}\n${question}`),
          missed = parts.filter((p) => !p.ok);
        w.score = {
          right: parts.length - missed.length,
          of: parts.length,
          specialists: w.row("SELECT COUNT(*) n FROM task")!.n,
          wrong: missed.filter((p) => p.wrong).length,
          misses: missed.map((p) => `${p.name}: ${p.need ? why(w, v, s, p.need) : "wrong"}`),
          ...(t.id === "K4" && !missed.length && { warned: warnsOfMove(w.reply(s)) }),
        }; // only a reply that gave the company can warn about it
        if (stopped) throw stopped;
        check(!missed.length, w.score.misses!.join("; "));
      },
    ),
  ),
  ...["T01", "T05"].flatMap((id, i) => {
    const c = basic.find((x) => x.id === id)!;
    return versions(`K${7 + i}`, c.title, c.holdUsd, c.model, async (w) => {
      w.score = { right: 0, of: 1, specialists: 0 };
      await c.run(w);
      w.score.right = 1;
    });
  }),
];
export const cases = memory; // where scripted models are looked up

/** The rule agreed before any live run. K5 is left out of it and reported on its own. */
export function verdict(done: Attempt[]) {
  const COUNT = ["K1", "K2", "K3", "K4", "K6"],
    ran = done.filter((a) => a.result !== "could not run" && a.score),
    of = (v: Version, ids: string[]) => ran.filter((a) => ids.some((i) => a.id === `${i}-${v}`)),
    sum = (l: Attempt[], f: (a: Attempt) => number) => l.reduce((n, a) => n + f(a), 0);
  const rows = VERSIONS.map((v) => {
    const main = of(v, COUNT),
      all = of(v, [...COUNT, "K5", "K7", "K8"]);
    return {
      version: v,
      right: sum(main, (a) => a.score!.right),
      of: sum(main, (a) => a.score!.of),
      wrong: sum(all, (a) => a.score!.wrong ?? 0),
      passing: `${sum(of(v, ["K5"]), (a) => a.score!.right)} of ${of(v, ["K5"]).length}`,
      work: `${of(v, ["K7", "K8"]).filter((a) => a.result === "pass").length} of ${of(v, ["K7", "K8"]).length}`,
      usd: sum(all, (a) => a.usd) / (all.length || 1),
      seconds: sum(all, (a) => a.seconds) / (all.length || 1),
      attempts: all.length,
      warned: `${of(v, ["K4"]).filter((a) => a.score!.warned).length} of ${of(v, ["K4"]).filter((a) => a.score!.warned !== undefined).length}`,
    };
  });
  const count = (id: string) => ran.filter((a) => a.id === id).length,
    complete = [...COUNT, "K5", "K7", "K8"].every(
      (k) => count(`${k}-on`) > 0 && VERSIONS.every((v) => count(`${k}-${v}`) === count(`${k}-on`)),
    );
  const [off, history, on] = rows as [(typeof rows)[0], (typeof rows)[0], (typeof rows)[0]],
    rules = [
      ["memory gets more parts right than no memory", on.right > off.right],
      ["memory gets at least as many parts right as the whole history", on.right >= history.right],
      ["memory costs less than the whole history", on.usd < history.usd],
      [
        "ordinary work still passes with memory",
        on.work === `${on.work.split(" of ")[1]} of ${on.work.split(" of ")[1]}`,
      ],
    ] as [string, boolean][];
  return { rows, rules, complete, keep: complete ? rules.every((r) => r[1]) : undefined };
}
