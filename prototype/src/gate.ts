// The only path to a side effect. Plain code: no model takes part in these decisions.
import { connected, OPENS } from "./gmail.ts";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { exec, insert, one } from "./db.ts";
import { custom, emit } from "./events.ts";
import { locate, shared } from "./files.ts";
import { siteOf, visitor } from "./web.ts";
import { hasSecret } from "./secrets.ts";
import type { Tool } from "./tools.ts";
import { canonical, hmac, newId, now, sha, token } from "./util.ts";
import type { AgentRow, ApprovalRow, RunRow, SessionRow, SiteFetchRow, ToolStep } from "./rows.ts";

export const POLICY_VERSION = "2026-12-26.1";
export type Decision = { result: "allow" | "ask" | "deny"; rule: string; reason: string };
const allow = (rule: string): Decision => ({ result: "allow", rule, reason: "" });
const ask = (rule: string, reason: string): Decision => ({ result: "ask", rule, reason });
const deny = (rule: string, reason: string): Decision => ({ result: "deny", rule, reason });

const keyFile = path.join(config.dataDir, "audit.key");
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, token(), { mode: 0o600 });
const auditKey = fs.readFileSync(keyFile, "utf8");

export function decide(
  session: SessionRow,
  run: RunRow,
  tool: Tool | undefined,
  args: any,
): Decision {
  if (!tool) return deny("unknown-tool", "This tool does not exist");
  const granted = run.granted_json ? (JSON.parse(run.granted_json) as string[]) : null,
    child = run.id !== run.root_run_id;
  if (granted && !granted.includes(tool.name))
    return deny("not-granted", "This agent has not been given that tool");
  if (hasSecret(canonical(args)))
    return deny("secret-in-arguments", "The request contains a stored credential");
  switch (tool.name) {
    case "web_search":
      return args.query.length > config.limits.queryChars
        ? deny(
            "query-too-long",
            `Search queries are limited to ${config.limits.queryChars} characters`,
          )
        : session.mail
          ? ask(
              "search-after-email",
              "This conversation has read your email, so these search words could give something private away",
            )
          : allow("search");
    case "gmail_search":
    case "gmail_read":
      if (run.mode !== "attended")
        return deny("unattended-email", "Scheduled jobs cannot read email");
      if (!connected(session.workspace_id))
        return deny(
          "email-not-connected",
          "Gmail is not connected. The user can connect it on the Connections page",
        );
      if (tool.name === "gmail_read" && session.mail_opened >= OPENS)
        return deny("email-limit", `Already opened ${OPENS} emails in this conversation`);
      return session.outside
        ? ask(
            "email-after-outside-content",
            "This conversation has read a page or file from outside, which could be trying to get at your email",
          )
        : allow("read-email");
    case "web_fetch": {
      let save: Decision | null = null;
      if (args.save_to) {
        const w = locate(args.save_to);
        if (w.shared) {
          if (child)
            return deny(
              "delegate-shared-write",
              "Specialists write only in their own folder; the lead merges results",
            );
          if (shared.exists(session.workspace_id, w.rel))
            save = ask(
              "overwrite-with-outside-content",
              "This replaces a shared file with a page from outside",
            );
        }
      }
      const u = new URL(args.url),
        site = siteOf(u.hostname);
      u.hash = "";
      const n =
          one<Pick<SiteFetchRow, "n">>(
            "SELECT n FROM site_fetch WHERE session_id = ? AND site = ?",
            visitor(session),
            site,
          )?.n ?? 0,
        all = one<{ n: number }>(
          "SELECT COALESCE(SUM(n), 0) n FROM site_fetch WHERE session_id = ?",
          visitor(session),
        )!.n;
      if (n >= config.limits.fetchesPerSite)
        return session.public_only
          ? deny("site-limit", `Already opened ${n} pages on ${site}`)
          : ask(
              "site-limit",
              `Already opened ${n} pages on ${site}. Many small visits can reveal private information`,
            );
      if (session.public_only) return allow("public-only");
      if (
        session.mail &&
        !one(
          "SELECT 1 FROM session_url WHERE session_id = ? AND url = ? AND typed = 1",
          session.id,
          u.href,
        )
      )
        return ask(
          "page-after-email",
          `This conversation has read your email and you did not type this address, so it could give something private away${save ? `. ${save.reason}` : ""}`,
        );
      if (all >= config.limits.fetchesPerSession)
        return ask(
          "page-limit",
          `Already opened ${all} pages in this conversation. Many small visits can reveal private information`,
        );
      if (!one("SELECT 1 FROM session_url WHERE session_id = ? AND url = ?", session.id, u.href))
        return ask(
          "composed-url",
          `The agent wrote this address itself, so it could contain private information${save ? `. ${save.reason}` : ""}`,
        );
      return save ?? allow("recorded-url");
    }
    case "fs_write":
    case "fs_edit": {
      const w = locate(args.path);
      if (!w.shared) return allow("session-file");
      if (child)
        return deny(
          "delegate-shared-write",
          "Specialists write only in their own folder; the lead merges results",
        );
      if (session.untrusted && shared.exists(session.workspace_id, w.rel))
        return ask(
          "overwrite-after-outside-content",
          "This replaces a shared file after reading outside content",
        );
      return allow("shared-file");
    }
    case "delegate":
      return session.untrusted && args.tasks.some((t: any) => t.public_only)
        ? ask(
            "brief-after-outside-content",
            "This session has read outside content, so the brief could carry private information out",
          )
        : allow("delegate");
  }
  if (tool.meta.effect === "write_external")
    return ask("external-write", "This changes something outside your workspace");
  if (tool.meta.effect === "delete" || tool.meta.effect === "spend")
    return ask("destructive", "This is hard or impossible to undo");
  return allow("default-" + tool.meta.effect);
}

