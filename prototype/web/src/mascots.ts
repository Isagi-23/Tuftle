/** Tuftle, drawn in code. Everything returned here is built from constants, never from user or agent text. */
export const MOODS = ["ready", "thinking", "working", "asking", "done", "asleep", "stuck"] as const;
export type Mood = (typeof MOODS)[number];
export const NAME = "Tuftle";
/** Helpers are the same character in another colour, so you can tell specialists apart. */
export const TINTS = 5;

type Paint = { base: string; dark: string; light: string };
const PAINTS: Paint[] = [
  { base: "#1f8a99", dark: "#14697a", light: "#4db3bd" },
  { base: "#e8735a", dark: "#c4533f", light: "#f79c85" },
  { base: "#7a9a3a", dark: "#5c7a26", light: "#a3c062" },
  { base: "#d9628f", dark: "#b34470", light: "#ee90b2" },
  { base: "#4a74c9", dark: "#3357a3", light: "#7a9de4" },
];
const INK = "#23212e";
let n = 0;
const p = (d: string, fill: string, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d: string, color: string, w: number, more = "") =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const dot = (x: number, y: number, r: number, fill: string, more = "") =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const oval = (x: number, y: number, a: number, b: number, fill: string, more = "") =>
  `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${fill}" ${more}/>`;
const g = (cls: string, inner: string, more = "") => `<g class="${cls}" ${more}>${inner}</g>`;
const mirror = (s: string) => s + `<g transform="matrix(-1 0 0 1 200 0)">${s}</g>`;

function eyes(l: number, r: number, y: number, s: number, m: Mood, ink = INK): string {
  const one = (x: number, side: number) => {
    if (m === "done")
      return line(
        `M${x - s} ${y + s * 0.4}Q${x} ${y - s * 1.3} ${x + s} ${y + s * 0.4}`,
        ink,
        s * 0.55,
      );
    if (m === "asleep")
      return line(`M${x - s} ${y}Q${x} ${y + s * 1.1} ${x + s} ${y}`, ink, s * 0.5);
    if (m === "stuck")
      return (
        dot(x, y + 2, s * 0.8, ink) +
        dot(x + 1.5, y - 0.5, s * 0.25, "#fff") +
        line(
          `M${x + side * s * 1.1} ${y - s * 1.2}L${x - side * s * 0.8} ${y - s * 1.85}`,
          ink,
          s * 0.38,
        )
      );
    const big = m === "asking" ? s * 1.18 : s,
      up = m === "thinking" ? -s * 0.35 : 0,
      gx = m === "thinking" ? s * 0.3 : -s * 0.3;
    const eye =
      dot(x, y + up, big, ink) +
      dot(x + gx, y + up - big * 0.36, big * 0.34, "#fff") +
      dot(x - gx, y + up + big * 0.4, big * 0.16, "#fff", 'opacity=".8"');
    return m === "working"
      ? eye +
          line(
            `M${x - s * 1.1} ${y - s * 1.15}Q${x} ${y - s * 1.55} ${x + s * 1.1} ${y - s * 1.15}`,
            ink,
            s * 0.36,
          )
      : eye;
  };
  return g("m-eyes", one(l, -1) + one(r, 1));
}
const STAR = (x: number, y: number, s: number, c: string) =>
  p(
    `M${x} ${y - s}Q${x + s * 0.18} ${y - s * 0.18} ${x + s} ${y}Q${x + s * 0.18} ${y + s * 0.18} ${x} ${y + s}Q${x - s * 0.18} ${y + s * 0.18} ${x - s} ${y}Q${x - s * 0.18} ${y - s * 0.18} ${x} ${y - s}Z`,
    c,
  );
/** The small sign beside the head that says what is going on. */
function sign(m: Mood, c: string, x = 172, y = 40): string {
  if (m === "thinking")
    return g(
      "m-sign",
      dot(x - 18, y + 22, 4, c, 'class="b1"') +
        dot(x - 8, y + 6, 6.5, c, 'class="b2"') +
        dot(x + 6, y - 14, 10, c, 'class="b3"'),
    );
  if (m === "asking")
    return g(
      "m-sign m-pop",
      p(`M${x - 20} ${y - 6}a20 20 0 1 1 13 18.500l-14 8 4 -14a20 20 0 0 1 -3 -12.500Z`, c) +
        line(`M${x - 7} ${y - 12}q1 -8 8 -7.500t6.500 7q-.5 4 -4 6t-3 5`, "#fff", 4.5) +
        dot(x + 0.5, y + 5.5, 2.8, "#fff"),
    );
  if (m === "done")
    return g(
      "m-sign m-pop",
      STAR(x, y - 8, 14, c) + STAR(x - 18, y - 26, 7, c) + STAR(28, y + 4, 9, c),
    );
  if (m === "asleep") {
    const z = (a: number, b: number, s: number, k: string) =>
      line(`M${a} ${b}h${s}l${-s} ${s}h${s}`, c, s * 0.28, `class="${k}"`);
    return g("m-sign", z(x - 24, y + 4, 10, "b1") + z(x - 8, y - 18, 15, "b2"));
  }
  if (m === "stuck")
    return g("m-sign", p(`M${x - 14} ${y + 8}q11 15 0 21q-11 -6 0 -21Z`, "#6fb7e0"));
  return "";
}
const shade = (id: string, d: string, inner: string) =>
  `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${inner}</g>`;

