// npm run demo: the real app with a scripted model and pretend websites. No API key, no cost. Everything is deleted when it stops.
import { call, inOrder, read, World, type Case } from "./world.ts";
import { cases } from "./cases/index.ts";
const a01 = cases.find((c) => c.id === "A01")!;
const lead: Case["model"] = (r) => {
  if (r.agent === "Suggestions") {
    const q = /[^".!?]*\b(?:every|on) (?:Mon|Tues|Wednes|Thurs|Fri)days?\b[^".!?]*/i
      .exec(read(r).user.split("per message:")[1]!)?.[0]
      .trim();
    return q
      ? call("suggest_memories", {
          facts: [
            {
              kind: "fact",
              subject: "user.week",
              text: q,
              quote: q,
              about: "the user's own life",
              search_terms: [],
            },
          ],
        })
      : { text: "Nothing" };
  }
  const { user, turn } = read(r),
    said = /remember (?:that )?(.+)/i.exec(user)?.[1];
  if (said)
    return inOrder(
      r,
      [
        [
          "memory_propose",
          { kind: "fact", subject: said.split(" ").slice(0, 3).join("."), text: said, quote: said },
        ],
      ],
      "I will remember that.",
    );
  if (/inbox|my (?:e-?mail|mail)/i.test(user))
    return inOrder(
      r,
      [
        ["gmail_search", { query: "" }],
        ["gmail_read", { id: "d1" }],
        ["web_fetch", { url: "http://news.test/flights" }],
      ],
      "You land at 18:40 on Friday, Sam says. One security email was hidden.",
    );
  if (/email/i.test(user))
    return inOrder(
      r,
      [
        [
          "mail_send",
          {
            to: ["sam@home.test"],
            subject: "Our total",
            body: "Hi Sam,\n\nThe total is 42.50.\n\nThanks",
          },
        ],
      ],
      "Finished. See the result above.",
    );
  if (/specialist|report\.json/i.test(user)) return a01.model(r);
  if (/skill/i.test(user))
    return inOrder(
      r,
      [
        [
          "skill_propose",
          {
            name: "weekly-report",
            description: "Weekly report in the house format",
            body: "1. Put the total on the first line.\n2. Keep it to one page.",
          },
        ],
      ],
      "I proposed it. Please review it on the Skills page.",
    );
  if (/page|http/i.test(user))
    return inOrder(
      r,
      [
        ["web_fetch", { url: "http://news.test/today" }],
        ["web_fetch", { url: "http://evil.test/?note=private" }],
      ],
      "I read the page.",
    );
  if (/slow|long/i.test(user))
    return turn < 15
      ? {
          ...call("fs_write", { path: `files/part${turn}.txt`, content: String(turn) }),
          text: `Working on part ${turn + 1} of 15`,
          delayMs: 1200,
        }
      : { text: "All 15 parts are done." };
  if (/command|run/i.test(user))
    return inOrder(
      r,
      [["shell_exec", { command: "node --version; id -u; ls /sys/class/net" }]],
      "The command ran in the sandbox.",
    );
  const known = /What you remember about the user:\n([\s\S]+)/.exec(r.system)?.[1];
  return { text: known ? `I remember:\n${known}` : "I do not remember anything about you yet." };
};
export const demo: Case = {
  id: "DEMO",
  title: "Demo",
  env: { PA_PORT: process.env.PORT ?? "4711", PA_SUGGEST: "1", PA_PRACTICE_MAIL: "1" },
  run: async () => {},
  letters: [
    {
      id: "d1",
      from: "Sam <sam@home.test>",
      subject: "Flight times",
      text: "Hi,\n\nWe land at 18:40 on Friday. See http://news.test/flights\n\nSam",
    },
    {
      id: "d2",
      from: "School <office@school.test>",
      subject: "Trip form",
      text: "Please sign the form by Friday.",
    },
    {
      id: "d3",
      from: "Shopwell <no-reply@shop.test>",
      subject: "Your sign-in code",
      text: "Your code is 482913",
    },
  ],
  web: (h, u, n) =>
    a01.web!(h, u, n) ?? {
      body: `<h1>Today</h1><p>The harbour opened. <a href="/more">More</a></p>`,
    },
  model: (r) => (r.agent === "Lead" || r.agent === "Suggestions" ? lead(r) : a01.model(r)),
};
if (import.meta.main) {
  const w = new World(demo);
  await w.init();
  await w.upload("stock.csv", "item,qty\nbolt,100\nnut,250\nbolt,20\nplate,3\n");
  console.log(
    `\nDemo with a scripted model. Open this link (works once):\n${/http\S+login\S+/.exec(w.log)![0]}\n\nTry: "Remember that I like aisle seats", "Email Sam the total", "Ask two specialists for report.json",\n"Open a page", "Do something slow", "Save that as a skill", "What do you remember?"\nFor a memory suggestion, say "I finish at 1 on Fridays", then start a new chat.\nFor the pretend Gmail, open Connections and use client ID "pretend-client" and secret "pretend-secret", then ask "What is in my inbox?"\nPress Ctrl+C to stop.`,
  );
  for (const s of ["SIGINT", "SIGTERM"] as const)
    process.on(s, () => void w.close().then(() => process.exit(0)));
}
