import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"; import { icon, LOOKS, mark, mascot, NAME, TINTS, type Look, type Mood } from "./mascots.ts";
export type Shade = "auto" | "light" | "dark"; type Prefs = { look: Look; shade: Shade; still: boolean };
const KEY = "look", start: Prefs = { look: "tuftle", shade: "auto", still: false };
/** Kept in this browser only. */
function saved(): Prefs { try { const x = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return { look: LOOKS.includes(x.look) ? x.look : start.look, shade: ["light", "dark"].includes(x.shade) ? x.shade : "auto", still: x.still === true }; } catch { return start; } }
function wear(p: Prefs) {
  const d = document.documentElement.dataset; d.look = p.look; d.shade = p.shade; d.still = String(p.still); document.title = NAME[p.look];
  let l = document.querySelector<HTMLLinkElement>("link[rel=icon]"); if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.append(l); } l.href = "data:image/svg+xml," + encodeURIComponent(icon(p.look));
}
wear(saved());
const Ctx = createContext<Prefs & { name: string; change: (p: Partial<Prefs>) => void }>({ ...start, name: "", change: () => {} });
export const useLook = () => useContext(Ctx);
export function LookProvider({ children }: { children: ReactNode }) {
  const [p, set] = useState(saved); useEffect(() => { wear(p); try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private window */ } }, [p]);
  return <Ctx value={{ ...p, name: NAME[p.look], change: (x) => set({ ...p, ...x }) }}>{children}</Ctx>;
}
/** The drawings are constants from mascots.ts, so setting them as markup is safe. */
const Art = ({ svg, className }: { svg: string; className: string }) => <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
export function Pal({ mood = "ready", size = "m", tint = 0, look }: { mood?: Mood; size?: "s" | "m" | "l"; tint?: number; look?: Look }) { const l = useLook().look, k = look ?? l, svg = useMemo(() => mascot(k, mood, tint), [k, mood, tint]); return <Art className={`pal ${size}`} svg={svg} />; }
export function AppIcon({ look }: { look?: Look }) { const l = useLook().look, k = look ?? l, svg = useMemo(() => icon(k), [k]); return <Art className="tile" svg={svg} />; }
export function Mark() { const l = useLook().look; return <Art className="stamp" svg={mark(l)} />; }
/** The same specialist always gets the same colour. */
export const tintOf = (name: string) => { const h = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7); return 1 + (((h ^ (h >>> 7)) >>> 0) % (TINTS - 1)); };

