/** The four characters, drawn in code. Everything returned here is built from constants, never from user or agent text. */
export const LOOKS = ["tuftle", "whorlie", "mothwick", "pebblet"] as const;
export type Look = (typeof LOOKS)[number];
export const MOODS = ["ready", "thinking", "working", "asking", "done", "asleep", "stuck"] as const;
export type Mood = (typeof MOODS)[number];
export const NAME: Record<Look, string> = { tuftle: "Tuftle", whorlie: "Whorlie", mothwick: "Mothwick", pebblet: "Pebblet" };
/** Helpers are the same character in another colour, so you can tell specialists apart. */
export const TINTS = 5;

type Paint = { base: string; dark: string; light: string };
const PAINTS: Record<Look, Paint[]> = {
  tuftle: [{ base: "#1f8a99", dark: "#14697a", light: "#4db3bd" }, { base: "#e8735a", dark: "#c4533f", light: "#f79c85" }, { base: "#7a9a3a", dark: "#5c7a26", light: "#a3c062" }, { base: "#d9628f", dark: "#b34470", light: "#ee90b2" }, { base: "#4a74c9", dark: "#3357a3", light: "#7a9de4" }],
  whorlie: [{ base: "#ff7a9a", dark: "#e4527a", light: "#ffabc0" }, { base: "#ffb52e", dark: "#e8930c", light: "#ffd37a" }, { base: "#35b597", dark: "#1c9278", light: "#7fd8c3" }, { base: "#ff8552", dark: "#e2602b", light: "#ffb08e" }, { base: "#5aa7ea", dark: "#3585cb", light: "#98cbf6" }],
  mothwick: [{ base: "#f3a98f", dark: "#d98370", light: "#ffd0b8" }, { base: "#93c7b4", dark: "#6ca592", light: "#c0e3d5" }, { base: "#e9c46c", dark: "#cba044", light: "#f7dfa1" }, { base: "#e795b4", dark: "#c76f92", light: "#f7bfd3" }, { base: "#94b4e6", dark: "#6c8fc8", light: "#c1d5f5" }],
  pebblet: [{ base: "#9a6448", dark: "#7a4a33", light: "#bd8767" }, { base: "#6f7f86", dark: "#55646b", light: "#98a7ad" }, { base: "#c08a4e", dark: "#9c6c35", light: "#dcae78" }, { base: "#7d5a6b", dark: "#614352", light: "#a37f91" }, { base: "#5e6f5a", dark: "#465643", light: "#8a9b85" }],
};
const INK = "#23212e";
let n = 0;
const p = (d: string, fill: string, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d: string, color: string, w: number, more = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const dot = (x: number, y: number, r: number, fill: string, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const oval = (x: number, y: number, a: number, b: number, fill: string, more = "") => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${fill}" ${more}/>`;
const g = (cls: string, inner: string, more = "") => `<g class="${cls}" ${more}>${inner}</g>`;
const mirror = (s: string) => s + `<g transform="matrix(-1 0 0 1 200 0)">${s}</g>`;

function eyes(l: number, r: number, y: number, s: number, m: Mood, ink = INK): string {
  const one = (x: number, side: number) => {
    if (m === "done") return line(`M${x - s} ${y + s * 0.4}Q${x} ${y - s * 1.3} ${x + s} ${y + s * 0.4}`, ink, s * 0.55);
    if (m === "asleep") return line(`M${x - s} ${y}Q${x} ${y + s * 1.1} ${x + s} ${y}`, ink, s * 0.5);
    if (m === "stuck") return dot(x, y + 2, s * 0.8, ink) + dot(x + 1.5, y - 0.5, s * 0.25, "#fff") + line(`M${x + side * s * 1.1} ${y - s * 1.2}L${x - side * s * 0.8} ${y - s * 1.85}`, ink, s * 0.38);
    const big = m === "asking" ? s * 1.18 : s, up = m === "thinking" ? -s * 0.35 : 0, gx = m === "thinking" ? s * 0.3 : -s * 0.3;
    const eye = dot(x, y + up, big, ink) + dot(x + gx, y + up - big * 0.36, big * 0.34, "#fff") + dot(x - gx, y + up + big * 0.4, big * 0.16, "#fff", 'opacity=".8"');
    return m === "working" ? eye + line(`M${x - s * 1.1} ${y - s * 1.15}Q${x} ${y - s * 1.55} ${x + s * 1.1} ${y - s * 1.15}`, ink, s * 0.36) : eye;
  };
  return g("m-eyes", one(l, -1) + one(r, 1));
}
const STAR = (x: number, y: number, s: number, c: string) => p(`M${x} ${y - s}Q${x + s * 0.18} ${y - s * 0.18} ${x + s} ${y}Q${x + s * 0.18} ${y + s * 0.18} ${x} ${y + s}Q${x - s * 0.18} ${y + s * 0.18} ${x - s} ${y}Q${x - s * 0.18} ${y - s * 0.18} ${x} ${y - s}Z`, c);
/** The small sign beside the head that says what is going on. */
function sign(m: Mood, c: string, x = 172, y = 40): string {
  if (m === "thinking") return g("m-sign", dot(x - 18, y + 22, 4, c, 'class="b1"') + dot(x - 8, y + 6, 6.5, c, 'class="b2"') + dot(x + 6, y - 14, 10, c, 'class="b3"'));
  if (m === "asking") return g("m-sign m-pop", p(`M${x - 20} ${y - 6}a20 20 0 1 1 13 18.500l-14 8 4 -14a20 20 0 0 1 -3 -12.500Z`, c) + line(`M${x - 7} ${y - 12}q1 -8 8 -7.500t6.500 7q-.5 4 -4 6t-3 5`, "#fff", 4.500) + dot(x + 0.500, y + 5.500, 2.800, "#fff"));
  if (m === "done") return g("m-sign m-pop", STAR(x, y - 8, 14, c) + STAR(x - 18, y - 26, 7, c) + STAR(28, y + 4, 9, c));
  if (m === "asleep") { const z = (a: number, b: number, s: number, k: string) => line(`M${a} ${b}h${s}l${-s} ${s}h${s}`, c, s * 0.28, `class="${k}"`); return g("m-sign", z(x - 24, y + 4, 10, "b1") + z(x - 8, y - 18, 15, "b2")); }
  if (m === "stuck") return g("m-sign", p(`M${x - 14} ${y + 8}q11 15 0 21q-11 -6 0 -21Z`, "#6fb7e0"));
  return "";
}
const shade = (id: string, d: string, inner: string) => `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${inner}</g>`;

// ---- Tuftle: a small round bird whose crest is a paintbrush. The paint on it shows the mood. ----
const DIP: Record<Mood, string> = { ready: "#ffb32c", thinking: "#6aa8f0", working: "#ff6f59", asking: "#f04e7c", done: "#8cc152", asleep: "#b9a5dc", stuck: "#9aa0a8" };
function tuftle(m: Mood, c: Paint, id: string): string {
  const body = "M100 60C142 60 166 92 166 128C166 164 138 182 100 182C62 182 34 164 34 128C34 92 58 60 100 60Z", tuft = "M76 74C62 54 78 42 90 30C97 23 100 14 97 4C115 12 126 26 125 42C124 55 134 60 124 74C110 82 90 82 76 74Z", paint = DIP[m];
  const wing = p("M38 118C18 122 14 148 26 166C36 166 50 154 54 138Z", c.dark) + line("M26 146q6 4 14 0", c.light, 3) + line("M27 156q5 3 11 0", c.light, 3), up = p("M160 116C182 108 192 86 186 70C172 72 154 88 148 108Z", c.dark) + line("M178 84q-7 1 -11 7", c.light, 3) + line("M176 94q-6 1 -9 6", c.light, 3);
  const feet = line("M82 180v10m-7 2l7 -4 7 4M118 180v10m-7 2l7 -4 7 4", "#e98a2b", 4.500);
  return g("m-body", feet + g("m-crest", shade(id + "t", tuft, p(tuft, c.dark) + line("M92 78C88 62 96 54 98 44M108 78C114 64 110 58 112 48", c.base, 4) + p("M60 50C74 40 84 52 95 45C106 38 116 48 140 38V-4H60Z", paint) + line("M104 16C114 24 116 32 114 40", "#fff", 4, 'opacity=".55"')))
    + (m === "asking" ? wing + g("m-wave", up) : mirror(wing)) + shade(id + "b", body, p(body, c.base) + oval(100, 152, 48, 42, "#fff4dc") + p("M166 100C172 170 130 186 84 184C140 178 158 146 150 92Z", c.dark, 'opacity=".28"') + line("M50 104C54 86 66 74 80 69", c.light, 6) + oval(63, 124, 9, 6, "#ff9d86", 'opacity=".75"') + oval(137, 124, 9, 6, "#ff9d86", 'opacity=".75"')) 
    + eyes(76, 124, 106, 8.5, m) + (m === "asking" || m === "done" ? p("M89 114Q100 108 111 114L100 121Z", "#f5a02f") + p("M91 117L100 131L109 117L100 122Z", "#d97a1a") : p("M89 114Q100 107 111 114Q107 125 100 128Q93 125 89 114Z", "#f5a02f") + line("M90 116Q100 121 110 116", "#c96f14", 2.500))
    + line("M86 150q5 5 10 0M104 150q5 5 10 0M95 162q5 5 10 0", "#ecd3a2", 3.500)) + (m === "working" ? line("M14 190C50 180 60 200 96 192S150 184 188 192", paint, 9) : "") + sign(m, paint);
}
// ---- Whorlie: a snail printed in two inks that never quite line up. Its shell is home and memory. ----
function spiral(x: number, y: number, r: number, turns: number, start: number): string {
  let d = ""; for (let i = 0; i <= turns * 28; i++) { const t = i / (turns * 28), a = start + t * turns * 2 * Math.PI, q = r * (1 - t * 0.93); d += `${i ? "L" : "M"}${(x + q * Math.cos(a)).toFixed(1)} ${(y + q * Math.sin(a)).toFixed(1)}`; } return d;
}
function whorlie(m: Mood, c: Paint, id: string): string {
  const blue = "#2f4bb0", skin = "#ffe3c4", low = m === "asleep" || m === "stuck", h = low ? 12 : 0;
  const body = `M22 176C12 176 12 164 22 160C32 150 27 ${132 + h} 23 ${116 + h}C18 ${92 + h} 34 ${78 + h} 52 ${79 + h}C72 ${80 + h} 80 ${96 + h} 77 114C75 132 84 142 100 144L152 148C172 152 188 166 190 172C191 177 186 178 180 178Z`;
  const stalk = (a: number, b: number, e: number, f: number) => line(`M${a} ${84 + h}Q${(a + e) / 2 - 2} ${b + 18} ${e} ${f + h * 1.4}`, blue, 5) + dot(e, f + h * 1.4, 6.500, c.base) + dot(e, f + h * 1.4, 6.500, "none", `stroke="${blue}" stroke-width="3"`);
  const shell = "M130 46C163 46 186 70 186 101C186 132 163 153 131 153C100 153 77 132 77 101C77 70 99 46 130 46Z";
  return g("m-body", p(body, skin, 'transform="translate(3 3)"') + g("m-stalks", stalk(40, 60, 30, 48) + stalk(60, 60, 66, 46)) + line(body, blue, 4.500)
    + g("m-shell", p(shell, c.base, 'transform="translate(5 4)"') + shade(id + "s", shell, p("M186 74C196 140 148 168 94 148C148 148 174 120 166 64Z", c.dark, 'opacity=".55" transform="translate(5 4)"') + [[100, 74], [113, 63], [92, 90], [127, 58], [108, 82], [91, 108]].map(([x, y]) => dot(x!, y!, 2.600, "#fff", 'opacity=".75"')).join("")) + line(spiral(131.500, 100, 53, 2.6, 2.4), blue, 6.500))
    + eyes(35, 59, 104 + h, 7, m, blue) + oval(28, 116 + h, 5, 4, c.base, 'opacity=".7"') + oval(67, 116 + h, 5, 4, c.base, 'opacity=".7"')
    + (m === "asking" ? oval(47, 118 + h, 4, 5, blue) : m === "stuck" ? line(`M41 ${121 + h}q6 -6 12 0`, blue, 3.500) : line(`M40 ${115 + h}q7 7 14 0`, blue, 3.500)) + (m === "working" ? line("M4 186h28m10 0h12", c.base, 5) + line("M112 187h40m12 0h18", c.base, 5) : ""))
    + sign(m, m === "asking" ? blue : c.dark, 178, 28);
}
// ---- Mothwick: a soft moth with a lamp. The lamp is lit while there is work. ----
function mothwick(m: Mood, c: Paint, id: string): string {
  const cream = "#fff1df", soft = "#ead2bd", plum = "#4a3560", lit = m !== "asleep" && m !== "stuck", fold = m === "asleep";
  const upper = "M96 98C76 52 30 38 12 58C2 72 12 110 40 122C62 130 84 124 96 116Z", lower = "M94 114C64 116 40 132 44 154C48 174 78 170 96 146Z";
  const side = (k: string) => p(lower, c.dark) + dot(64, 144, 8, c.light) + p("M50 146C54 168 76 166 94 146L92 152C78 174 52 172 47 160Z", plum, 'opacity=".18"')
    + shade(id + k, upper, p(upper, c.base) + p("M8 84C14 112 44 124 96 112V132H0Z", c.dark, 'opacity=".6"') + line("M22 60C42 54 66 66 88 96", c.light, 5) + dot(42, 84, 15, cream) + dot(48, 80, 13, c.dark) + [[18, 72], [20, 86], [28, 100]].map(([x, y]) => dot(x!, y!, 3, cream)).join(""));
  const feeler = p("M88 54C84 30 66 10 40 12C38 36 58 54 88 54Z", c.dark) + line("M87 53C78 36 62 24 46 18M80 42l-20 1M71 32l-18 0M80 42l-3 -20M71 32l-5 -15", plum, 3);
  const puff = (x: number, y: number, r: number, k: number, fill: string) => { let s = dot(x, y, r, fill); for (let i = 0; i < k; i++) { const a = (i / k) * 2 * Math.PI; s += dot(+(x + r * Math.cos(a)).toFixed(1), +(y + r * Math.sin(a) * 0.86).toFixed(1), +(r * 0.3).toFixed(1), fill); } return s; };
  const lamp = (lit ? dot(100, 168, 27, "#ffd976", 'opacity=".28" class="m-glow"') : "") + line("M91 154q9 -10 18 0", plum, 3.500) + p("M88 155h24l3 24q-15 6 -30 0Z", lit ? "#ffd15c" : "#8a7b98") + p("M87 153h26v5h-26ZM84 178h32v6h-32Z", plum) + (lit ? p("M100 161q9 9 0 15q-9 -6 0 -15Z", "#fff8dc") : "");
  return g("m-body", `<g class="m-wings"${fold ? ' transform="translate(20 24) scale(.8 .9)"' : ""}>` + g("m-wl", side("l")) + `<g transform="matrix(-1 0 0 1 200 0)">${g("m-wl", side("r"))}</g></g>` + (m === "stuck" ? `<g transform="translate(0 8)">${mirror(feeler)}</g>` : g("m-feel", mirror(feeler)))
    + oval(100, 134, 25, 33, soft) + line("M80 136q20 8 40 0M83 149q17 7 34 0", c.dark, 4, 'opacity=".55"') + puff(100, 112, 25, 13, cream) + dot(100, 80, 33, cream) + p("M131 68C138 98 118 114 92 112C116 106 126 90 124 62Z", soft, 'opacity=".8"') + p("M86 50q6 -14 12 -4q6 -12 14 4Z", cream)
    + eyes(86, 114, 80, 8, m, plum) + oval(76, 92, 6, 4, "#ffa58f", 'opacity=".75"') + oval(124, 92, 6, 4, "#ffa58f", 'opacity=".75"') + (m === "asking" ? oval(100, 95, 4, 5, plum) : m === "stuck" ? line("M94 98q6 -6 12 0", plum, 3) : line("M94 93q6 6 12 0", plum, 3)) + g("m-lamp", lamp) + line("M80 142q0 12 10 14M120 142q0 12 -10 14", soft, 8)) + sign(m, lit ? "#f2795c" : "#a893c4", 176, 34);
}
// ---- Pebblet: an otter that never lets go of its favourite stone. What it holds is what it remembers. ----
function pebblet(m: Mood, c: Paint, id: string): string {
  const cream = "#f8e3c8", head = "M100 32C140 32 166 54 166 82C166 108 138 121 100 121C62 121 34 108 34 82C34 54 60 32 100 32Z", body = "M100 98C136 98 152 124 152 150C152 178 130 190 100 190C70 190 48 178 48 150C48 124 64 98 100 98Z", stone = "#ff8262";
  const ear = dot(43, 56, 11, c.dark) + dot(44, 57, 5, c.light), arm = p("M58 130C50 146 62 162 84 160C92 158 92 148 84 146C76 144 74 138 76 130Z", c.dark), wave = p("M142 134C160 128 176 110 176 94C172 84 160 86 158 96C156 108 148 114 136 118Z", c.dark);
  const pebble = g("m-stone", p("M100 134C118 134 128 144 126 156C124 168 112 172 98 171C84 170 74 164 75 152C76 141 86 134 100 134Z", stone) + p("M126 150C128 168 110 174 92 170C112 168 120 160 120 142Z", "#d95a40", 'opacity=".6"') + line("M86 146q5 -5 12 -5", "#ffd2c2", 4) + (m === "done" ? STAR(101, 155, 9, "#fff4dc") : line(spiral(101, 155, 8, 1.5, 0), "#fff4dc", 3)));
  return g("m-body", g("m-tail", p("M140 172C164 180 184 166 188 148C192 140 180 138 176 146C170 158 156 158 140 152Z", c.dark)) + oval(76, 188, 17, 8, c.dark) + oval(124, 188, 17, 8, c.dark) + shade(id + "b", body, p(body, c.base) + oval(100, 156, 36, 42, cream) + p("M152 130C160 180 130 196 90 192C130 186 144 160 138 120Z", c.dark, 'opacity=".4"'))
    + pebble + arm + (m === "asking" ? g("m-wave", wave) : `<g transform="matrix(-1 0 0 1 200 0)">${arm}</g>`) + g("m-head", mirror(ear) + shade(id + "h", head, p(head, c.base) + p("M166 60C174 116 124 128 74 120C126 118 154 100 148 44Z", c.dark, 'opacity=".4"') + line("M54 64C60 50 72 43 86 40", c.light, 6) + oval(100, 102, 40, 23, cream))
    + eyes(68, 132, 80, 8, m) + p("M89 88Q100 82 111 88Q109 98 100 100Q91 98 89 88Z", INK) + oval(97, 89.500, 4, 1.800, "#fff", 'opacity=".55"') + (m === "asking" ? oval(100, 109, 5, 5.500, INK) : m === "stuck" ? line("M92 112q8 -7 16 0", INK, 3.500) : line("M88 104q6 8 12 0q6 8 12 0", INK, 3.500)) + line("M70 98l-22 -4M70 105l-22 3M130 98l22 -4M130 105l22 3", c.dark, 2.500)))
    + (m === "working" ? line("M36 192q10 -7 20 0M144 192q10 -7 20 0", "#5bb5b0", 5) : "") + sign(m, m === "asking" ? "#d9513a" : "#2f9a94", 176, 30);
}

const DRAW: Record<Look, (m: Mood, c: Paint, id: string) => string> = { tuftle, whorlie, mothwick, pebblet };
export function mascot(look: Look, mood: Mood = "ready", tint = 0): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="mascot ${mood}" aria-hidden="true">${DRAW[look](mood, PAINTS[look][tint % TINTS]!, `m${n++}`)}</svg>`;
}

/** One-colour marks for tiny sizes and stamps. They use the current text colour. */
export const MARK: Record<Look, string> = {
  tuftle: `<path fill="currentColor" fill-rule="evenodd" d="M30 6C48 14 58 27 56 41C70 48 78 60 78 72C78 88 64 95 46 95S14 88 14 72C14 60 20 50 30 44C16 32 34 24 30 6ZM35 67a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM67 67a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM40 75l6 9 6 -9q-6 -4 -12 0Z" transform="translate(4)"/>`,
  whorlie: `<path fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" d="${spiral(57, 48, 33, 2.1, 2.3)}M35 72C28 86 20 88 8 90H90M14 88C16 74 12 66 14 54M14 54L8 38M14 54L24 40"/>`,
  mothwick: `<path fill="currentColor" fill-rule="evenodd" d="M50 34C36 8 10 8 6 24C2 42 18 58 34 58C22 66 22 84 34 86C44 87 48 78 50 70C52 78 56 87 66 86C78 84 78 66 66 58C82 58 98 42 94 24C90 8 64 8 50 34ZM30 34a8 8 0 1 0 -16 0a8 8 0 1 0 16 0ZM86 34a8 8 0 1 0 -16 0a8 8 0 1 0 16 0Z"/>`,
  pebblet: `<path fill="currentColor" fill-rule="evenodd" d="M50 14C68 14 79 21 85 30C93 28 97 36 91 43C95 60 86 76 50 76S5 60 9 43C3 36 7 28 15 30C21 21 32 14 50 14ZM34 42a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM76 42a5 5 0 1 0 -10 0a5 5 0 1 0 10 0ZM41 49Q50 43 59 49Q58 57 50 59Q42 57 41 49Z"/><ellipse fill="currentColor" cx="50" cy="89" rx="20" ry="8"/>`,
};
export const mark = (look: Look) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" class="mark" aria-hidden="true">${MARK[look]}</svg>`;
const TILE: Record<Look, [string, string]> = { tuftle: ["#ff8a70", "translate(-8 -6) scale(1.08)"], whorlie: ["#c9e7ff", "translate(2 -2) scale(.98)"], mothwick: ["#4a3560", "translate(-6 0) scale(1.06)"], pebblet: ["#ffc6ae", "translate(-32 -22) scale(1.32)"] };
/** App icon: the character cropped into a rounded tile. Also used as the browser tab icon. */
export const icon = (look: Look, mood: Mood = "ready") => { const id = `i${n++}`; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="appicon" aria-hidden="true"><clipPath id="${id}"><rect width="200" height="200" rx="46"/></clipPath><g clip-path="url(#${id})"><rect width="200" height="200" fill="${TILE[look][0]}"/><g transform="${TILE[look][1]}">${DRAW[look](mood === "ready" ? "ready" : mood, PAINTS[look][0]!, id + "x")}</g></g></svg>`; };
