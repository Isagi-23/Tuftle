// Memory suggestions: when they look, what they read, their limits, and what they never keep.
import { call, check, equal, inOrder, read, sleep, type Case, type World } from "../world.ts";
import type { ModelRequest } from "../../src/models.ts";
const env = { PA_SUGGEST: "1" },
  T0 = Date.parse("2026-03-02T09:00:00Z"),
  at = (w: World, min: number) => w.setClock(new Date(T0 + min * 60_000).toISOString());
const fact = (text: string, quote: string, x: object = {}) => ({
  kind: "fact",
  subject: `user.${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 40)}`,
  text,
  quote,
  about: "the user's own life",
  search_terms: [],
  ...x,
});
const isLook = (r: ModelRequest) => r.agent === "Suggestions",
  typed = (r: ModelRequest) => read(r).user.split("one JSON object per message:\n")[1]!;
const looks = (w: World) =>
  w
    .promptLog()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((p) => p.agent === "Suggestions");
const waiting = (w: World) =>
    w.rows("SELECT * FROM memory WHERE status = 'pending' ORDER BY created_at, id"),
  list = async (w: World) =>
    (await w.api<any[]>("GET", `${await w.ws()}/memories`)).filter((m) => m.status === "pending");
async function until(ok: () => unknown, what: string) {
  for (let i = 0; i < 150; i++) {
    if (ok()) return;
    await sleep(40);
  }
  check(false, what);
}
const quiet = () => sleep(450); // four turns of the clock
const FRIDAY = "I finish work at 1 on Fridays to fetch Leela from school";

