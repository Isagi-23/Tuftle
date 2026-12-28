// Actions waiting for your yes.
import { useState } from "react";
import { api, memoriesWaiting, type Row, usePoll } from "../api.ts";
import { Pal, tintOf } from "../look.tsx";
import { NAME } from "../mascots.ts";
import { Empty, Title, plain, show, useAct, when } from "../parts.tsx";

export function Approval({ a, ws, done }: { a: Row; ws: string; done: () => void }) {
  const { act, error } = useAct(),
    args = Object.entries(a.args as Row).filter(([, v]) => !(Array.isArray(v) && !v.length)),
    long = args.some(([, v]) => show(v).length > 600),
    [open, setOpen] = useState(!long),
    [busy, setBusy] = useState(false);
  const decide = async (decision: string) => {
    setBusy(true);
    await act(() => api("POST", `${ws}/approvals/${a.id}`, { decision, hash: a.hash }));
    setBusy(false);
    done();
  };
  return (
    <section className="card approval" aria-label="Approval request">
      <div className="slip">
        <Pal mood="asking" size="s" tint={a.lead ? tintOf(a.agent) : 0} />
        <div>
          <h3>
            {a.agent === "Lead" ? NAME : a.agent} wants to: {a.action.toLowerCase()}
          </h3>
          {a.lead && <p className="soft">Working for {a.lead === "Lead" ? NAME : a.lead}</p>}
        </div>
      </div>
      <dl>
        <dt>Target</dt>
        <dd>
          {a.targets.map((t: string) => (
            <code key={t}>{plain(t)}</code>
          ))}
        </dd>
        {args.map(([k, v]) => (
          <div key={k} className="pair">
            <dt>{k}</dt>
            <dd>
              <pre>
                {open ? show(v) : show(v).slice(0, 600) + (show(v).length > 600 ? " …" : "")}
              </pre>
            </dd>
          </div>
        ))}
        {a.files?.length > 0 && (
          <>
            <dt>Attached, as copied now</dt>
            <dd>
              {a.files.map((f: Row) => (
                <code key={f.path}>{plain(f.path)}</code>
              ))}
            </dd>
          </>
        )}
        <dt>What happens</dt>
        <dd>{plain(a.consequence)}</dd>
        <dt>Why you are asked</dt>
        <dd>
          {a.why}
          {a.afterOutsideContent &&
            ". This conversation has read outside content, so check it is what you wanted"}
        </dd>
      </dl>
      {!open && <button onClick={() => setOpen(true)}>Show everything before deciding</button>}
      {error}
      <div className="row">
        <button disabled={busy} onClick={() => decide("deny")}>
          Deny
        </button>
        <button className="main" disabled={busy || !open} onClick={() => decide("approve")}>
          Approve this once
        </button>
        <span className="soft">Expires {when(a.expiresAt)}</span>
      </div>
    </section>
  );
}

export function Approvals({
  ws,
  memories,
  skills,
  go,
}: {
  ws: string;
  memories: number;
  skills: string;
  go: (tab: "Memory" | "Skills") => void;
}) {
  const [list, reload] = usePoll<Row[]>(`${ws}/approvals`),
    wait = list?.filter((a) => a.status === "pending"),
    old = list?.filter((a) => a.status !== "pending");
  return (
    <>
      <Title sub="Emails, deletions and other risky steps wait here for your yes.">Approvals</Title>
      {memories > 0 && (
        <section className="card">
          <p>{memoriesWaiting(memories)}</p>
          <div className="row">
            <button onClick={() => go("Memory")}>Go to Memory</button>
          </div>
        </section>
      )}
      {skills && (
        <section className="card">
          <p>{skills}</p>
          <div className="row">
            <button onClick={() => go("Skills")}>Go to Skills</button>
          </div>
        </section>
      )}
      {wait?.length === 0 && (
        <Empty>
          {memories || skills ? "No actions are waiting for you." : "Nothing is waiting for you."}
        </Empty>
      )}
      {wait?.map((a) => (
        <Approval key={a.id} a={a} ws={ws} done={reload} />
      ))}
      {!!old?.length && (
        <>
          <h3>Earlier</h3>
          <div className="scroll">
            <table>
              <tbody>
                {old.map((a) => (
                  <tr key={a.id}>
                    <td>{when(a.createdAt)}</td>
                    <td>{a.action}</td>
                    <td>{plain(a.targets.join(", "))}</td>
                    <td>{a.status === "consumed" ? "approved and used" : a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