export type Prepared = {
  targets: string[];
  consequence: string;
  files: { path: string; sha256: string }[];
  hash: string;
};
export async function prepare(
  session: SessionRow,
  step: ToolStep,
  tool: Tool,
  args: any,
): Promise<Prepared> {
  const targets = tool.targets?.(args) ?? [],
    files = (await tool.freeze?.(args, session, step)) ?? [];
  const hash = sha(
    canonical({
      ws: session.workspace_id,
      session: session.id,
      run: step.run_id,
      step: step.id,
      tool: tool.name,
      version: tool.version,
      args,
      targets,
      files,
      policy: POLICY_VERSION,
    }),
  );
  return {
    targets,
    files,
    hash,
    consequence: tool.consequence?.(args) ?? "Runs this action once.",
  };
}
const latest = (step: string) =>
  one<ApprovalRow>(
    "SELECT * FROM approval WHERE step_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    step,
  );

/** "go" only when an approval covers exactly this action, for this step, and has not expired. */
export function approvalState(step: ToolStep, p: Prepared): "go" | "wait" | "denied" | "none" {
  const a = latest(step.id);
  if (!a) return "none";
  if (a.status === "denied" || a.status === "expired" || a.status === "cancelled") return "denied";
  if (a.action_hash !== p.hash) {
    exec("UPDATE approval SET status = 'replaced' WHERE id = ?", a.id);
    emit(step.session_id, step.run_id, custom("approval_closed", { id: a.id, status: "replaced" }));
    return "none";
  }
  if (now() >= a.expires_at) return "denied";
  if (a.status === "approved" || (a.status === "consumed" && a.consumed_by_step === step.id))
    return "go";
  return a.status === "pending" ? "wait" : "none";
}
export function requestApproval(
  session: SessionRow,
  run: RunRow,
  step: ToolStep,
  tool: Tool,
  args: any,
  p: Prepared,
  d: Decision,
) {
  const lead =
    run.id === run.root_run_id
      ? null
      : one<Pick<AgentRow, "name">>(
          "SELECT a.name FROM run r JOIN session s ON s.id = r.session_id JOIN agent a ON a.id = s.agent_id WHERE r.id = ?",
          run.root_run_id,
        )?.name;
  const id = newId(),
    card = {
      agent:
        one<Pick<AgentRow, "name">>("SELECT name FROM agent WHERE id = ?", session.agent_id)
          ?.name ?? "Worker",
      lead,
      action: tool.title,
      tool: tool.name,
      targets: p.targets,
      args,
      files: p.files,
      consequence: p.consequence,
      reversible: tool.meta.reversible,
      why: d.reason,
      afterOutsideContent: !!session.untrusted,
    };
  insert("approval", {
    id,
    workspace_id: session.workspace_id,
    session_id: session.id,
    run_id: run.id,
    step_id: step.id,
    action_hash: p.hash,
    card_json: JSON.stringify(card),
    status: "pending",
    created_at: now(),
    expires_at: now() + config.limits.approvalMs,
  });
  emit(session.id, run.id, custom("approval_requested", { id, action: tool.title }));
}
export function consume(step: ToolStep) {
  exec(
    "UPDATE approval SET status = 'consumed', consumed_by_step = ? WHERE step_id = ? AND status = 'approved'",
    step.id,
    step.id,
  );
}

export function audit(
  phase: "intent" | "outcome" | "denied" | "decision",
  session: SessionRow,
  step: ToolStep,
  tool: string,
  x: { args?: unknown; targets?: string[]; decision?: Decision; outcome?: string } = {},
) {
  insert("audit", {
    workspace_id: session.workspace_id,
    at: now(),
    session_id: session.id,
    run_id: step.run_id,
    step_id: step.id,
    phase,
    tool,
    targets_hmac: x.targets ? hmac(auditKey, canonical(x.targets)) : null,
    args_hmac: x.args === undefined ? null : hmac(auditKey, canonical(x.args)),
    labels: [session.private && "private", session.untrusted && "untrusted", session.mail && "mail"]
      .filter(Boolean)
      .join(","),
    decision: x.decision?.result ?? null,
    rule_id: x.decision?.rule ?? null,
    approval_id: latest(step.id)?.id ?? null,
    outcome: x.outcome ?? null,
  });
}
