// Builds the options board and the logo files from the four original options saved in this folder. Run: node design/other-options/board.ts
import fs from "node:fs"; import path from "node:path"; import { icon, LOOKS, mark, mascot, MOODS, NAME, type Look } from "./mascots.ts";
const here = import.meta.dirname, out = path.join(here, ".work", "project"), web = here; fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(path.join(here, "logos"), { recursive: true });
const css = fs.readFileSync(path.join(web, "themes.css"), "utf8"), look = fs.readFileSync(path.join(web, "look.tsx"), "utf8");
type C = Record<string, string>; const pal = (l: Look, i: 1 | 2): C => { const b = new RegExp(`\\[data-look=${l}\\] \\{([\\s\\S]*?)\\n\\}`).exec(css)![1]!, v: C = {}; for (const m of b.matchAll(/--([\w-]+): (?:light-dark\((#\w+), (#\w+)\)|(#\w+))/g)) v[m[1]!] = m[4] ?? m[1 + i]!; return v; };
const scene = (l: Look, c: C) => { let s = new RegExp(`  ${l}: '(<.*>)',`).exec(look)![1]!; for (const k of ["s0", "s1", "s2", "s3", "s6"]) s = s.replaceAll(`class="${k}"`, `fill="${c[k]}"`); s = s.replaceAll('class="s4"', `fill="none" stroke="${c.s4}" stroke-width="9" stroke-linecap="round"`).replaceAll('class="s5"', `fill="${c.s5}" stroke="${c.s5}" stroke-width="4" stroke-linejoin="round"`); return s; };
const sceneSvg = (l: Look, c: C, h: number) => `<svg viewBox="0 0 1200 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" style="position: absolute; left: 0; bottom: 0; width: 100%; height: ${h}px">${scene(l, c)}</svg>`;
const sized = (svg: string, w: number, more = "") => svg.replace("<svg ", `<svg style="width: ${w}px; height: ${w}px; flex: none; display: block; ${more}" `);
const F: Record<Look, [string, number, string]> = { tuftle: ["Shantell Sans", 750, "Shantell+Sans:wght@750"], whorlie: ["DynaPuff", 600, "DynaPuff:wght@600"], mothwick: ["Darumadrop One", 400, "Darumadrop+One"], pebblet: ["Grandstander", 750, "Grandstander:wght@750"] };
const face = (l: Look) => `font-family: '${F[l][0]}', cursive; font-weight: ${F[l][1]}`, BODY = "font-family: 'Atkinson Hyperlegible Next', system-ui, sans-serif";
const T: Record<Look, { line: string; story: string; why: string; watch: string; style: string; spare: string; free: string }> = {
  tuftle: { line: "A bird whose crest is a paintbrush", story: "Tuftle dips its crest in a new colour for each kind of work. One look at the paint tells you what is happening, even at the size of a coin.", why: "The most artistic of the four, and the only one whose own colour shows the state of the work. Its helpers are the same bird in other colours.", watch: "Tufty, an assistant inside Squirrel365, sounds similar.", style: "Gouache: flat paint, soft uneven corners, sunny yellow and deep teal.", spare: "Tuftie, Brushling", free: ".app and npm showed no owner. The .com is registered." },
  whorlie: { line: "A snail that carries its home", story: "A whorl is one turn of a shell. Everything Whorlie has saved is in the spiral on its back, and it never leaves home without it.", why: "The strongest simple logo: a spiral you could draw from memory. A slow, careful animal suits an agent that asks first.", watch: "A snail can suggest slowness. Whorl is also a generative art app.", style: "Two-ink print: pink and blue that never quite line up, thick outlines, hard shadows.", spare: "Whorlo, whose .com also showed no owner", free: ".app and npm showed no owner. The .com is registered." },
  mothwick: { line: "A moth that works the night shift", story: "Mothwick lights its lamp when there is work and puts it out when it rests. You sleep, it keeps the light on.", why: "The best fit for scheduled and overnight work, and the finest dark theme.", watch: "Some people dislike moths. The most detailed drawing, so the weakest at very small sizes.", style: "Dusk: plum, peach and lamplight, large soft corners.", spare: "Mothkin, Wickling", free: ".app and npm showed no owner. The .com is registered." },
  pebblet: { line: "An otter with a favourite stone", story: "Sea otters are known for keeping a favourite stone. Pebblet holds on to what matters to you, and you decide what goes in its paws.", why: "The warmest and most instantly loved, and the clearest picture of memory.", watch: "Friendly animals holding things are common mascots, so it stands out least.", style: "River stones: very round shapes, sea-glass green and coral.", spare: "Ottlet, Kelpling", free: "npm showed no owner. The .com and .app are both registered." },
};
const page = (title: string, w: number, h: number, fonts: Look[], body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<script src="./support.js"></script>
</head><body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fonts.map((l) => `family=${F[l][2]}`).join("&amp;")}&amp;family=Atkinson+Hyperlegible+Next:wght@400;600;700&amp;display=swap">
<style>body{margin:0}</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
`;
const boards: Record<string, any> = {}, put = (f: string, t: string, x: number, y: number, w: number, h: number, fonts: Look[], body: string) => { fs.writeFileSync(path.join(out, f), page(t, w, h, fonts, body)); boards[f] = { x, y, w, h, title: t }; };
const h2 = (l: Look, t: string, c: string) => `<h2 style="margin: 0; ${face(l)}; font-size: 28px; line-height: 1.15; color: ${c}">${t}</h2>`;

// 1. the choice
put("Main.dc.html", "Pick one of four", 0, 0, 1440, 800, [...LOOKS], `<div style="width: 1440px; height: 800px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); ${BODY}">
${LOOKS.map((l) => { const c = pal(l, l === "mothwick" ? 2 : 1); return `<section style="position: relative; height: 800px; overflow: hidden; background: ${c.field}; color: ${c.text}; padding: 48px 32px 0; box-sizing: border-box">
<h1 style="margin: 0; ${face(l)}; font-size: 60px; line-height: 1.05">${NAME[l]}</h1>
<p style="margin: 14px 0 0; font-size: 21px; font-weight: 600; line-height: 1.35">${T[l].line}</p>
<p style="margin: 14px 0 0; font-size: 19px; line-height: 1.5">${T[l].why}</p>
${sceneSvg(l, c, 400)}
<div style="position: absolute; left: 10px; bottom: 44px">${sized(mascot(l), 340)}</div>
</section>`; }).join("\n")}
</div>`);

// 2. one board for each
LOOKS.forEach((l, n) => { const c = pal(l, 1), d = pal(l, 2), t = T[l], r = { tuftle: "20px 16px 22px 15px", whorlie: "14px", mothwick: "24px", pebblet: "28px" }[l], card = l === "whorlie" ? `border: 2px solid ${c.line}; box-shadow: 4px 4px 0 #ff9db4` : `box-shadow: 0 3px 0 ${c.line}`;
  const names: Record<string, string> = { ready: "Ready", thinking: "Thinking", working: "Working", asking: "Needs you", done: "Finished", asleep: "Paused", stuck: "Stuck" };
  const app = (v: C, id: string) => `<div style="border-radius: 18px; overflow: hidden; display: flex; height: 400px; background: ${v.bg}; color: ${v.text}; border: 1px solid ${v.line}">
<div style="width: 168px; flex: none; background: ${v.field}; padding: 16px 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; font-size: 15px">
<div style="display: flex; gap: 8px; align-items: center; margin-bottom: 8px">${sized(icon(l), 36)}<span style="${face(l)}; font-size: 21px">${NAME[l]}</span></div>
<span style="background: ${v.main}; color: ${v["on-main"]}; border-radius: 12px; padding: 9px; text-align: center; font-weight: 700">New chat</span>
${["Chat", "Approvals", "Memory", "Schedules", "Files"].map((x, i) => `<span style="padding: 7px 10px; border-radius: 10px; ${i ? "" : `background: ${v.panel}; font-weight: 700`}">${x}</span>`).join("")}</div>
<div style="flex: 1; display: flex; flex-direction: column"><div style="position: relative; flex: 1; background: ${v.field}; overflow: hidden"><p style="margin: 34px 12px 0; text-align: center; text-wrap: balance; ${face(l)}; font-size: 27px; line-height: 1.15">Good evening. What should we do?</p>${sceneSvg(l, v, 130)}<div style="position: absolute; left: 0; right: 0; bottom: 10px; display: flex; justify-content: center">${sized(mascot(l), 126)}</div></div>
<div style="margin: 16px; padding: 10px 10px 10px 16px; border: 2px solid ${v.soft}; border-radius: ${r}; background: ${v.panel}; display: flex; justify-content: space-between; align-items: center; font-size: 15px; color: ${v.soft}">Ask ${NAME[l]} for something<span style="background: ${v.main}; color: ${v["on-main"]}; border-radius: 12px; padding: 9px 16px; font-weight: 700">Send</span></div></div></div>`;
  put(`${NAME[l]}.dc.html`, `${NAME[l]}, in full`, n * 1360, 940, 1280, 1900, [l], `<div style="width: 1280px; height: 1900px; background: ${c.bg}; color: ${c.text}; ${BODY}; font-size: 18px; line-height: 1.5">
<section style="position: relative; height: 440px; background: ${c.field}; overflow: hidden">${sceneSvg(l, c, 200)}
<div style="position: absolute; left: 64px; top: 56px; width: 620px"><h1 style="margin: 0; ${face(l)}; font-size: 92px; line-height: 1">${NAME[l]}</h1><p style="margin: 16px 0 0; font-size: 21px; line-height: 1.45">${t.story}</p></div>
<div style="position: absolute; right: 90px; bottom: 30px">${sized(mascot(l), 370)}</div></section>
<div style="padding: 44px 64px 0; display: flex; flex-direction: column; gap: 40px">
<section style="display: flex; flex-direction: column; gap: 16px">${h2(l, "Logo", c.text!)}<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px">
<div style="background: ${c.panel}; border-radius: ${r}; ${card}; height: 190px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 16px">${sized(icon(l), 116)}App icon</div>
<div style="background: ${c.panel}; border-radius: ${r}; ${card}; height: 190px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 16px"><div style="display: flex; gap: 10px; align-items: center; height: 116px">${sized(icon(l), 64)}<span style="${face(l)}; font-size: 36px">${NAME[l]}</span></div>Icon and name</div>
<div style="background: ${c.panel}; border-radius: ${r}; ${card}; height: 190px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 16px"><div style="display: flex; align-items: center; gap: 18px; height: 116px">${sized(mark(l), 104)}${sized(mark(l), 32)}${sized(mark(l), 18)}</div>One colour, three sizes</div>
<div style="background: ${c.main}; color: ${c["on-main"]}; border-radius: ${r}; height: 190px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 16px"><div style="display: flex; align-items: center; gap: 12px; height: 116px">${sized(mark(l), 60)}<span style="${face(l)}; font-size: 36px">${NAME[l]}</span></div>On the button colour</div></div></section>
<section style="display: flex; flex-direction: column; gap: 16px">${h2(l, "Moods, each tied to a real state", c.text!)}<div style="background: ${c.panel}; border-radius: ${r}; ${card}; padding: 20px 16px 16px; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px">${MOODS.map((m) => `<div style="display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 16px; font-weight: 600">${sized(mascot(l, m), 138)}${names[m]}</div>`).join("")}</div></section>
<section style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px"><div style="display: flex; flex-direction: column; gap: 16px">${h2(l, "Helpers", c.text!)}<div style="display: flex; gap: 6px">${[1, 2, 3, 4].map((x) => sized(mascot(l, "ready", x), 126)).join("")}</div></div>
<div style="display: flex; flex-direction: column; gap: 16px">${h2(l, "Colours", c.text!)}<div style="display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; font-size: 15px">${([["field", "Field"], ["bg", "Page"], ["main", "Buttons"], ["accent", "Needs you"], ["user", "Your words"], ["text", "Text"]] as const).map(([k, x]) => `<div><div style="height: 84px; border-radius: 14px; background: ${c[k]}; border: 1px solid ${c.line}"></div><b style="display: block; margin-top: 6px">${x}</b>${c[k]}</div>`).join("")}</div></div></section>
<section style="display: flex; flex-direction: column; gap: 16px">${h2(l, "In the app, light and dark", c.text!)}<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px">${app(c, "l")}${app(d, "d")}</div></section>
<section style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px; font-size: 17px">${([["Style", t.style], ["Watch out for", t.watch], ["Is the name free?", t.free], ["Spare names", t.spare + "."]] as const).map(([a, b]) => `<div><b style="display: block; font-size: 18px">${a}</b>${b}</div>`).join("")}</section>
</div></div>`);
  for (const [k, s] of [["icon", icon(l)], ["mark", mark(l).replace("currentColor", "#23212e").replaceAll("currentColor", "#23212e")], ...MOODS.map((m) => [`mascot-${m}`, mascot(l, m)])] as [string, string][]) fs.writeFileSync(path.join(here, "logos", `${l}-${k}.svg`), s);
});

// 3. the shared rules
const c = pal("tuftle", 1), li = (x: [string, string][]) => x.map(([a, b]) => `<div style="background: ${c.panel}; border-radius: 20px 16px 22px 15px; box-shadow: 0 3px 0 ${c.line}; padding: 20px 22px"><b style="display: block; font-size: 20px; margin-bottom: 4px">${a}</b>${b}</div>`).join("");
put("Rules.dc.html", "Rules every theme shares", 1520, 0, 1280, 700, ["tuftle"], `<div style="width: 1280px; height: 700px; box-sizing: border-box; padding: 52px 60px; background: ${c.bg}; color: ${c.text}; ${BODY}; font-size: 18px; line-height: 1.45; display: flex; flex-direction: column; gap: 26px">
<h1 style="margin: 0; ${face("tuftle")}; font-size: 48px; line-height: 1.1">Cute on the outside, honest underneath</h1>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px">${li([
["The mood is always true", "The character shows the real state of the work and nothing else. It never pretends to be busy, sad or proud."],
["Approvals stay plain", "On a request, the character is small and the facts are large. It never asks you nicely to say yes."],
["One place to look", "It sits on the message box, beside a line saying what is happening now."],
["Never colour alone", "Every state also has its own face, a sign or words."],
["Easy to read", "Atkinson Hyperlegible for all text. The playful letters are only for titles. Text contrast is at least 4.5 to 1 in every theme."],
["Motion you can stop", "Small breaths and blinks. They stop with your computer's reduced-motion setting, or with one switch in the app."],
["Helpers match", "Specialists are the same character in other colours, and each keeps its colour."],
["Big, calm shapes", "Main buttons are at least 44 px tall. One strong colour is used for the main action on a screen."],
["One set of parts", "All four themes share every button, card and screen. Only colours, title letters, corners and edges change."]])}</div>
</div>`);
fs.writeFileSync(path.join(out, "canvas.json"), JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: new Date().toISOString() }, title: "Agent mascot options", launch: { view: "canvas" }, pages: [], boards, order: Object.keys(boards), notes: {}, designSystems: [] }, null, 1));
// local preview
for (const f of Object.keys(boards)) { const t = fs.readFileSync(path.join(out, f), "utf8"), b = /<helmet>([\s\S]*?)<\/helmet>([\s\S]*?)<\/x-dc>/.exec(t)!; fs.writeFileSync(path.join(here, ".work", f.replace(".dc", ".preview")), `<!doctype html><meta charset=utf-8>${b[1]}${b[2]}`); }
console.log(Object.keys(boards).map((f) => `${f} ${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`).join("\n"));
