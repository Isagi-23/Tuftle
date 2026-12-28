// Credentials the server knows. They are removed from anything saved, shown or sent to a model.
const kept = new Set<string>();
/** For tokens that arrive while running. */
export const keep = (s: string) => {
  if (s.length >= 8) kept.add(s);
};
const known = () =>
  [
    ...kept,
    process.env.ANTHROPIC_API_KEY,
    process.env.OPENAI_API_KEY,
    process.env.GEMINI_API_KEY,
    process.env.BRAVE_API_KEY,
    process.env.PA_MAIL_TOKEN,
    process.env.PA_TEST_SECRET,
  ].filter((s): s is string => !!s && s.length >= 8);
const forms = (s: string) => [
  s,
  encodeURIComponent(s),
  Buffer.from(s).toString("base64").replace(/=+$/, ""),
  Buffer.from(s).toString("hex"),
];
export const hasSecret = (t: string) => known().some((s) => forms(s).some((f) => t.includes(f)));
export const scrub = (t: string) =>
  known().reduce((a, s) => forms(s).reduce((b, f) => b.replaceAll(f, "[secret removed]"), a), t);
