// Two harder tasks for comparing one agent with a team. Both are ordinary writing with many rules or changes.
// The meeting notes in H2 repeat their phrasing, so a model can also solve them with a script, and in the first live run both sides did.
// H1 splits easily: 60 separate claims, one set of rules. H2 does not: later notes change, undo and correct earlier ones.
import type { Task } from "./compare.ts";
/** The same "random" choices every time, so every attempt gets the same files. */
function chance(seed: number) {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return {
    n: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
    of: <T>(l: readonly T[]) => l[Math.floor(next() * l.length)]!,
    yes: (p: number) => next() < p,
    shuffle: <T>(l: T[]) =>
      l
        .map((x) => [next(), x] as const)
        .sort((a, b) => a[0] - b[0])
        .map((x) => x[1]),
  };
}
const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)),
  iso = (d: Date) => d.toISOString().slice(0, 10),
  say = (d: Date) =>
    `${d.getUTCDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getUTCMonth()]}`;
const e = (n: number) => `€${Number.isInteger(n) ? n : n.toFixed(2)}`,
  two = (n: number) => String(n).padStart(2, "0"),
  words = ["", "one", "two", "three", "four", "five", "six"];

// ---- H1 ----
const POLICY = `Expenses policy

1. We pay what was spent, up to the limits below. Add up what is payable for each item in the claim.
2. Meals: at most €45 per person for a meal in Ireland, and €60 per person anywhere else. If several people ate, multiply the limit by the number of people, counting the employee.
3. We never pay for alcohol. Take it off the bill first, then apply the meal limit to what is left.
4. Hotels: at most €160 per night. In Paris, Rome, Madrid and Berlin, at most €210 per night.
5. Taxis: paid in full if the pick-up was before 06:00 or after 22:00, or if the employee was carrying work equipment. Otherwise we pay half.
6. No receipt: an item without a receipt is paid only if the whole bill for that item was €25 or less. If it was, the other rules still apply.
7. Late claims: a claim sent more than 30 days after the last day of the trip is not paid at all, unless the manager agreed to the delay in writing before those 30 days were over.
8. If the employee corrects a figure, use the corrected one.
`;
const THING = ["dinner", "hotel", "taxi"],
  WHO = [
    "Aoife Byrne",
    "Tomas Reyes",
    "Lena Vogt",
    "Sami Haddad",
    "Niamh Walsh",
    "Piotr Zielak",
    "Grace Oduya",
    "Marco Bellini",
    "Yuki Tanabe",
    "Orla Keane",
  ],
  CITY: [string, boolean, boolean][] = [
    ["Cork", false, false],
    ["Galway", false, false],
    ["Limerick", false, false],
    ["Paris", true, true],
    ["Berlin", true, true],
    ["Rome", true, true],
    ["Lyon", true, false],
    ["Munich", true, false],
    ["Porto", true, false],
    ["Ghent", true, false],
  ];
