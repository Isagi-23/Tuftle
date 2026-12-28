// Which Google the app talks to. None, unless you switch Gmail on yourself.
export type Google = { auth: string; token: string; revoke: string; api: string };
/** Google's own addresses, checked against its published lists on 2026-12-27. */
export const REAL: Google = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  api: "https://gmail.googleapis.com/gmail/v1/users/me",
};
export function googleFor(env: Record<string, string | undefined>): Google | null {
  // A test or the demo gets a pretend Google or nothing, even if you have switched the real one on.
  if (env.PA_TEST === "1") {
    const u = env.PA_GOOGLE_URL;
    return u
      ? { auth: `${u}/auth`, token: `${u}/token`, revoke: `${u}/revoke`, api: `${u}/gmail` }
      : null;
  }
  return env.PA_GMAIL === "on" ? REAL : null;
}