// ---- Tuftle: a small round bird whose crest is a paintbrush. The paint on it shows the mood. ----
const DIP: Record<Mood, string> = {
  ready: "#ffb32c",
  thinking: "#6aa8f0",
  working: "#ff6f59",
  asking: "#f04e7c",
  done: "#8cc152",
  asleep: "#b9a5dc",
  stuck: "#9aa0a8",
};
function tuftle(m: Mood, c: Paint, id: string): string {
  const body =
      "M100 60C142 60 166 92 166 128C166 164 138 182 100 182C62 182 34 164 34 128C34 92 58 60 100 60Z",
    tuft =
      "M76 74C62 54 78 42 90 30C97 23 100 14 97 4C115 12 126 26 125 42C124 55 134 60 124 74C110 82 90 82 76 74Z",
    paint = DIP[m];
  const wing =
      p("M38 118C18 122 14 148 26 166C36 166 50 154 54 138Z", c.dark) +
      line("M26 146q6 4 14 0", c.light, 3) +
      line("M27 156q5 3 11 0", c.light, 3),
    up =
      p("M160 116C182 108 192 86 186 70C172 72 154 88 148 108Z", c.dark) +
      line("M178 84q-7 1 -11 7", c.light, 3) +
      line("M176 94q-6 1 -9 6", c.light, 3);
  const feet = line("M82 180v10m-7 2l7 -4 7 4M118 180v10m-7 2l7 -4 7 4", "#e98a2b", 4.5);
  return (
    g(
      "m-body",
      feet +
        g(
          "m-crest",
          shade(
            id + "t",
            tuft,
            p(tuft, c.dark) +
              line("M92 78C88 62 96 54 98 44M108 78C114 64 110 58 112 48", c.base, 4) +
              p("M60 50C74 40 84 52 95 45C106 38 116 48 140 38V-4H60Z", paint) +
              line("M104 16C114 24 116 32 114 40", "#fff", 4, 'opacity=".55"'),
          ),
        ) +
        (m === "asking" ? wing + g("m-wave", up) : mirror(wing)) +
        shade(
          id + "b",
          body,
          p(body, c.base) +
            oval(100, 152, 48, 42, "#fff4dc") +
            p("M166 100C172 170 130 186 84 184C140 178 158 146 150 92Z", c.dark, 'opacity=".28"') +
            line("M50 104C54 86 66 74 80 69", c.light, 6) +
            oval(63, 124, 9, 6, "#ff9d86", 'opacity=".75"') +
            oval(137, 124, 9, 6, "#ff9d86", 'opacity=".75"'),
        ) +
        eyes(76, 124, 106, 8.5, m) +
        (m === "asking" || m === "done"
          ? p("M89 114Q100 108 111 114L100 121Z", "#f5a02f") +
            p("M91 117L100 131L109 117L100 122Z", "#d97a1a")
          : p("M89 114Q100 107 111 114Q107 125 100 128Q93 125 89 114Z", "#f5a02f") +
            line("M90 116Q100 121 110 116", "#c96f14", 2.5)) +
        line("M86 150q5 5 10 0M104 150q5 5 10 0M95 162q5 5 10 0", "#ecd3a2", 3.5),
    ) +
    (m === "working" ? line("M14 190C50 180 60 200 96 192S150 184 188 192", paint, 9) : "") +
    sign(m, paint)
  );
}
export function mascot(mood: Mood = "ready", tint = 0): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="mascot ${mood}" aria-hidden="true">${tuftle(mood, PAINTS[tint % TINTS]!, `m${n++}`)}</svg>`;
}
/** One-colour mark for tiny sizes and stamps. It uses the current text colour. */
export const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" class="mark" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M30 6C48 14 58 27 56 41C70 48 78 60 78 72C78 88 64 95 46 95S14 88 14 72C14 60 20 50 30 44C16 32 34 24 30 6ZM35 67a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM67 67a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM40 75l6 9 6 -9q-6 -4 -12 0Z" transform="translate(4)"/></svg>`;
/** App icon: the character cropped into a rounded tile. Also used as the browser tab icon. */
export const icon = () => {
  const id = `i${n++}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="appicon" aria-hidden="true"><clipPath id="${id}"><rect width="200" height="200" rx="46"/></clipPath><g clip-path="url(#${id})"><rect width="200" height="200" fill="#ff8a70"/><g transform="translate(-8 -6) scale(1.08)">${tuftle("ready", PAINTS[0]!, id + "x")}</g></g></svg>`;
};