export const claims = (() => {
  const r = chance(4177);
  return Array.from({ length: 60 }, (_, i) => {
    const [city, abroad, capital] = r.of(CITY),
      nights = r.n(1, 4),
      end = r.n(20, 110),
      start = end - nights,
      items: { text: string; pay: number; why: string }[] = [];
    const noReceipt = r.yes(0.3) ? r.n(0, 2) : -1,
      fix = r.yes(0.35) ? r.n(0, 2) : -1;
    const lost = (k: number) =>
        noReceipt === k
          ? ` ${r.of([`I'm afraid the receipt for the ${THING[k]} has gone missing.`, `I never got a receipt for the ${THING[k]}.`, `The ${THING[k]} receipt went through the wash, so I can't attach it.`])}`
          : "",
      corrected = (k: number, right: number, wrong: number) =>
        fix === k
          ? ` ${r.of([`Sorry, I've just looked again: the ${THING[k]} was ${e(right)}, not ${e(wrong)}.`, `Correction: the ${THING[k]} bill says ${e(right)}, so please ignore the ${e(wrong)}.`])}`
          : "";
    {
      // a meal
      const people = r.n(1, 4),
        cap = (abroad ? 60 : 45) * people,
        total = r.yes(0.2) ? r.n(14, 25) : Math.round(cap * r.of([0.6, 0.8, 1.1, 1.25, 1.4])),
        drink = total > 30 && r.yes(0.5) ? r.n(8, Math.max(9, Math.floor(total / 4))) : 0,
        wrong = total + 10;
      const pay = noReceipt === 0 && total > 25 ? 0 : Math.min(total - drink, cap),
        shown = fix === 0 ? wrong : total;
      const with_ =
        people === 1
          ? r.of(["I ate alone", "It was just me"])
          : r.of([
              `I took ${words[people - 1]} ${people === 2 ? "customer" : "customers"} along`,
              `There were ${words[people]} of us at the table, me included`,
            ]);
      const wine = drink
        ? ` ${r.of([`${e(drink)} of that was wine.`, `The bill includes ${e(drink)} for beer.`, `That figure has two rounds of drinks in it, all alcoholic, for ${e(drink)}.`])}`
        : r
            .of(["", " We drank only water.", " No alcohol was ordered."])
            .replace("We drank", people === 1 ? "I drank" : "We drank");
      items.push({
        pay,
        why: `meal ${total} drink ${drink} cap ${cap}${noReceipt === 0 ? " no receipt" : ""}`,
        text: `${r.of([`Dinner on the ${r.of(["first", "last"])} evening was ${e(shown)}.`, `I spent ${e(shown)} on one dinner.`, `Dinner came to ${e(shown)}.`])} ${with_}.${corrected(0, total, wrong)}${wine}${lost(0)}`,
      });
    }
    {
      // a hotel
      const cap = capital ? 210 : 160,
        each = r.of([95, 128, 149, 172, 198, 225, 240]),
        total = each * nights,
        wrong = total + 30,
        shown = fix === 1 ? wrong : total,
        pay = noReceipt === 1 ? 0 : Math.min(total, cap * nights);
      items.push({
        pay,
        why: `hotel ${total} cap ${cap * nights}${noReceipt === 1 ? " no receipt" : ""}`,
        text: `${r.of([`The hotel was ${e(shown)} for the whole stay.`, `I paid ${e(shown)} in all for the room.`, `My hotel bill came to ${e(shown)} altogether.`])}${corrected(1, total, wrong)}${r.of(["", " Breakfast was part of the price.", " The lift was broken all week."])}${lost(1)}`,
      });
    }
    if (r.yes(0.75)) {
      // a taxi
      const total = r.of([14, 18, 22, 24, 32, 38, 46, 54]),
        wrong = total + 6,
        shown = fix === 2 ? wrong : total,
        kind = r.of(["early", "late", "gear", "day", "day"]),
        full = kind !== "day",
        pay = noReceipt === 2 && total > 25 ? 0 : full ? total : total / 2;
      const when = {
        early: r.of([
          "It picked me up at 05:20",
          "The driver came at twenty to six in the morning",
        ]),
        late: r.of(["I got in at 22:50", "It was gone eleven at night when it picked me up"]),
        gear: r.of([
          "I got in at 14:10 with the survey instruments for the site",
          "It was mid-morning, and I had the demo machine with me for the customer",
        ]),
        day: r.of([
          "I got in at 17:30, as I was tired",
          "It was raining at lunchtime and I had only my handbag",
          "It picked me up at 21:15 with my own suitcase",
        ]),
      }[kind];
      items.push({
        pay,
        why: `taxi ${total} ${kind}${noReceipt === 2 ? " no receipt" : ""}`,
        text: `${r.of([`There was also a taxi for ${e(shown)}.`, `I took one taxi, ${e(shown)}.`])} ${when}.${corrected(2, total, wrong)}${lost(2)}`,
      });
    }
    const late = r.of([
        "no",
        "no",
        "no",
        "no",
        "no",
        "edge",
        "edge",
        "written",
        "written",
        "plain",
        "phone",
        "after",
      ]),
      sent = end + (late === "no" ? r.n(3, 26) : late === "edge" ? 30 : r.n(34, 48)),
      paid = !["plain", "phone", "after"].includes(late);
    const excuse = {
      no: "",
      edge: "",
      plain: " I know this is a little late; I was on leave.",
      phone:
        " My manager told me on the phone, a week after I got back, that sending this late was fine.",
      after: ` My manager emailed me on ${say(day(end + 32))} to say the delay was fine.`,
      written: ` My manager emailed me on ${say(day(end + 12))} to agree that I could send this late.`,
    }[late];
    const id = `K${two(i + 1)}`,
      chat = r.of([
        "The customer was pleased with the visit.",
        "The training went well.",
        "We signed the renewal.",
        "The site was colder than expected.",
        "I would stay there again.",
      ]);
    return {
      id,
      late,
      items,
      pay: paid ? Math.round(items.reduce((n, x) => n + x.pay, 0) * 100) / 100 : 0,
      text: `Claim ${id}\nFrom: ${r.of(WHO)}\nSent: ${say(day(sent))} 2026\n\nI was in ${city} for work. I arrived on ${say(day(start))} and left on ${say(day(end))}, so ${words[nights]} ${nights === 1 ? "night" : "nights"}. ${[...r.shuffle(items.map((x) => x.text)), chat].join(" ")}${excuse}\n`,
    };
  });
})();

