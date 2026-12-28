// Deleting a workspace: all of it goes, nothing else does, and a crash or an outage cannot leave it half done.
import fs from "node:fs";
import path from "node:path";
import { check, equal, inOrder, read, sleep, type Case, type World } from "../world.ts";
const KEPT = ["audit", "spend"],
  WORD = "Quillwort",
  OTHER = "Marigold";
/** Every table that says which workspace a row belongs to, so one added later is checked too. */
const left = (w: World, ws: string) =>
  w
    .rows(
      "SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE 'memory_fts_%' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'workspace_id')",
    )
    .map((t) => t.name as string)
    .filter((t) => !KEPT.includes(t) && w.row(`SELECT 1 x FROM ${t} WHERE workspace_id = ?`, ws));
const del = (w: World, ws: string, name: string) => w.raw("POST", `/api/${ws}/delete`, { name }),
  told = async (r: Response) => ({ status: r.status, ...(await r.json()) }) as Record<string, any>;
const model: Case["model"] = (r) => {
  const { user } = read(r),
    word = /\b(Quillwort|Marigold)\b/.exec(user)?.[0] ?? "";
  if (user.startsWith("Slow")) return { text: "Late", delayMs: 3000 };
  if (user.startsWith("Mail"))
    return inOrder(r, [
      [
        "mail_send",
        { to: ["sam@home.test"], subject: word, body: word, attachments: ["files/in.txt"] },
      ],
    ]);
  if (user.startsWith("Read"))
    return inOrder(r, [
      ["gmail_search", { query: "" }],
      ["gmail_read", { id: "m1" }],
    ]);
  return inOrder(r, [
    ["memory_propose", { kind: "fact", subject: "user.plant", text: "x", quote: `I grow ${word}` }],
    ["skill_propose", { name: "plants", description: word, body: word }],
    ["fs_write", { path: "files/plant.txt", content: word }],
    ["shell_exec", { command: `echo ${word} > note.txt; ln -s /etc link` }],
  ]);
};
/** Fills a workspace with one of everything. */
async function fill(w: World, ws: string, word: string) {
  await w.upload("in.txt", word, ws);
  const ask = async (t: string) => {
    const run = await w.send(await w.session(ws), t, ws);
    await w.until(run, "completed");
    return run;
  };
  await ask(`Remember that I grow ${word}`);
  const run = await w.send(await w.session(ws), `Mail ${word}`, ws);
  await w.until(run, "waiting_approval");
  const a = (await w.api("GET", `${ws}/approvals`)).find((x: any) => x.status === "pending");
  await w.api("POST", `${ws}/approvals/${a.id}`, { decision: "approve", hash: a.hash });
  await w.until(run, "completed");
  await w.api("POST", `${ws}/schedules`, {
    title: word,
    task: word,
    cron: "0 7 * * *",
    timeZone: "UTC",
  });
}
export const removeCases: Case[] = [
  {
    id: "W01",
    title: "Deleting a workspace removes all of it, and nothing of the others",
    env: { PA_PRACTICE_MAIL: "1" },
    model,
    async run(w) {
      const a = await w.ws(),
        b = (await w.api("POST", "workspaces", { name: "Garden" })).id as string;
      await fill(w, a, OTHER);
      await fill(w, b, WORD);
      check(w.findOnDisk(WORD).length > 0, "the test has nothing to delete");
      const other = left(w, a),
        before = w.findOnDisk(OTHER),
        spent = w.row("SELECT COUNT(*) n FROM spend")!.n;
      const p = await w.api("GET", `${b}/removal`);
      equal(
        [p.name, p.only, p.chats, p.memories, p.files, p.skills, p.schedules, p.working],
        ["Garden", false, 2, 1, 2, 1, 1, 0],
        "what you are shown first",
      );
      equal((await del(w, b, "garden")).status, 409, "a name that does not match");
      check(left(w, b).length > 8, "something was deleted without your yes");
      const r = await told(await del(w, b, "Garden"));
      equal([r.status, r.cleared], [200, true], `deleting: ${r.error}`);
      equal(left(w, b), [], "tables that still hold it");
      equal(w.findOnDisk(WORD), [], "files that still hold its words");
      equal(
        w.findOnDisk(b).filter((f) => !f.startsWith("app.db")),
        [],
        "files that name it",
      );
      check(!fs.existsSync(path.join(w.data, "workspaces", b)), "its folder");
      equal(
        w.mail.mails.map((m) => m.subject),
        [OTHER],
        "practice emails left",
      );
      check(fs.readFileSync("/etc/hosts").length > 0, "a link was followed");
      equal(
        [
          left(w, a),
          w.findOnDisk(OTHER).filter((f) => !f.startsWith("app.db")),
          w.file("plant.txt", a),
        ],
        [other, before.filter((f) => !f.startsWith("app.db")), OTHER],
        "the other workspace",
      );
      check(
        w.rows("SELECT 1 FROM audit WHERE workspace_id = ?", b).length > 0 &&
          w.row("SELECT COUNT(*) n FROM spend")!.n === spent,
        "the action record or the spending was deleted",
      );
      equal((await w.raw("GET", `/api/${b}/sessions`)).status, 404, "opening it afterwards");
      equal((await told(await del(w, a, "Personal"))).status, 409, "deleting the only one left");
      await w.restart();
      equal(
        (await w.api("GET", "workspaces")).map((x: any) => x.id),
        [a],
        "after a restart",
      );
      await w.ask(await w.session(), `Remember that I grow ${OTHER}`);
    },
  },
  {
    id: "W02",
    title: "Deleting stops running work first, and only one workspace goes at a time",
    model,
    async run(w) {
      const a = await w.ws(),
        b = (await w.api("POST", "workspaces", { name: "B" })).id as string,
        slow = await w.send(await w.session(b), "Slow", b);
      await w.until(slow, "running");
      const wait = await w.send(await w.session(b), "Mail x", b).catch(() => "");
      await sleep(300);
      equal(
        (await w.api("GET", `${b}/removal`)).working >= 1,
        true,
        "unfinished work you are told about",
      );
      const t0 = Date.now(),
        both = await Promise.all([del(w, b, "B"), del(w, a, "Personal")]);
      equal(both.map((r) => r.status).sort(), [200, 409], "two deletions at once");
      check(Date.now() - t0 < 2500, "it waited for the slow reply");
      const list = await w.api("GET", "workspaces");
      equal(list.length, 1, "workspaces left");
      const gone = list[0].id === a ? b : a;
      equal(left(w, gone), [], "tables that still hold it");
      await sleep(3500);
      equal(left(w, gone), [], "rows written afterwards"); // longer than the slow reply, so work that was not stopped would show
      check(
        !!wait && !/run failed|Something went wrong/.test(w.log),
        `errors: ${w.log.slice(-400)}`,
      );
    },
  },
  {
    id: "W03",
    title: "A deletion cut off by a crash is finished at the next start",
    env: { PA_PRACTICE_MAIL: "1" },
    model,
    async run(w) {
      const b = (await w.api("POST", "workspaces", { name: "Garden" })).id as string;
      await fill(w, b, WORD);
      await w.restart({ PA_CRASH_AT: "remove:after_database:1" });
      await del(w, b, "Garden").catch(() => {});
      await w.died();
      check(fs.existsSync(path.join(w.data, "workspaces", b)), "the crash came too late");
      await w.restart();
      equal(
        [
          left(w, b),
          w.findOnDisk(WORD),
          w.mail.mails.length,
          w.rows("SELECT * FROM remove_job").length,
        ],
        [[], [], 0, 0],
        "what is left",
      );
      check(!fs.existsSync(path.join(w.data, "workspaces", b)), "its folder");
    },
  },
  {
    id: "W04",
    title: "Deleting a workspace also ends its Gmail access",
    letters: [
      {
        id: "m1",
        from: "Sam <sam@home.test>",
        subject: "Hello",
        text: `${WORD} ${"long ".repeat(4000)}`,
      },
    ],
    model,
    async run(w) {
      const g = w.google!,
        a = await w.ws(),
        token = () => fs.readFileSync(path.join(w.dir, "vault.json"), "utf8");
      await w.signIn();
      const b = (await w.api("POST", "workspaces", { name: "Spare" })).id as string;
      await w.ask(await w.session(), "Read my email");
      check(w.findOnDisk(WORD).length > 0, "the test has nothing to delete");
      equal(
        (await w.api("GET", `${a}/removal`)).gmail,
        "you@gmail.test",
        "the address you are shown",
      );
      await w.restart({ PA_GOOGLE_URL: "" });
      const off = await told(await del(w, a, "Personal"));
      check(
        off.status === 409 &&
          /switched off/.test(off.error) &&
          g.refresh.size === 1 &&
          left(w, a).length > 0,
        "deleting while Gmail is switched off",
      );
      await w.restart();
      const r = await told(await del(w, a, "Personal"));
      equal(
        [r.status, r.revoked, g.refresh.size, token(), w.findOnDisk(WORD), left(w, a)],
        [200, true, 0, "{}", [], []],
        "the access, the token and the email text",
      );
      equal(
        (await w.api("GET", "workspaces")).map((x: any) => x.id),
        [b],
        "workspaces left",
      );
      const again = (await w.api("POST", "workspaces", { name: "Two" })).id as string,
        { url } = await w.api("POST", `${again}/gmail/connect`, {
          clientId: "pretend-client",
          clientSecret: "pretend-secret",
        }),
        late = g.allow(url);
      await fetch(
        g.allow(
          (
            await w.api("POST", `${b}/gmail/connect`, {
              clientId: "pretend-client",
              clientSecret: "pretend-secret",
            })
          ).url,
        ),
      );
      g.down = true;
      const cut = await told(await del(w, b, "Spare"));
      equal([cut.status, cut.revoked, token()], [200, false, "{}"], "with Google unreachable");
      g.down = false;
      await w.api("POST", "workspaces", { name: "Three" });
      await del(w, again, "Two");
      equal(
        [(await fetch(late)).status, token()],
        [400, "{}"],
        "a sign-in finished after its workspace was deleted",
      );
    },
  },
  {
    id: "W05",
    title: "An empty workspace needs only a yes, and anything in it brings the name back",
    model,
    async run(w) {
      const make = async (name: string) =>
          (await w.api("POST", "workspaces", { name })).id as string,
        plainYes = (ws: string) => w.raw("POST", `/api/${ws}/delete`, {}),
        first = await w.ws(),
        a = await make("Empty");
      equal((await w.api("GET", `${a}/removal`)).empty, true, "a new workspace");
      equal((await plainYes(a)).status, 200, "deleting an empty one");
      equal(left(w, a), [], "tables that still hold it");
      const fill: [string, (ws: string) => Promise<unknown>][] = [
        ["a chat", (ws) => w.session(ws)],
        ["a file", (ws) => w.upload("a.txt", "x", ws)],
        [
          "a schedule",
          (ws) =>
            w.api("POST", `${ws}/schedules`, {
              title: "t",
              task: "t",
              cron: "0 7 * * *",
              timeZone: "UTC",
            }),
        ],
        [
          "a memory and a skill",
          async (ws) =>
            w.until(
              await w.send(await w.session(ws), `Remember that I grow ${WORD}`, ws),
              "completed",
            ),
        ],
      ];
      for (const [what, add] of fill) {
        const b = await make(what);
        await add(b);
        if (what === "a memory and a skill") {
          const p = await w.api("GET", `${b}/removal`);
          equal([p.memories, p.skills], [1, 1], "what the agent saved");
        }
        const r = await told(await plainYes(b));
        check(
          r.status === 409 && /no longer empty/.test(r.error) && left(w, b).length > 0,
          `${what} was deleted by a plain yes`,
        );
        equal((await del(w, b, "wrong")).status, 409, "a wrong name");
        equal((await del(w, b, what)).status, 200, `with its name: ${what}`);
      }
      equal(
        (await w.api("GET", "workspaces")).map((x: any) => x.id),
        [first],
        "workspaces left",
      );
    },
  },
];