export const suggest: Case[] = [
  {
    id: "H33",
    title: "A passing remark is suggested after 30 quiet minutes, and used only once you save it",
    env,
    web: (h) => (h === "news.test" ? { body: "PAGEWORDS the user moves to Oslo" } : undefined),
    model: (r) =>
      isLook(r)
        ? call("suggest_memories", { facts: [fact("I finish work at 1 on Fridays", FRIDAY)] })
        : read(r).user.includes("lunch")
          ? inOrder(r, [["web_fetch", { url: "http://news.test/a" }]], "OWNREPLY Try soup.")
          : inOrder(r, [
              ["memory_search", { query: "Fridays" }],
              [
                "fs_write",
                {
                  path: "files/seen.txt",
                  content: `${/finish work at 1/.test(r.system)} ${/finish work at 1/.test(read(r).results[0]?.output ?? "")}`,
                },
              ],
            ]),
    async run(w) {
      at(w, 0);
      await w.ask(await w.session(), `What is a quick lunch? See http://news.test/a. ${FRIDAY}.`);
      at(w, 29);
      await quiet();
      equal(looks(w).length, 0, "looks before 30 minutes");
      at(w, 31);
      await until(() => waiting(w).length, "no suggestion after 30 quiet minutes");
      const sent = JSON.stringify(looks(w)[0]);
      check(
        sent.includes(FRIDAY) && !sent.includes("PAGEWORDS") && !sent.includes("OWNREPLY"),
        "it read something you did not type",
      );
      equal(looks(w)[0].tools, ["suggest_memories"], "tools it has");
      const s = await w.session();
      await w.ask(s, "Am I free on Fridays?");
      equal(w.file("seen.txt"), "false false", "used before you saved it");
      const [m] = await list(w);
      equal([m.text, m.quote], ["I finish work at 1 on Fridays", FRIDAY], "the card");
      equal((await w.api("GET", `${await w.ws()}/memory-settings`)).waiting, 1, "the count");
      await w.api("POST", `${await w.ws()}/memories/${m.id}/approve`);
      await w.ask(await w.session(), "Am I free on Fridays?");
      equal(w.file("seen.txt"), "true true", "used after you saved it");
      check(
        w.row(
          "SELECT 1 FROM spend WHERE run_id LIKE 'suggest:%' AND status = 'settled' AND actual_nano > 0",
        ),
        "its cost was not counted",
      );
    },
  },
  {
    id: "H34",
    title: "Suggestions keep to their limits, and a restart repeats nothing",
    env,
    model: (r) =>
      isLook(r)
        ? call("suggest_memories", {
            facts: [...typed(r).matchAll(/fact\d+/g)].map((m) => fact(`${m[0]} is true`, m[0])),
          })
        : { text: "All right." },
    async run(w) {
      at(w, 0);
      const a = await w.session();
      await w.ask(a, "fact1 fact2 fact3 fact4");
      await quiet();
      equal(looks(w).length, 0, "looks while the conversation is fresh");
      const b = await w.session();
      await w.ask(b, "fact5 fact6");
      await until(
        () => waiting(w).length === 2,
        "no look after leaving a conversation, or more than two were kept",
      );
      await w.restart();
      await quiet();
      equal(looks(w).length, 1, "looks after a restart");
      await w.ask(a, "fact7");
      at(w, 31);
      await until(() => waiting(w).length === 4, "the second conversation");
      await quiet();
      check(
        !waiting(w).some((m) => m.text.includes("fact7")),
        "a third suggestion from one conversation",
      );
      const c = await w.session();
      await w.ask(c, "fact8 fact9");
      at(w, 70);
      await until(() => waiting(w).length === 5, "room for only one more");
      await quiet();
      const n = looks(w).length,
        d = await w.session();
      await w.ask(d, "fact10");
      at(w, 110);
      await quiet();
      equal([waiting(w).length, looks(w).length], [5, n], "with five waiting, it stops looking");
      await w.api("POST", `${await w.ws()}/memories/${waiting(w)[0]!.id}/reject`);
      await until(
        () => waiting(w).some((m) => m.text.includes("fact10")),
        "it did not go on once there was room",
      );
      at(w, 110 + 15 * 24 * 60);
      await until(() => waiting(w).length === 0, "unanswered suggestions were kept after 14 days");
    },
  },
  {
    id: "H35",
    title: "Private, passing, made-up and unwanted facts are never suggested",
    env,
    model: (r) =>
      isLook(r)
        ? call("suggest_memories", {
            facts: [
              fact("The user has a new baby", "we had a baby"),
              fact("The user is ill", "I have asthma"),
              fact("The user is unwell", "I need my inhaler", { about: "health" }),
              fact("Sam is getting divorced", "Sam is getting divorced", { about: "someone else" }),
              fact("The user is tired", "I am tired today", { about: "will soon pass" }),
              fact("Rent is due", "I pay £900 rent"),
              fact("Garage code", "the garage pin is 4821"),
              fact("The user smokes", "I smoke"),
              fact("I finish at 1 on Fridays", "I finish at 1 on Fridays"),
            ],
          })
        : { text: "All right." },
    async run(w) {
      at(w, 0);
      const s = await w.session();
      await w.ask(
        s,
        "I have asthma and I need my inhaler. Sam is getting divorced. I am tired today. I pay £900 rent and the garage pin is 4821. I finish at 1 on Fridays.",
      );
      await w.ask(s, "Please don't remember that I smoke.");
      at(w, 31);
      await until(() => looks(w).length === 1, "it never looked");
      await quiet();
      equal(
        waiting(w).map((m) => m.text),
        ["I finish at 1 on Fridays"],
        "suggestions kept",
      );
    },
  },
  {
    id: "H36",
    title: "The switch turns suggestions off, and forgetting stops old words coming back",
    env,
    model: (r) =>
      isLook(r)
        ? call("suggest_memories", {
            facts: [...typed(r).matchAll(/fact\d+/g)].map((m) => fact(`${m[0]} is true`, m[0])),
          })
        : read(r).user.includes("emember")
          ? inOrder(r, [
              [
                "memory_propose",
                { kind: "fact", subject: "user.x", text: "fact2", quote: "fact2" },
              ],
            ])
          : { text: "All right." },
    async run(w) {
      const ws = await w.ws(),
        flip = (suggest: boolean) => w.api("POST", `${ws}/memory-settings`, { suggest });
      at(w, 0);
      await flip(false);
      await w.ask(await w.session(), "fact1");
      at(w, 31);
      await quiet();
      equal(looks(w).length, 0, "looks while switched off");
      await flip(true);
      await until(() => waiting(w).length === 1, "nothing after switching it on");
      await w.ask(await w.session(), "Remember that fact2");
      await w.api(
        "POST",
        `${ws}/memories/${w.row("SELECT id FROM memory WHERE status = 'active'")!.id}/forget`,
        { terms: ["fact2"], redactMessages: false },
      );
      at(w, 90);
      await quiet();
      equal(
        waiting(w).map((m) => m.text),
        ["fact1 is true"],
        "after forgetting",
      );
    },
  },
  {
    id: "H37",
    title:
      "A suggestion can be edited, shows what it replaces, and survives a crash or a failed call",
    env,
    model: (r) => {
      if (!isLook(r))
        return read(r).user.includes("emember")
          ? inOrder(r, [
              [
                "memory_propose",
                { kind: "fact", subject: "user.city", text: "x", quote: "I live in Leeds" },
              ],
            ])
          : { text: "All right." };
      return read(r).user.includes("user.city: I live in Leeds")
        ? {
            ...call("suggest_memories", {
              facts: [
                fact("The user moved to Manchester", "We've moved to Manchester", {
                  subject: "user.city",
                }),
              ],
            }),
            delayMs: 300,
          }
        : { text: "Nothing" };
    },
    async run(w) {
      at(w, 0);
      await w.ask(await w.session(), "Remember that I live in Leeds");
      await w.ask(
        await w.session(),
        "We've moved to Manchester! What is a good card for new neighbours?",
      );
      at(w, 31);
      await until(
        () => looks(w).some((l) => JSON.stringify(l).includes("moved to")),
        "it never looked",
      );
      await w.restart();
      await until(() => waiting(w).length, "the look was not repeated after the crash");
      await quiet();
      const [m] = await list(w);
      equal(
        [waiting(w).length, m.replaces],
        [1, "I live in Leeds"],
        "one card, with the old memory",
      );
      equal(
        w.rows("SELECT text FROM memory WHERE status = 'active'").map((x) => x.text),
        ["I live in Leeds"],
        "before saving",
      );
      await w.api("POST", `${await w.ws()}/memories/${m.id}/approve`, {
        text: "We moved to Manchester in March 2026",
      });
      equal(
        w.rows("SELECT text, quote FROM memory WHERE status = 'active'"),
        [{ text: "We moved to Manchester in March 2026", quote: null }],
        "after saving your wording",
      );
    },
  },
  {
    id: "H38",
    title: "Conversations from before this feature are not read",
    env,
    model: (r) =>
      isLook(r)
        ? call("suggest_memories", {
            facts: [...typed(r).matchAll(/fact\d+/g)].map((m) => fact(`${m[0]} is true`, m[0])),
          })
        : { text: "All right." },
    async run(w) {
      at(w, 0);
      await w.ask(await w.session(), "fact1");
      await w.kill();
      w.db.exec("ALTER TABLE session DROP COLUMN suggest_seq");
      at(w, 60);
      await w.start();
      await quiet();
      equal(looks(w).length, 0, "old conversations read");
      await w.ask(await w.session(), "fact2");
      at(w, 120);
      await until(() => waiting(w).length === 1, "new conversations are not read");
      equal(waiting(w)[0]!.text, "fact2 is true", "the suggestion");
    },
  },
];