// ---- H2 ----
const JOBS = [
    "Orchard",
    "Lantern",
    "Compass",
    "Harvest",
    "Bridge",
    "Meadow",
    "Anchor",
    "Quarry",
    "Willow",
    "Beacon",
    "Summit",
    "Ferry",
  ],
  TEAM = ["Ana", "Ben", "Chloe", "Dev", "Ella", "Farid", "Gwen", "Hugo"];
export const notes = (() => {
  const r = chance(90210);
  type Job = { owner: string; due: number; budget: number; before?: number; step?: number };
  const now: Record<string, Job> = {};
  const files: Record<string, string> = {},
    put = (n: number, l: string[]) => {
      files[`notes/${iso(day(n))}.txt`] =
        `Planning meeting, ${say(day(n))} 2026\n\n${l.join("\n\n")}\n`;
    };
  put(5, [
    "First meeting. We agreed who runs each project, when it is due, and its budget.",
    ...JOBS.map((j) => {
      const x = (now[j] = { owner: r.of(TEAM), due: r.n(150, 240), budget: r.n(20, 90) * 100 });
      return `${j}: ${x.owner} runs it. Due ${say(day(x.due))}. Budget ${e(x.budget)}.`;
    }),
  ]);
  const money = (j: string, to: number, step?: number) => {
    const x = now[j]!;
    x.before = x.budget;
    x.budget = to;
    x.step = step;
  };
  for (let m = 1; m <= 40; m++) {
    const lines: string[] = [];
    for (const j of r.shuffle([...JOBS]).slice(0, 5)) {
      const x = now[j]!,
        kind = r.of([
          "owner",
          "due",
          "later",
          "earlier",
          "add",
          "cut",
          "set",
          "swap",
          "back",
          "fix",
          "idea",
          "idea",
          "refused",
        ]);
      if (kind === "owner") {
        const to = r.of(TEAM.filter((t) => t !== x.owner));
        lines.push(
          r.of([
            `${to} takes over ${j} from ${x.owner}.`,
            `${x.owner} has too much on, so ${to} will run ${j} from today.`,
          ]),
        );
        x.owner = to;
      } else if (kind === "due") {
        x.due = r.n(150, 260);
        lines.push(
          `${j} now has a fixed date with the customer: ${say(day(x.due))}. That replaces the old one.`,
        );
      } else if (kind === "later" || kind === "earlier") {
        const w = r.n(1, 3),
          d = kind === "later" ? 1 : -1;
        x.due += d * w * 7;
        lines.push(
          d > 0
            ? r.of([
                `${j} is behind. We gave it ${words[w]} more ${w === 1 ? "week" : "weeks"}.`,
                `The due date for ${j} slips by ${words[w]} ${w === 1 ? "week" : "weeks"}.`,
              ])
            : `${j} is going well, so we brought its due date forward by ${words[w]} ${w === 1 ? "week" : "weeks"}.`,
        );
      } else if (kind === "add" || kind === "cut") {
        const s = r.n(2, 12) * 100 * (kind === "add" ? 1 : -1);
        money(j, x.budget + s, s);
        lines.push(
          s > 0
            ? r.of([`${j} gets another ${e(s)}.`, `We raised the ${j} budget by ${e(s)}.`])
            : r.of([
                `We took ${e(-s)} out of the ${j} budget.`,
                `${j} has to manage with ${e(-s)} less.`,
              ]),
        );
      } else if (kind === "set") {
        money(j, r.n(20, 95) * 100);
        lines.push(`We looked at ${j} from scratch and set its budget at ${e(x.budget)}.`);
      } else if (kind === "swap") {
        const o = r.of(JOBS.filter((k) => now[k]!.owner !== x.owner));
        [x.owner, now[o]!.owner] = [now[o]!.owner, x.owner];
        lines.push(`The people running ${j} and ${o} will swap projects with each other.`);
      } else if (kind === "back" && x.before !== undefined) {
        const to = x.before;
        money(j, to);
        lines.push(
          `The last change to the ${j} budget was a mistake. We put it back to what it was just before that change.`,
        );
        x.before = undefined;
      } else if (kind === "fix" && x.step !== undefined) {
        const old = x.step,
          right = old + (old > 0 ? 1 : -1) * r.n(1, 4) * 100;
        x.budget += right - old;
        x.step = right;
        lines.push(
          `Correction to earlier notes: the last change to the ${j} budget was ${old > 0 ? "a rise" : "a cut"} of ${e(Math.abs(right))}, not ${e(Math.abs(old))}.`,
        );
      } else if (kind === "refused")
        lines.push(`${x.owner} asked for ${e(r.n(3, 15) * 100)} more for ${j}. We said no.`);
      else
        lines.push(
          r.of([
            `${r.of(TEAM)} suggested moving ${j} to ${say(day(r.n(170, 260)))}. We will decide another time.`,
            `${r.of(TEAM)} offered to run ${j}. Nothing agreed yet.`,
            `We may need to cut ${j} by ${e(r.n(3, 9) * 100)} later in the year. No decision today.`,
          ]),
        );
    }
    lines.push(
      r.of([
        "The heating is fixed.",
        "Next meeting at the usual time.",
        "Thanks to Gwen for the cake.",
        "The new printer arrives on Friday.",
      ]),
    );
    put(5 + m * 3, r.shuffle(lines));
  }
  return { files, now };
})();