const ICONS = {
  Chat: "M4.500 11.500C4.500 7 8 4.500 12.200 4.500S20 7.200 20 11.300 16.500 18 12.300 18c-1 0-2-.1-2.900-.5L5 19.500l1.200-3.600C5 14.700 4.500 13.200 4.500 11.500ZM9 11.300h.01M12.300 11.300h.01M15.600 11.300h.01",
  Activity: "M4 13c2 0 2.500-6 4.500-6s2.300 10.500 4.500 10.500S15.500 10 17.500 10 19 12.500 20.500 12.500",
  Approvals: "M9 11V5.800a1.700 1.700 0 0 1 3.400 0V10M12.400 10V7.300a1.700 1.700 0 0 1 3.300 0V11m0-.8a1.600 1.600 0 0 1 3.200 0V14c0 4-2.300 6.500-6 6.500-3 0-4.500-1.300-5.800-3.700L5 13.300c-.8-1.700 1.300-2.800 2.400-1.300L9 14",
  Memory: "M7 4.500h9.500a2 2 0 0 1 2 2v13H7.500a2 2 0 0 1-2-2V6a1.500 1.500 0 0 1 1.500-1.500ZM5.500 17.500a2 2 0 0 1 2-2h11M12 12.300c-4-2.600-2.300-5 0-3.300 2.300-1.700 4 .700 0 3.300Z",
  Skills: "M5 19.500 14.500 10M13 8.500l2.500 2.500M17.500 3.500c.3 2 1 2.700 3 3-2 .3-2.700 1-3 3-.3-2-1-2.700-3-3 2-.3 2.700-1 3-3ZM8 4.500c.2 1.300.7 1.800 2 2-1.300.2-1.800.7-2 2-.2-1.300-.7-1.800-2-2 1.300-.2 1.800-.7 2-2Z",
  Schedules: "M12 6.500a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 10v3.700l2.500 1.500M4 7.500 7 4.800M20 7.500l-3-2.700",
  Files: "M4 8V6.500A1.500 1.500 0 0 1 5.500 5h4l2 2.500h7A1.500 1.500 0 0 1 20 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500ZM4 11h16",
  Look: "M12 4c-4.700 0-8.300 3.300-8.300 7.700 0 4.700 3.700 8.300 7.700 8.300 1.800 0 2.200-1.300 1.500-2.500-.8-1.500.1-3 1.800-3H17c2.200 0 3.500-1.300 3.500-3.500C20.500 6.800 16.700 4 12 4ZM8 11h.01M10.500 7.700h.01M15 8h.01",
  Plus: "M12 5.500v13M5.500 12h13", Send: "M12 19V5.500M6 11l6-6 6 6", Back: "M10 6l-6 6 6 6M4.500 12H20",
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;

/** The place each character lives, drawn in three layers. Colours come from the theme. */
const SCENES: Record<Look, string> = {
  tuftle: '<path class="s1" d="M0 150C120 90 220 130 340 100S560 60 720 110 1000 70 1200 120V300H0Z"/><path class="s2" d="M0 200C160 150 300 210 460 180S760 150 900 190 1100 170 1200 190V300H0Z"/><path class="s3" d="M0 246C200 226 380 262 600 244S1000 232 1200 250V300H0Z"/><g class="s5"><path d="M150 196v-52M150 164q-22-2-26-22 22 0 26 22ZM150 152q20-4 22-24-20 2-22 24Z"/><path d="M1032 184v-60M1032 150q-24-2-28-24 24 0 28 24ZM1032 136q20-4 22-26-20 4-22 26Z"/></g><path class="s4" d="M820 214c30-14 52 10 84-2s46-14 70-4"/><path class="s4" d="M236 226c24-10 44 8 70-2s40-8 56-2"/>',
  whorlie: '<path class="s1" d="M0 170Q90 90 190 160T400 140T640 160T880 130T1200 160V300H0Z"/><path class="s2" d="M0 216Q150 170 320 214T660 204T1000 212T1200 204V300H0Z"/><path class="s3" d="M0 250H1200V300H0Z"/><g class="s5"><path d="M170 250v-44h24v44ZM132 208q4-46 50-46t50 46Z"/><path d="M1010 250v-62h30v62ZM958 190q6-60 67-60t67 60Z"/></g><g class="s6"><circle cx="166" cy="188" r="7"/><circle cx="196" cy="180" r="9"/><circle cx="1004" cy="162" r="9"/><circle cx="1040" cy="150" r="7"/><circle cx="1062" cy="174" r="8"/></g>',
  mothwick: '<circle class="s6" cx="960" cy="84" r="50"/><circle class="s0" cx="938" cy="72" r="46"/><g class="s6"><circle cx="120" cy="70" r="3"/><circle cx="260" cy="40" r="4"/><circle cx="380" cy="96" r="3"/><circle cx="780" cy="50" r="3"/><circle cx="1090" cy="120" r="4"/><circle cx="700" cy="104" r="3"/></g><path class="s1" d="M0 190C140 110 260 170 380 150S640 100 800 160 1060 120 1200 160V300H0Z"/><path class="s2" d="M0 226C200 180 340 230 560 206S920 190 1200 220V300H0Z"/><path class="s3" d="M0 256C260 236 520 270 780 252S1080 246 1200 256V300H0Z"/><g class="s5"><path d="M188 250q-6-70 0-96q6 26 0 96ZM214 252q-2-48 14-72q0 34-14 72ZM162 252q2-44-16-62q2 32 16 62ZM1050 250q-6-80 2-108q8 32-2 108ZM1080 250q-2-50 18-76q-2 40-18 76Z"/></g>',
  pebblet: '<path class="s1" d="M0 130C160 80 300 130 460 104S760 70 900 112 1080 90 1200 116V300H0Z"/><path class="s2" d="M0 190H1200V300H0Z"/><path class="s4" d="M90 222h120M260 246h80M860 226h150M1050 254h70M740 262h60"/><g class="s5"><path d="M130 196q-10-80-4-112q14 40 8 112ZM156 196q-2-60 14-84q2 44-10 84ZM1046 196q-8-90 2-122q10 44 2 122ZM1076 196q0-60 18-86q0 46-14 86Z"/></g><g class="s3"><ellipse cx="300" cy="280" rx="120" ry="34"/><ellipse cx="600" cy="292" rx="250" ry="44"/><ellipse cx="930" cy="284" rx="140" ry="34"/></g>',
};
export const Scene = ({ look }: { look?: Look }) => { const l = useLook().look; return <svg className="scene" viewBox="0 0 1200 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SCENES[look ?? l] }} />; };

const ABOUT: Record<Look, [string, string]> = {
  tuftle: ["A bird whose crest is a paintbrush", "The paint on its crest changes with the work: blue while thinking, red while working, pink when it needs you."],
  whorlie: ["A snail that carries its home", "Its shell holds everything it has saved, the way your files and memories are stored on this computer."],
  mothwick: ["A moth that works the night shift", "Its lamp is lit while there is work and goes out when it rests."],
  pebblet: ["An otter with a favourite stone", "What it holds on to is what it remembers. You decide what goes in its paws."],
};
export function LookPage() {
  const { look, shade, still, change } = useLook();
  return <><h2>Look</h2><div className="looks" role="radiogroup" aria-label="Character">{LOOKS.map((l) => <button key={l} type="button" role="radio" aria-checked={l === look} data-look={l} className="look" onClick={() => change({ look: l })}><span className="stage"><Scene look={l} /><Pal look={l} size="l" /></span><b>{NAME[l]}</b><span className="soft">{ABOUT[l][0]}. {ABOUT[l][1]}</span></button>)}</div>
    <section className="card"><h3>Light or dark</h3><div className="row">{(["auto", "light", "dark"] as const).map((s) => <button key={s} aria-pressed={s === shade} onClick={() => change({ shade: s })}>{s === "auto" ? "Same as computer" : s === "light" ? "Light" : "Dark"}</button>)}</div><label className="check"><input type="checkbox" checked={still} onChange={() => change({ still: !still })} /> Keep the character still</label></section>
    <section className="card"><h3>What its moods mean</h3><div className="moods">{([["ready", "Ready"], ["thinking", "Waiting for the model"], ["working", "Doing something"], ["asking", "Needs your answer"], ["done", "Just finished"], ["asleep", "Paused or closed"], ["stuck", "Something went wrong"]] as const).map(([m, t]) => <figure key={m}><Pal mood={m} /><figcaption>{t}</figcaption></figure>)}</div></section></>;
}
