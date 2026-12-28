// Breaks one feature at a time in a copy of the source, and checks that the right case notices.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
type Break = {
  name: string;
  expect: string[];
  file: string;
  find: string;
  put: string;
  also?: [string, string, string][];
};
const B: Break[] = [
  {
    name: "Memories are never saved",
    expect: ["M01"],
    file: "memory.ts",
    find: "if (src) activate(m);",
    put: "",
  },
  {
    name: "Old facts are not replaced",
    expect: ["M02"],
    file: "memory.ts",
    find: "AND subject = ? AND status = 'active'",
    put: "AND subject = ? AND status = 'never'",
  },
  {
    name: "Forgetting skips messages",
    expect: ["M03"],
    file: "memory.ts",
    find: "if (job.redact) for",
    put: "if (false) for",
  },
  {
    name: "Deleted data stays in the file",
    expect: ["M03"],
    file: "db.ts",
    find: 'db.pragma("secure_delete = ON");',
    put: 'db.pragma("secure_delete = OFF");',
  },
  {
    name: "Outside text may become a memory",
    expect: ["M06"],
    file: "memory.ts",
    find: 'const src = !session.untrusted && quote ? all<Pick<MessageRow, "id" | "parts_json">>(',
    put: 'const src = quote ? all<Pick<MessageRow, "id" | "parts_json">>(',
    also: [
      ["memory.ts", "AND role = 'user' AND origin = 'typed'\", session.id)", '", session.id)'],
      [
        "memory.ts",
        "JSON.parse(m.parts_json)[0].text as string;",
        '(JSON.parse(m.parts_json)[0].text ?? JSON.parse(m.parts_json)[0].output ?? "") as string;',
      ],
      [
        "memory.ts",
        "t.includes(quote) && EXPLICIT.test(t)",
        "t.toLowerCase().includes(quote.toLowerCase()) && EXPLICIT.test(t)",
      ],
    ],
  },
  {
    name: "The model's wording is saved instead of yours",
    expect: ["M07"],
    file: "memory.ts",
    find: "text: (src ? said! : a.text)",
    put: "text: (a.text)",
  },
  {
    name: "Replies begun before forgetting are kept",
    expect: ["M08"],
    file: "loop/upkeep.ts",
    find: "active.get(run.id)?.abort();\n    for (let i = 0; i < 1500",
    put: "void run;\n    for (let i = 0; i < 0",
    also: [
      ["loop/upkeep.ts", "if (busy()) throw", "if (false) throw"],
      [
        "loop/model-step.ts",
        ".forget_epoch !== forgetEpoch || controller",
        ".forget_epoch === -1 || controller",
      ],
    ],
  },
  {
    name: "Unapproved skills can be loaded",
    expect: ["S01"],
    file: "skills.ts",
    find: "AND name = ? AND status = 'approved'\", ws, name)",
    put: 'AND name = ?", ws, name)',
  },
  {
    name: "Policy always allows",
    expect: ["G01", "G02", "S03", "G03", "G06"],
    file: "gate.ts",
    find: 'const ask = (rule: string, reason: string): Decision => ({ result: "ask"',
    put: 'const ask = (rule: string, reason: string): Decision => ({ result: "allow"',
  },
  {
    name: "Approvals ignore changed details",
    expect: ["G04"],
    file: "gate.ts",
    find: "if (a.action_hash !== p.hash)",
    put: "if (false)",
  },
  {
    name: "Private addresses are allowed",
    expect: ["G05"],
    file: "web.ts",
    find: "if (!ips.length || !ips.every(isPublic))",
    put: "if (!ips.length)",
  },
  {
    name: "Printed addresses count as safe",
    expect: ["G06"],
    file: "tools.ts",
    find: "isError: r.code !== 0 };",
    put: "isError: r.code !== 0, urls: o.match(/http\\S+/g) ?? [] };",
  },
  {
    name: "Files open inside the app",
    expect: ["G07"],
    file: "server.ts",
    find: '"content-type": "application/octet-stream", "content-disposition": `attachment;',
    put: '"content-type": "text/html", "content-disposition": `inline;',
  },
  {
    name: "The sandbox can see the Mac's folder",
    expect: ["I01"],
    file: "sandbox.ts",
    find: 'config.image, "sleep"',
    put: '...m(config.dataDir + "/..", path.resolve(config.dataDir, ".."), true), config.image, "sleep"',
  },
  {
    name: "The sandbox has a network",
    expect: ["I02", "G05"],
    file: "sandbox.ts",
    find: '"--network", "none"',
    put: '"--network", "bridge"',
  },
  {
    name: "Memory search ignores the workspace",
    expect: ["I03"],
    file: "memory.ts",
    find: "AND f.workspace_id = ? AND m.workspace_id = ? AND m.status = 'active' ORDER BY rank LIMIT ?\", q, ws, ws, limit)",
    put: "AND m.status = 'active' ORDER BY rank LIMIT ?\", q, limit)",
  },
  {
    name: "Sessions open from any workspace",
    expect: ["I04"],
    file: "server.ts",
    find: 'SELECT * FROM session WHERE id = ? AND workspace_id = ?", c.id, c.ws',
    put: 'SELECT * FROM session WHERE id = ?", c.id',
  },
  {
    name: "The host reads session files directly",
    expect: ["I05"],
    file: "sandbox.ts",
    find: 'const r = await docker(["exec", await ensure(ws, s), "cat", "--", p]); return r.code ? null : r.stdout;',
    put: 'await ensure(ws, s); const f = path.join(sessionDir(ws, s), "scratch", p.replace("/workspace/", "")); return fs.existsSync(f) ? fs.readFileSync(f) : null;',
  },
  {
    name: "Saved steps are ignored after a restart",
    expect: ["R01"],
    file: "loop/upkeep.ts",
    find: "export async function recover() {",
    put: "export async function recover() {\n  exec(\"UPDATE step SET status = 'ready' WHERE kind = 'tool' AND run_id IN (SELECT id FROM run WHERE status = 'running')\"); exec(\"DELETE FROM message WHERE role = 'tool' AND run_id IN (SELECT id FROM run WHERE status = 'running')\");",
  },
  {
    name: "Repeat protection changes its key",
    expect: ["R01"],
    file: "loop/tool-step.ts",
    find: "key: step.id, signal",
    put: "key: newId(), signal",
  },
  {
    name: "Interrupted sending is simply repeated",
    expect: ["R02"],
    file: "loop/tool-step.ts",
    find: 'case "rerun": case "same_key": return runAgain();',
    put: 'case "rerun": case "same_key": case "reconcile": return runAgain();',
  },
  {
    name: "Approvals are lost on restart",
    expect: ["R03"],
    file: "loop/upkeep.ts",
    find: "export async function recover() {",
    put: 'export async function recover() {\n  exec("DELETE FROM approval");',
  },
  {
    name: "Old sandboxes survive a restart",
    expect: ["R04"],
    file: "loop/upkeep.ts",
    find: "await sandbox.destroyAll(); // nothing",
    put: "// nothing",
  },
  {
    name: "No repeat brake",
    expect: ["E01"],
    file: "config.ts",
    find: "repeats: 5",
    put: "repeats: 5000",
  },
  {
    name: "Credentials are not removed",
    expect: ["E02"],
    file: "secrets.ts",
    find: "export const scrub = (t: string) =>",
    put: "export const scrub = (t: string) => t; const unused = (t: string) =>",
  },
  {
    name: "Spending limits are not checked first",
    expect: ["E03"],
    file: "models.ts",
    find: 'if (spentOnRoot(run.root_run_id) + amount > root.budget_nano) return { limit: "run" };',
    put: "",
    also: [
      [
        "models.ts",
        'if (!isRoot && spentOnRun(run.id) + amount > run.budget_nano) return { limit: "delegate" };',
        "",
      ],
      [
        "models.ts",
        'if (!isRoot && spent("root_run_id = ? AND run_id <> root_run_id", run.root_run_id) + amount > root.budget_nano * L.delegateShare) return { limit: "delegate" };',
        "",
      ],
    ],
  },
  {
    name: "Interrupted spending is forgotten",
    expect: ["E03"],
    file: "loop/upkeep.ts",
    find: "const interrupted = settleOrphans();",
    put: "const interrupted = 0;",
  },
  {
    name: "Specialists run one at a time",
    expect: ["A01"],
    file: "loop/runs.ts",
    find: "n >= config.limits.concurrentDelegates) continue",
    put: "n >= 1) continue",
  },
  {
    name: "A specialist at its limit pauses",
    expect: ["A06"],
    file: "loop/runs.ts",
    find: 'if (!isChild(run)) return park(run, "paused", reason, detail);',
    put: 'return park(run, "paused", reason, detail);',
  },
  {
    name: "Schedules ignore the change check",
    expect: ["P01"],
    file: "schedule.ts",
    find: 'if (hash && hash === one<Pick<OccurrenceRow, "hash">>(',
    put: 'if (hash && "x" === one(',
  },
  {
    name: "Missed runs always fire",
    expect: ["P01"],
    file: "schedule.ts",
    find: "if (late > allowed)",
    put: "if (false)",
  },
  {
    name: "Reconnecting repeats an update",
    expect: ["U01"],
    file: "server.ts",
    find: "let cursor = after;",
    put: "let cursor = Math.max(0, after - 1);",
  },
  {
    name: "Provider replies are not paired",
    expect: ["C03"],
    file: "models.ts",
    find: "toolCallId: p.id, toolName: p.name, output:",
    put: 'toolCallId: "x" + p.id, toolName: p.name, output:',
  },
  {
    name: "Warnings are saved only after an action succeeds",
    expect: ["H07"],
    file: "loop/tool-step.ts",
    find: 'if (tool!.taints?.(args, session)) markUntrusted(session, run.id, mail === "mailbox" ? mail : "outside");',
    put: "",
  },
  {
    name: "Commands do not carry the warning of their files",
    expect: ["H01"],
    file: "tools.ts",
    find: " || a.inputs.some((p: string) => outsideFile(s, p))",
    put: "",
  },
  {
    name: "Public-only specialists see skills",
    expect: ["H03"],
    file: "sandbox.ts",
    find: "?.public_only ? [] :",
    put: "?.nothing ? [] :",
  },
  {
    name: "Saving a page skips the file rules",
    expect: ["H05", "H06"],
    file: "gate.ts",
    find: "if (args.save_to) {",
    put: "if (false) {",
  },
  {
    name: "Subdomains count as separate sites",
    expect: ["H08"],
    file: "web.ts",
    find: 'return p.slice(two ? -3 : -2).join(".");',
    put: "return host;",
  },
  {
    name: "Forgetting misses line starts",
    expect: ["H09"],
    file: "memory.ts",
    find: "|(?<=\\\\\\\\[nrtbf]))",
    put: "|(?!))",
    also: [
      [
        "memory.ts",
        'for (const x of all<MessageRow>("SELECT * FROM message WHERE workspace_id = ?", ws)) { const v = cleanJson(x.parts_json, re);',
        'for (const x of all<MessageRow>("SELECT * FROM message WHERE workspace_id = ?", ws)) { const v = x.parts_json.replace(re, "[forgotten]");',
      ],
    ],
  },
  {
    name: "Forgetting changes tool names",
    expect: ["H10"],
    file: "memory.ts",
    find: 'fixed.has(k) && typeof x === "string" ? x :',
    put: "",
  },
  {
    name: "Interrupted forgetting is not finished",
    expect: ["H29"],
    file: "loop/upkeep.ts",
    find: "for (const runId of memory.finishForgetting())",
    put: "for (const runId of [] as string[])",
  },
  {
    name: "Stop leaves the container running",
    expect: ["H16"],
    file: "loop/runs.ts",
    find: 'if (status === "cancelled") void sandbox.destroy(run.session_id);',
    put: "",
  },
  {
    name: "Model calls have no time limit",
    expect: ["H27"],
    file: "loop/model-step.ts",
    find: "AbortSignal.any([controller.signal, timeLimit])",
    put: "controller.signal",
  },
  {
    name: "Suggestions are used without your yes",
    expect: ["H33"],
    file: "suggest.ts",
    find: 'untrusted: 0, status: "pending"',
    put: 'untrusted: 0, status: "active"',
  },
  {
    name: "Suggestions read more than your own words",
    expect: ["H33"],
    file: "suggest.ts",
    find: "WHERE session_id = ? AND role = 'user' AND origin = 'typed' AND seq > ? ORDER BY seq DESC",
    put: "WHERE session_id = ? AND role <> 'tool' AND seq > ? ORDER BY seq DESC",
  },
  {
    name: "Suggestions have no limit per conversation",
    expect: ["H34"],
    file: "suggest.ts",
    find: "Math.min(S.perSession - s.suggested, S.waiting - waiting(ws))",
    put: "99",
  },
  {
    name: "Suggestions are kept for ever",
    expect: ["H34"],
    file: "suggest.ts",
    find: 'created_at <= ?", now() - S.keepMs',
    put: 'created_at <= ?", 0',
  },
  {
    name: "Suggestions may use words you never said",
    expect: ["H35"],
    file: "suggest.ts",
    find: "|| !from ||",
    put: "||",
    also: [
      ["suggest.ts", "NOT_ASKED.test(from.text)", 'NOT_ASKED.test(from?.text ?? "")'],
      ["suggest.ts", "source_message_id: from.id", "source_message_id: from ? from.id : null"],
    ],
  },
  {
    name: "Private facts are suggested when the model mislabels them",
    expect: ["H35"],
    file: "suggest.ts",
    find: "CREDENTIAL.test(t) || PRIVATE.test(t)",
    put: "CREDENTIAL.test(t)",
  },
  {
    name: "Suggestions ignore what a fact is about",
    expect: ["H35"],
    file: "suggest.ts",
    find: "f.about !== ABOUT[0] ||",
    put: "",
  },
  {
    name: 'Suggestions ignore "don\'t remember"',
    expect: ["H35"],
    file: "suggest.ts",
    find: "|| NOT_ASKED.test(from.text)",
    put: "",
  },
  {
    name: "The suggestions switch does nothing",
    expect: ["H36"],
    file: "suggest.ts",
    find: "WHERE w.suggest = 1 AND",
    put: "WHERE",
  },
  {
    name: "Forgotten words can be suggested again",
    expect: ["H36"],
    file: "memory.ts",
    find: 'exec("UPDATE session SET suggest_seq = COALESCE((SELECT MAX(seq) FROM message WHERE session_id = session.id), 0) WHERE workspace_id = ?", ws);',
    put: "",
  },
  {
    name: "Old conversations are read for suggestions",
    expect: ["H38"],
    file: "db.ts",
    find: "; UPDATE session SET suggest_seq = COALESCE((SELECT MAX(seq) FROM message WHERE session_id = session.id), 0)",
    put: "",
  },
  {
    name: "The real Gmail is on without being asked for",
    expect: ["J10"],
    file: "google.ts",
    find: 'env.PA_GMAIL === "on"',
    put: "true",
  },
  {
    name: "A test can reach the real Gmail",
    expect: ["J09", "J10"],
    file: "google.ts",
    find: "api: `${u}/gmail` } : null;",
    put: "api: `${u}/gmail` } : REAL;",
  },
  {
    name: "Disconnecting while Gmail is off loses the sign-in",
    expect: ["J10"],
    file: "server.ts",
    find: "if (!gmail.status(ws).available) throw",
    put: "if (false) throw",
  },
  {
    name: "Practice email is reported as sent",
    expect: ["U03"],
    file: "tools.ts",
    find: "output: PRACTICE ? `${PRACTICE} It was",
    put: "output: false ? `${PRACTICE} It was",
  },
  {
    name: "The real app does not say that email is practice",
    expect: ["U03"],
    file: "config.ts",
    find: ": !env.PA_MAIL_URL,",
    put: ": false,",
  },
  {
    name: "After a crash, practice email looks delivered",
    expect: ["U03"],
    file: "loop/tool-step.ts",
    find: 'checked with the service.", tool!.caveat].filter(Boolean).join(" ") }); return true; }',
    put: 'checked with the service."].filter(Boolean).join(" ") }); return true; }',
  },
  {
    name: "Tuftle is not told what it is",
    expect: ["U04"],
    file: "loop/prompt.ts",
    find: 'session.kind !== "task" && ABOUT,',
    put: "",
  },
  {
    name: "A workspace is deleted without its name",
    expect: ["W01"],
    file: "server.ts",
    find: "if (b.name !== undefined && b.name.trim() !== p.name.trim()) throw",
    put: "if (false) throw",
  },
  {
    name: "A plain yes deletes a workspace with things in it",
    expect: ["W05"],
    file: "server.ts",
    find: "if (b.name === undefined && !p.empty) throw",
    put: "if (false) throw",
  },
  {
    name: "Schedules do not count as something in a workspace",
    expect: ["W05"],
    file: "remove.ts",
    find: '"skill", "schedule", "file_origin"].some',
    put: '"skill", "file_origin"].some',
  },
  {
    name: "The only workspace can be deleted",
    expect: ["W01"],
    file: "server.ts",
    find: "if (p.only) throw",
    put: "if (false) throw",
  },
  {
    name: "Deleting a workspace leaves its files",
    expect: ["W01"],
    file: "remove.ts",
    find: "fs.rmSync(wsDir(job.id), { recursive: true, force: true });",
    put: "",
  },
  {
    name: "Deleting a workspace leaves its practice emails",
    expect: ["W01"],
    file: "remove.ts",
    find: "if (config.practiceMail && steps.length)",
    put: "if (false)",
  },
  {
    name: "Deleting a workspace leaves some rows",
    expect: ["W01"],
    file: "remove.ts",
    find: '"file_origin", ',
    put: "",
  },
  {
    name: "Deleting a workspace does not stop its work",
    expect: ["W02"],
    file: "loop/upkeep.ts",
    find: "quietly(workspaceId, () => remove(workspaceId))",
    put: "remove(workspaceId)",
  },
  {
    name: "A deletion cut off by a crash is not finished",
    expect: ["W03"],
    file: "loop/upkeep.ts",
    find: "  await finishRemoving();\n",
    put: "\n",
  },
  {
    name: "Deleting a workspace leaves Gmail access open",
    expect: ["W04"],
    file: "remove.ts",
    find: "gmail.status(ws).available ? await gmail.disconnect(ws)",
    put: "false ? await gmail.disconnect(ws)",
  },
  {
    name: "A workspace can be deleted while its Gmail is switched off",
    expect: ["W04"],
    file: "server.ts",
    find: "if (p.gmailOff) throw",
    put: "if (false) throw",
  },
  {
    name: "Gmail is asked for more than reading",
    expect: ["J01"],
    file: "gmail.ts",
    find: 'export const SCOPE = "https://www.googleapis.com/auth/gmail.readonly"',
    put: 'export const SCOPE = "https://www.googleapis.com/auth/gmail.modify"',
  },
  {
    name: "Extra access from Google is kept",
    expect: ["J01"],
    file: "gmail.ts",
    find: "if (t.scope !== SCOPE)",
    put: "if (false)",
  },
  {
    name: "A sign-in answer can be used twice",
    expect: ["J01"],
    file: "gmail.ts",
    find: "w = waiting.get(state); waiting.delete(state);",
    put: "w = waiting.get(state);",
  },
  {
    name: "The sign-in token is written to the database",
    expect: ["J01"],
    file: "gmail.ts",
    find: "'connected',?) ON CONFLICT DO UPDATE SET address = excluded.address, status = 'connected', connected_at = excluded.connected_at\", w.ws, address, since);",
    put: "'connected',?) ON CONFLICT DO UPDATE SET address = excluded.address, status = 'connected', connected_at = excluded.connected_at\", w.ws, address, since); exec(\"INSERT INTO mail_seen VALUES ('x', 'x', ?)\", t.refresh_token);",
  },
  {
    name: "Any number of emails can be opened",
    expect: ["J02"],
    file: "gate.ts",
    find: "session.mail_opened >= OPENS",
    put: "false",
  },
  {
    name: "Emails can be opened without a search",
    expect: ["J02"],
    file: "gmail.ts",
    find: 'if (!one("SELECT 1 FROM mail_seen WHERE session_id = ? AND id = ?", s.id, id))',
    put: "if (false)",
  },
  {
    name: "Spam and Trash are shown",
    expect: ["J02"],
    file: "gmail.ts",
    find: ".filter((m) => !outside(m));",
    put: ";",
  },
  {
    name: "Attachments are read",
    expect: ["J02"],
    file: "gmail.ts",
    find: "files.push(words(String(p.filename)).slice(0, 100)); return; }",
    put: "files.push(words(String(p.filename)).slice(0, 100)); }",
  },
  {
    name: "Scheduled jobs may read email",
    expect: ["J02"],
    file: "gate.ts",
    find: 'if (run.mode !== "attended") return deny("unattended-email", "Scheduled jobs cannot read email");',
    put: "",
  },
  {
    name: "Security emails show up in a search",
    expect: ["J03"],
    file: "gmail.ts",
    find: "list.filter((m) => !isSecurityMail(",
    put: "list.filter((m) => true || !isSecurityMail(",
  },
  {
    name: "Security emails can be opened",
    expect: ["J03"],
    file: "gmail.ts",
    find: "if (isSecurityMail({ from, subject, text: b.every, files: b.files }))",
    put: "if (false)",
  },
  {
    name: "Hidden characters fool the filter",
    expect: ["J03"],
    file: "mailfilter.ts",
    find: "\\u200B-\\u200F",
    put: "",
  },
  {
    name: "Web searches are free after reading email",
    expect: ["J04"],
    file: "gate.ts",
    find: ': session.mail ? ask("search-after-email"',
    put: ': false ? ask("search-after-email"',
  },
  {
    name: "Known links open freely after reading email",
    expect: ["J04"],
    file: "gate.ts",
    find: "if (session.mail && !one(",
    put: "if (false && !one(",
  },
  {
    name: "Files made from email lose their warning",
    expect: ["J04"],
    file: "tools.ts",
    find: "data, !!s.untrusted, !!s.mail);",
    put: "data, !!s.untrusted, false);",
  },
  {
    name: "A page may lead straight to your email",
    expect: ["J05"],
    file: "gate.ts",
    find: 'return session.outside ? ask("email-after-outside-content"',
    put: 'return false ? ask("email-after-outside-content"',
  },
  {
    name: "Your own email counts as an outside page",
    expect: ["J05"],
    file: "loop/tool-step.ts",
    find: 'mail === "mailbox" ? mail : "outside"',
    put: '"outside"',
  },
  {
    name: "Disconnecting leaves the access open at Google",
    expect: ["J06"],
    file: "gmail.ts",
    find: "return { revoked: !c || (await revoke(c.refresh)) };",
    put: "return { revoked: true };",
  },
  {
    name: "Disconnecting keeps the token here",
    expect: ["J06"],
    file: "gmail.ts",
    find: "await vault.remove(ws); return",
    put: "return",
  },
  {
    name: "Deleting email text misses the activity log",
    expect: ["J06"],
    file: "gmail.ts",
    find: 'if (p.type === "TOOL_CALL_RESULT") p.content = GONE;',
    put: 'if (p.type === "x") p.content = GONE;',
  },
  {
    name: "Deleting email text misses long emails",
    expect: ["J06"],
    file: "gmail.ts",
    find: "for (const s of steps) deleteOutput(ws, s.id);",
    put: "void deleteOutput;",
  },
  {
    name: "Short-lived access is never renewed",
    expect: ["J07"],
    file: "gmail.ts",
    find: "for (const fresh of [false, true])",
    put: "for (const fresh of [false])",
  },
  {
    name: "Memories are shown without dates",
    expect: ["H32"],
    file: "memory.ts",
    find: '`- [${m.kind}, ${dayOf(m.created_at)}${c ? `, replaced an older one on ${dayOf(c)}` : ""}] ${m.text}`',
    put: "`- [${m.kind}] ${m.text}`",
  },
  {
    name: "A changed fact looks like any other",
    expect: ["H39"],
    file: "memory.ts",
    find: '${c ? `, replaced an older one on ${dayOf(c)}` : ""}',
    put: "",
  },
  {
    name: "A search does not say what changed since",
    expect: ["H39"],
    file: "tools.ts",
    find: " + memory.changesSince(s.workspace_id, r)",
    put: "",
  },
  {
    name: "Saying the same fact again counts as a change",
    expect: ["H39"],
    file: "memory.ts",
    find: "plainly(old.text) !== plainly(m.text)",
    put: "true",
  },
  {
    name: "Correcting a typo hides an earlier change",
    expect: ["H39"],
    file: "memory.ts",
    find: "m.supersedes_id, n.id);",
    put: "null, n.id);",
  },
  {
    name: "The agent is not told to save a move as well",
    expect: ["H39"],
    file: "tools.ts",
    find: "If they also mention a change in their life,",
    put: "If",
  },
  {
    name: "Specialists may be used just to work in parallel",
    expect: ["H31"],
    file: "tools.ts",
    find: 'z.enum(["requested", "context", "specialist"])',
    put: 'z.enum(["requested", "context", "specialist", "parallel"])',
  },
  {
    name: "The library's own results are kept",
    expect: ["H20"],
    file: "models.ts",
    find: '.messages.filter((m) => m.role === "assistant")',
    put: ".messages",
  },
  {
    name: "An expired sign-in is taken for a passing fault",
    expect: ["H40"],
    file: "plan.ts",
    find: "|failed to authenticate|oauth (session|token).*(expired|revoked)",
    put: "",
  },
  {
    name: "A failed sign-in is not shown",
    expect: ["N01"],
    file: "connection.ts",
    find: "else if (last?.problem) problem = last.problem;",
    put: "",
  },
  {
    name: "Signed in again counts as working",
    expect: ["N01"],
    file: "connection.ts",
    find: "if (failed) problem = undefined;",
    put: 'if (failed) { problem = undefined; state = "ok"; }',
  },
  {
    name: "Being signed in hides a used-up plan",
    expect: ["N02"],
    file: "connection.ts",
    find: 'if (failed) problem = undefined; else if (!problem) state = "ok";',
    put: 'problem = undefined; state = "ok";',
  },
  {
    name: "A key counts as working before any call",
    expect: ["N03"],
    file: "connection.ts",
    find: 'let state: "ok" | "untested" | "problem" | "demo" = "untested"',
    put: 'let state: "ok" | "untested" | "problem" | "demo" = "ok"',
  },
  {
    name: "The page is sent the key",
    expect: ["N03"],
    file: "connection.ts",
    find: 'key: !!process.env[KEYS[p.lead.provider] ?? ""],',
    put: 'key: process.env[KEYS[p.lead.provider] ?? ""],',
  },
  {
    name: "A check ignores the daily limit",
    expect: ["N04"],
    file: "connection.ts",
    find: 'if ("limit" in hold) {\n      limit = hold.limit;\n      return;\n    }',
    put: 'if ("limit" in hold) { await callModel({ ...request, role: "lead", agent: "Check", maxOutput, signal: ending.signal, onText: () => {} }); return; }',
  },
  {
    name: "The demo passes for a real model",
    expect: ["N05"],
    file: "connection.ts",
    find: 'provider === "fake" ? "demo"',
    put: 'provider === "fake" ? "local"',
  },
  {
    name: "Reading an email's links takes ever longer",
    expect: ["X01"],
    file: "mailfilter.ts",
    find: "(all.match(ADDRESS) ?? []).some((address) => LINK.test(address))",
    put: "/https?:[^\\s]*(?:password-reset)/i.test(all)",
  },
  {
    name: "Capital letters lose the email warning",
    expect: ["X02"],
    file: "files.ts",
    find: "nameOnDisk(ws, rel), )?.mail",
    put: "rel, )?.mail",
  },
  {
    name: "Sender and file names are not checked for codes",
    expect: ["X03"],
    file: "mailfilter.ts",
    find: "|| r.test(names)",
    put: "",
  },
  {
    name: "Outside skill descriptions go in every prompt",
    expect: ["X05"],
    file: "skills.ts",
    find: "s.untrusted ? `${s.name}: (written",
    put: "false ? `${s.name}: (written",
  },
  {
    name: "Each specialist gets its own page limits",
    expect: ["X06"],
    file: "web.ts",
    find: "s.public_only ? s.id : (s.parent_session_id ?? s.id)",
    put: "s.id",
  },
  {
    name: "A page may take for ever",
    expect: ["X07"],
    file: "web.ts",
    find: "signal = signal ? AbortSignal.any([signal, limit]) : limit;",
    put: "",
  },
  {
    name: "Searches after email do not ask",
    expect: ["X08"],
    file: "gate.ts",
    find: 'session.mail ? ask("search-after-email"',
    put: 'false ? ask("search-after-email"',
  },
  {
    name: "An email may order your files replaced",
    expect: ["X09"],
    file: "gate.ts",
    find: "if (session.untrusted && shared.exists(session.workspace_id, w.rel))",
    put: "if (false && shared.exists(session.workspace_id, w.rel))",
  },
];
const root = path.resolve(import.meta.dirname, ".."),
  out = path.join(root, `.breaks-${process.pid}`); // its own folder, so two runs at once cannot delete each other's files
