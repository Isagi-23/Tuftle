// What was done, step by step.
import { useState } from "react";
import { type Row, usePoll } from "../api.ts";
import { NAME } from "../mascots.ts";
import { Empty, NAMES, Title, show, usd, when } from "../parts.tsx";

export function Activity({ ws, open }: { ws: string; open: (s: string) => void }) {
  const [runs] = usePoll<Row[]>(`${ws}/runs`),
    [id, setId] = useState(""),
    [one] = usePoll<Row>(id ? `${ws}/runs/${id}` : null);
  return (
    <>
      <Title sub="Every run, what it did and what it cost.">Activity</Title>
      {runs?.length === 0 && <Empty mood="asleep">Nothing has run yet.</Empty>}
      {!!runs?.length && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Started</th>
                <th>Work</th>
                <th>Agent</th>
                <th>Status</th>
                <th>Calls</th>
                <th>Cost</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className={r.id === id ? "on" : ""}>
                  <td>{when(r.created_at)}</td>
                  <td>
                    <button className="link" onClick={() => open(r.session_id)}>
                      {r.title}
                    </button>
                  </td>
                  <td>{r.agent === "Lead" ? NAME : (r.agent ?? "Worker")}</td>
                  <td>
                    {r.status.replace("_", " ")}
                    {r.status_reason && ` (${r.status_reason.replace("_", " ")})`}
                  </td>
                  <td>{r.calls}</td>
                  <td>{usd(r.usd)}</td>
                  <td>
                    <button onClick={() => setId(r.id === id ? "" : r.id)}>
                      {r.id === id ? "Hide" : "Steps"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {one && (
        <>
          <h3>Steps</h3>
          {one.steps.map((s: Row) => (
            <details key={s.id} className="tool">
              <summary>
                <span className={`dot ${s.status}`} />
                {s.seq}.{" "}
                {s.kind === "model"
                  ? `Model reply, ${usd(JSON.parse(s.usage_json).nano / 1e9)}`
                  : (NAMES[s.tool] ?? s.tool)}{" "}
                <span className="soft">
                  {s.status}
                  {s.policy_json && `, rule: ${JSON.parse(s.policy_json).rule}`}
                </span>
              </summary>
              {s.input_json && <pre>{show(JSON.parse(s.input_json))}</pre>}
              {s.output_json && <pre>{show(JSON.parse(s.output_json))}</pre>}
              {s.usage_json && <pre>{show(JSON.parse(s.usage_json))}</pre>}
            </details>
          ))}
        </>
      )}
    </>
  );
}