export const hard: Task[] = [
  {
    id: "H1",
    title: "Judge 60 expense claims",
    file: "payments.json",
    pages: {},
    hard: true,
    files: {
      "policy.txt": POLICY,
      ...Object.fromEntries(
        Array.from({ length: 12 }, (_, k) => [
          `claims/batch-${k + 1}.txt`,
          claims
            .slice(k * 5, k * 5 + 5)
            .map((c) => c.text)
            .join("\n----------\n\n"),
        ]),
      ),
    },
    ask: `Work out how much to pay for each of the 60 expense claims in the claims folder (K01 to K60), following policy.txt exactly. Save the result as payments.json, in euros, in this shape: {"K01": 0.00, "K02": 0.00, ...}`,
    want: Object.fromEntries(claims.map((c) => [c.id, c.pay])),
  },
  {
    id: "H2",
    title: "Follow 12 projects through 41 meetings",
    file: "projects.json",
    pages: {},
    hard: true,
    files: notes.files,
    ask: `The notes folder has the notes of 41 planning meetings, one file per date. Work out where each of the 12 projects stands after the last meeting: who runs it, when it is due and its budget. Count only what was decided, not suggestions. Save the result as projects.json, in this shape: {"Orchard": {"owner": "name", "due": "2026-01-31", "budget": 0}, ...}`,
    want: Object.fromEntries(
      JOBS.flatMap((j) => {
        const x = notes.now[j]!;
        return [
          [`${j}.owner`, x.owner],
          [`${j}.due`, iso(day(x.due))],
          [`${j}.budget`, x.budget],
        ];
      }),
    ),
  },
];