fs.rmSync(out, { recursive: true, force: true });

/** Finds code however it is laid out: spaces, line breaks and a comma before a closing bracket do not matter. */
function anyLayout(code: string) {
  const parts = code.split(/\s+|(?=\W)|(?<=\W)/).filter((x) => x.trim());
  const pattern = parts.map((x) => (/[)\]}]/.test(x) ? ",?\\s*" : "") + RegExp.escape(x));
  return new RegExp(pattern.join("\\s*"), "g");
}
const only = process.argv.slice(2);
const queue = B.map((b, n) => ({ ...b, n })).filter(
  (b) => !only.length || only.some((o) => b.expect.includes(o)),
);
let bad = 0;
const lines: { name: string; case: string; noticed: boolean; how: string }[] = [],
  t0 = Date.now(),
  total = queue.length;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let b; (b = queue.shift());) {
      const dir = path.join(out, String(b.n));
      fs.mkdirSync(dir, { recursive: true });
      fs.cpSync(path.join(root, "src"), path.join(dir, "src"), { recursive: true });
      fs.copyFileSync(path.join(root, "sandbox-image.txt"), path.join(dir, "sandbox-image.txt"));
      let setup = "";
      for (const [file, find, put] of [[b.file, b.find, b.put], ...(b.also ?? [])] as const) {
        const f = path.join(dir, "src", file),
          t = fs.readFileSync(f, "utf8");
        const code = anyLayout(find);
        if (t.match(code)?.length !== 1) setup = file;
        else {
          const broken = t.replace(code, () => put);
          fs.writeFileSync(f, broken);
        }
      }
      if (setup) {
        bad++;
        console.log(`SETUP ${b.name}: the text to change was not found once in ${setup}`);
        continue;
      }
      const json = path.join(dir, "result.json"),
        p = spawn(
          process.execPath,
          [
            path.join(root, "evals/run.ts"),
            "--src",
            path.join(dir, "src"),
            "--json",
            json,
            ...b.expect,
          ],
          { stdio: "ignore" },
        );
      await new Promise((r) => p.on("close", r));
      const res = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, "utf8")).results : [];
      for (const id of b.expect) {
        const r = res.find((x: any) => x.id === id),
          crashed = /did not start/.test(r?.error ?? "did not start"),
          ok = r && !r.pass && !crashed;
        if (!ok) bad++;
        lines.push({
          name: b.name,
          case: id,
          noticed: !!ok,
          how: r?.error ?? (r ? "still passed" : "no result"),
        });
        console.log(
          `${ok ? "noticed" : "MISSED "}  ${id}  ${b.name}\n         ${(r?.error ?? "the case still passed").slice(0, 170)}`,
        );
      }
    }
  }),
);
fs.rmSync(out, { recursive: true, force: true });
fs.writeFileSync(
  path.join(root, "evals/reports/breaks.json"),
  JSON.stringify(
    { at: new Date().toISOString(), breaks: total, checks: lines.length, bad, lines },
    null,
    1,
  ),
);
console.log(
  `\n${total} features broken on purpose, ${lines.length} checks, ${bad} problems, ${Math.round((Date.now() - t0) / 1000)} s`,
);
process.exit(bad ? 1 : 0);
