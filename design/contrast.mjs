// Checks every text and background pair of the theme, light and dark. Text needs 4.5 to 1.
import fs from "node:fs"; const css = fs.readFileSync(new URL("../prototype/web/src/theme.css", import.meta.url), "utf8"); let bad = 0, n = 0, low = 99;
const hex = (h) => { h = h.trim().slice(1); if (h.length === 3) h = [...h].map((c) => c + c).join(""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); };
const lum = (c) => { const [r, g, b] = hex(c).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const pairs = [...["bg", "field", "panel", "user", "ask"].map((b) => ["text", b]), ...["bg", "panel", "ask", "field"].map((b) => ["soft", b]), ["on-main", "main"], ["main", "bg"], ["main", "panel"], ["bad", "bg"], ["bad", "panel"], ["bad", "ask"], ["warn", "bg"], ["badge", "accent"]];
for (const [, look, body] of [["", "Tuftle", css]]) for (const i of [0, 1]) { const v = { badge: ["#fff", "#2a0d14"][i] }; for (const [, k, a, b] of body.matchAll(/--([\w-]+): light-dark\((#\w+), (#\w+)\)/g)) v[k] = i ? b : a;
  for (const [t, b] of pairs) { const r = ratio(v[t], v[b]); n++; low = Math.min(low, r); if (r < 4.5) { bad++; console.log(`LOW ${look} ${i ? "dark" : "light"} ${t} on ${b}: ${r.toFixed(2)}`); } } }
console.log(`${n} pairs, ${bad} too low, lowest ${low.toFixed(2)}`); process.exitCode = bad ? 1 : 0;
