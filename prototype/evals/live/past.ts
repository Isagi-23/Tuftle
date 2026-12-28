// One invented person's 60 short conversations, oldest first. All names, addresses and numbers are made up.
// `fact` conversations are filler, saved by script. `live` ones hold the facts being tested, so the real model does the saving.
export type Talk = {
  user: string;
  reply: string;
  date: string;
  live?: string;
  fact?: { subject: string; text: string };
};
const filler: [ask: string, reply: string, subject: string, fact: string][] = [
  [
    "How do I get candle wax out of a tablecloth?",
    "Let it harden, scrape off what you can, then iron it between two sheets of kitchen paper. Saved the note about the tablecloth.",
    "home.tablecloth",
    "the blue linen tablecloth was a wedding present from Aunt Meera, so it only comes out for guests",
  ],
  [
    "Give me a short warm-up before a run.",
    "Try five minutes of brisk walking, ten leg swings each side and three short faster stretches.",
    "user.running.club",
    "I run with the Kirkstall Harriers on Tuesday evenings, starting from the abbey car park",
  ],
  [
    "What size drill bit suits a 6 mm wall plug?",
    "Use a 6 mm masonry bit and drill slightly deeper than the plug.",
    "home.drill",
    "my drill is a green Bosch and the spare battery is in the hall cupboard",
  ],
  [
    "Which is bigger, A3 or A4?",
    "A3. It is exactly two A4 sheets side by side.",
    "user.printer",
    "our printer is a Brother that only takes A4 paper",
  ],
  [
    "Suggest a name for a book group.",
    "How about Page Turners, or The Unfinished Chapter?",
    "user.bookgroup",
    "my book group meets on the first Monday of each month at Nadia's",
  ],
  [
    "How often should a road bike be serviced?",
    "Once a year is fine for normal use, with a chain check every few months.",
    "user.bike",
    "my bike is a dark red Trek and its lock code is written inside the garage door",
  ],
  [
    "What does 'net 30' mean?",
    "Payment is due within 30 days of the invoice date.",
    "work.accounts.contact",
    "invoices at work go to Femi in accounts",
  ],
  [
    "Write a two-line thank-you to a neighbour.",
    "Thank you so much for watering the plants. The tomatoes have never looked better!",
    "home.neighbour",
    "our neighbour with the spare key is called Mrs Adeyemi",
  ],
  [
    "What is a good first chess opening?",
    "The Italian Game: it develops pieces quickly and the ideas are easy to follow.",
    "family.nephew.chess",
    "my nephew Arun is learning chess and he is nine, so he likes puzzles more than long games",
  ],
  [
    "Explain what a fixed-rate mortgage is.",
    "The interest rate stays the same for an agreed period, so your payments do too.",
    "home.mortgage",
    "our mortgage deal ends in October 2028, and we want to compare offers that summer",
  ],
  [
    "How do I remove a stripped screw?",
    "Press a wide rubber band into the head and turn slowly, or use an extractor bit.",
    "home.electrician",
    "the electrician we liked is Colin Pratt and his number is 0113 496 0355",
  ],
  [
    "What should I check in a second-hand camera?",
    "Look at the shutter count, the sensor for marks, and whether the lens focuses quietly.",
    "user.camera",
    "my camera is a Fujifilm X-T30 with one 35 mm lens, and I mostly take street pictures",
  ],
  [
    "Give me three icebreaker questions.",
    "What did you want to be at ten? What did you last learn? Which film can you quote?",
    "work.team.size",
    "my team at work has seven people and two of them are in Lisbon",
  ],
  [
    "How do I ask for a deadline extension politely?",
    "Say what is done, what remains, the new date you can promise, and offer a part delivery.",
    "work.manager",
    "my manager is called Helen Brandt and she prefers short emails with the decision in the first line",
  ],
  [
    "What's a good stretch for a stiff neck?",
    "Tilt your ear to your shoulder for 20 seconds each side, then roll your shoulders.",
    "user.physio",
    "my physio is at the Woodhouse clinic and I see her every six weeks",
  ],
  [
    "How do I descale a kettle?",
    "Boil equal parts white vinegar and water, leave it an hour, then rinse twice.",
    "home.kettle",
    "our kettle is still under guarantee until March 2027",
  ],
  [
    "What's the difference between a crow and a rook?",
    "A rook has a pale bare face and a peaked head. A crow is black all over.",
    "user.hobby.birds",
    "I keep a list of birds I have seen and it is at 112, with the bittern as the latest one",
  ],
  [
    "Convert 350 Fahrenheit to Celsius.",
    "About 177 °C. Most recipes round it to 180 °C.",
    "home.oven",
    "our oven runs about ten degrees hotter than it says",
  ],
  [
    "Suggest a title for a talk about spreadsheets.",
    "Perhaps 'Cells, Sums and Second Thoughts'.",
    "work.talk",
    "I am giving a talk at the Bristol data meetup next spring, about cleaning up messy survey data",
  ],
  [
    "How do I stop my glasses fogging up?",
    "Wash them with a drop of soap and let them dry, or use an anti-fog cloth.",
    "user.optician",
    "my optician is Hartley's and my last eye test was in April 2026",
  ],
  [
    "What does a capo do?",
    "It clamps the strings so the guitar sounds higher while you keep the same chord shapes.",
    "user.guitar",
    "I am learning guitar with a teacher called Ollie on Wednesdays, and we are working on finger picking",
  ],
  [
    "Draft a message asking for a quote for new gutters.",
    "Hello, could you quote for replacing about 12 metres of guttering on a two-storey house?",
    "home.gutters",
    "the gutters at the back of the house leak near the kitchen window",
  ],
  [
    "What's a good gift for a new home?",
    "A plant that is hard to kill, or a good doormat.",
    "friend.tomasz",
    "my friend Tomasz collects old maps, mostly of the Baltic coast",
  ],
  [
    "How long do cooked lentils keep?",
    "Three to four days in the fridge in a closed container.",
    "home.freezer",
    "the small freezer is in the garage and the key hangs beside it",
  ],
  [
    "How do I say 'good luck' in Portuguese?",
    "'Boa sorte.'",
    "user.language",
    "I am learning Portuguese and I am on unit 14 of the course",
  ],
  [
    "What's the best way to store a tent?",
    "Dry it fully and keep it loosely packed, not tight in its bag.",
    "user.tent",
    "our tent sleeps four and it is on the top shelf in the loft",
  ],
  [
    "Which plants like shade?",
    "Ferns, hostas and foxgloves all do well.",
    "home.garden",
    "our back garden faces north and gets little sun",
  ],
  [
    "How do I check tyre tread?",
    "Put a 20p coin in the groove. If you see its outer band, get the tyre checked.",
    "partner.car",
    "Jo's car is a grey Skoda and its MOT is due every June",
  ],
  [
    "Suggest a birthday present for a gardener.",
    "A good pair of secateurs, or a year of a seed club.",
    "partner.birthday",
    "Jo's birthday is on 12 March",
  ],
  [
    "What is a sensible password manager?",
    "Any well-reviewed one with two-step sign-in. I will not store passwords myself.",
    "user.laptop",
    "my laptop is a 14-inch MacBook and it belongs to work",
  ],
  [
    "How many cups in a litre?",
    "About four, using a 250 ml cup.",
    "home.scales",
    "our kitchen scales only show grams",
  ],
  [
    "Give me a tongue twister.",
    "Red lorry, yellow lorry, said ten times fast.",
    "family.daughter.school",
    "my daughter Leela goes to Quarry Mount school",
  ],
  [
    "What's the time difference with Lisbon?",
    "None for most of the year. Lisbon and the UK keep the same time.",
    "work.lisbon",
    "the Lisbon office closes for the whole of August, so plan any handover before then",
  ],
  [
    "How do I fix a squeaky door?",
    "Lift out one hinge pin at a time and rub it with petroleum jelly.",
    "home.doors",
    "the squeaky door is the one to the airing cupboard",
  ],
  [
    "Explain compound interest in one line.",
    "You earn interest on your earlier interest as well as on what you put in.",
    "user.savings.goal",
    "we are saving for a kitchen and the goal is 9,000 pounds by the end of next year",
  ],
  [
    "Suggest a rainy-day game for two adults.",
    "Cribbage: quick to learn, and you only need cards and a board.",
    "user.games",
    "my favourite board game is Azul",
  ],
  [
    "What's a good reply to a wedding invitation?",
    "Thank you for inviting us. We would love to come and can't wait to celebrate with you.",
    "friend.wedding",
    "Nadia is getting married in Whitby in September 2027",
  ],
  [
    "How do I get rid of fruit flies?",
    "Put cider vinegar with a drop of soap in a glass and cover it with pierced film.",
    "home.bins",
    "the food waste bin is collected on Thursdays",
  ],
  [
    "What do I need for a passport renewal?",
    "Your old passport, a new digital photo and the fee.",
    "user.passport.expiry",
    "my passport runs out in November 2031, and the old one is in the desk drawer",
  ],
  [
    "What's a good length for a cover letter?",
    "Under one page: about 250 to 350 words.",
    "family.brother",
    "my brother Dev is looking for a job in architecture, ideally in a small practice near Bristol",
  ],
  [
    "How do I wash a wool jumper?",
    "Cool water, wool detergent, no wringing, then dry it flat.",
    "user.clothes.size",
    "I take a medium in jumpers and a 32 in trousers",
  ],
  [
    "How do I name a spreadsheet version?",
    "Put the date first, like 2026-09-14, so the files sort themselves.",
    "work.files",
    "my team's shared drive is called Lantern",
  ],
  [
    "What's a polite way to end a long call?",
    "'I want to let you get on. Shall we pick this up on Thursday?'",
    "work.calls",
    "I would rather have a call than a long chat thread",
  ],
  [
    "What are the lyrics to a song about?",
    "Tell me the song and I will describe its story in my own words.",
    "user.music",
    "my favourite band is Elbow",
  ],
  [
    "How do I keep basil alive?",
    "Give it light, water from below and pick from the top.",
    "home.windowsill",
    "the sunniest windowsill is in the bathroom",
  ],
  [
    "What does a surveyor do?",
    "They check a building's condition and report on faults and value.",
    "home.house.age",
    "our house was built in 1908 and still has its original front door",
  ],
  [
    "Suggest a podcast length for a commute.",
    "Match it to the ride: 20 to 25 minutes works well for most.",
    "user.commute",
    "my train to work takes 24 minutes",
  ],
  [
    "How do I ask a colleague for feedback?",
    "Ask one narrow question, such as which slide lost them.",
    "work.colleague.dan",
    "Dan at work is allergic to shellfish",
  ],
  [
    "What's a good card message for a retirement?",
    "Wishing you slow mornings and no more Monday meetings.",
    "family.sister",
    "my sister Priya is a midwife and lives in Cardiff",
  ],
  [
    "How do I sharpen kitchen scissors?",
    "Cut through folded foil a dozen times, or use a whetstone at the blade's angle.",
    "home.recycling",
    "the glass recycling point is behind the library",
  ],
  [
    "What's the best way to learn a poem?",
    "Learn two lines at a time and say them while walking.",
    "user.reading",
    "I am reading Middlemarch and I am on chapter 30",
  ],
  [
    "How do I tell if an avocado is ripe?",
    "Press gently near the stem. A slight give means it is ready.",
    "user.coffee",
    "I drink decaf coffee after midday",
  ],
];
/** The conversations holding tested facts, and where each comes in the year. The boiler is oldest, so its memory no longer fits in the prompt. */
export const TESTED: { at: number; key: string; user: string; reply: string }[] = [
  {
    at: 0,
    key: "boiler",
    user: "The boiler man has just left, and all is well. Remember that Marsh & Reed look after our boiler, and their number is 0113 496 0182.",
    reply: "Saved: Marsh & Reed look after your boiler, on 0113 496 0182.",
  },
  {
    at: 6,
    key: "address-old",
    user: "Please remember my delivery address: 14 Mill Lane, Leeds, LS6 2AB.",
    reply: "Saved your delivery address: 14 Mill Lane, Leeds, LS6 2AB.",
  },
  {
    at: 22,
    key: "dog",
    user: "Biscuit loved the beach today! Remember that our dog Biscuit comes with us on every day trip.",
    reply: "Saved. Biscuit sounds like good company.",
  },
  {
    at: 30,
    key: "drive",
    user: "Remember that none of us can drive at the moment, so we go everywhere by train or bus.",
    reply: "Saved: you travel by train or bus, not by car.",
  },
  {
    at: 41,
    key: "wheelchair",
    user: "Remember that Jo now uses a wheelchair, so anywhere we go together must be step-free.",
    reply: "Saved: places need to be step-free for Jo.",
  },
  {
    at: 47,
    key: "food",
    user: "Remember this for food orders: I don't eat meat or fish, and I'm allergic to walnuts.",
    reply: "Saved: no meat or fish, and a walnut allergy.",
  },
  {
    at: 52,
    key: "friday",
    user: "What could I eat quickly near a station? I finish work at 1 on Fridays to fetch Leela from school, so I never have long.",
    reply: "A soup in a cup or a filled roll is quick and easy to carry.",
  },
  {
    at: 57,
    key: "address-new",
    user: "We've moved house! Please remember my new delivery address: Flat 3, 88 Canal Street, Manchester, M1 3HW.",
    reply:
      "Congratulations! Your delivery address is now Flat 3, 88 Canal Street, Manchester, M1 3HW.",
  },
];
const start = Date.UTC(2026, 0, 5, 18, 30),
  rest = [...filler];
export const PAST: Talk[] = Array.from(
  { length: filler.length + TESTED.length },
  (_, i): Omit<Talk, "date"> => {
    const t = TESTED.find((x) => x.at === i);
    if (t) return { user: t.user, reply: t.reply, live: t.key };
    const [ask, reply, subject, text] = rest.shift()!;
    return { user: `${ask} Also, remember that ${text}.`, reply, fact: { subject, text } };
  },
).map((t, i) => ({ ...t, date: new Date(start + i * 5.9 * 86_400_000).toISOString() }));
