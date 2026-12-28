import fs from "node:fs";
import path from "node:path";
import { googleFor } from "./google.ts";
const root = path.resolve(import.meta.dirname, "..");
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile) && process.env.PA_TEST !== "1") process.loadEnvFile(envFile);
const env = process.env,
  num = (k: string, d: number) => (env[k] ? Number(env[k]) : d);

export const config = {
  root,
  dataDir: path.resolve(env.PA_DATA_DIR ?? path.join(root, "data")),
  port: num("PA_PORT", 4710),
  test: env.PA_TEST === "1",
  /** The awkward tools used by the scripted cases. Hidden in live tests, so a real model sees only real tools. */
  evalTools: env.PA_TEST === "1" && env.PA_EVAL_TOOLS !== "0",
  /** Off only in tests that compare one agent with a team. */
  delegation: !(env.PA_TEST === "1" && env.PA_DELEGATION === "0"),
  /** Other than "on" only in tests that compare memory with no memory, or with every past conversation pasted in. */
  memory: (env.PA_TEST === "1" && ["off", "history"].includes(env.PA_MEMORY ?? "")
    ? env.PA_MEMORY
    : "on") as "on" | "off" | "history",
  /** Memory suggestions. In tests they run only when asked for, so other cases see no extra model calls. */
  suggest: {
    on: env.PA_TEST !== "1" || env.PA_SUGGEST === "1",
    quietMs: 30 * 60_000,
    perSession: 2,
    waiting: 5,
    keepMs: 14 * 24 * 3600_000,
    usd: 0.1,
    chars: 20_000,
  },
  image: fs.readFileSync(path.join(root, "sandbox-image.txt"), "utf8").trim(),
  tickMs: num("PA_TICK_MS", 30_000),
  /** How long a good answer about the Claude sign-in is trusted before asking again. */
  signInMs: num("PA_SIGNIN_MS", 5 * 60_000),
  pageMs: num("PA_PAGE_MS", 60_000),
  mailUrl: env.PA_MAIL_URL ?? "", // empty: start the built-in fake mail server
  /** Mail stays on this computer, so Tuftle says it is practice. Tests ask for these words when they check them: other cases, and live tests, must not hint that nothing is real. */
  practiceMail: env.PA_TEST === "1" ? env.PA_PRACTICE_MAIL === "1" : !env.PA_MAIL_URL,
  /** Test only: maps names ending in .test to a local address. Ignored outside tests. */
  testHosts: (env.PA_TEST === "1" ? JSON.parse(env.PA_TEST_HOSTS ?? "{}") : {}) as Record<
    string,
    string
  >,
  /** Gmail. Off unless PA_GMAIL=on is in `.env`. See GMAIL-SETUP.md. */
  google: googleFor(env),
  /** Tests never touch your own Keychain: they use a file, or a Keychain made for the test. */
  vaultFile:
    env.PA_TEST === "1" && !env.PA_KEYCHAIN
      ? path.resolve(env.PA_VAULT ?? path.join(env.PA_DATA_DIR ?? root, "vault.json"))
      : "",
  keychain: env.PA_TEST === "1" ? (env.PA_KEYCHAIN ?? "") : "",
  limits: {
    runUsd: num("PA_RUN_USD", 2),
    workspaceDayUsd: num("PA_WORKSPACE_DAY_USD", 5),
    dayUsd: num("PA_DAY_USD", 10),
    calls: { attended: num("PA_CALLS", 50), unattended: 20 },
    delegateCalls: { attended: num("PA_DELEGATE_CALLS", 20), unattended: 10 },
    activeMs: { attended: num("PA_ACTIVE_MS", 60 * 60_000), unattended: 15 * 60_000 },
    planCalls: 25,
    planDelegateCalls: 10,
    repeats: 5,
    noProgress: 8,
    concurrentDelegates: 3,
    delegatesPerRun: 6,
    delegateShare: 0.7,
    inlineChars: 16_000,
    contextTokens: 120_000,
    fetchesPerSite: 10,
    fetchesPerSession: 30,
    modelCallMs: 10 * 60_000,
    queryChars: 300,
    approvalMs: 24 * 3600_000,
    pausedMs: 7 * 24 * 3600_000,
    memoryChars: 4_000,
    unattendedRunsPerDay: 50,
  },
};
