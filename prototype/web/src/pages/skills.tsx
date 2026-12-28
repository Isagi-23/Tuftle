// Recipes it may follow, once you approve them.
import { api, type Row, usePoll } from "../api.ts";
import { Empty, Title, plain, useAct } from "../parts.tsx";

export function Skills({ ws }: { ws: string }) {
  const [list, reload] = usePoll<Row[]>(`${ws}/skills`),
    { act, error } = useAct(),
    go = (p: string) => act(() => api("POST", `${ws}/skills/${p}`)).then(reload);
  return (
    <>
      <Title sub="Recipes it may follow. Only the ones you approve are used.">Skills</Title>
      {error}
      {list?.length === 0 && (
        <Empty>No skills yet. After a good result, say “Save that as a skill”.</Empty>
      )}
      {list?.map((s) => (
        <section key={s.id} className="card">
          <h3>
            {s.name}{" "}
            <span className="soft">
              version {s.version}, {s.status}
            </span>
          </h3>
          <p>{plain(s.description)}</p>
          <details open={s.status === "proposed"}>
            <summary>Instructions</summary>
            <pre>{plain(s.body)}</pre>
          </details>
          {!!s.untrusted && (
            <p className="error">Written after reading outside content. Read it carefully.</p>
          )}
          {s.status === "proposed" && (
            <div className="row">
              <button onClick={() => go(`${s.id}/reject`)}>Reject</button>
              <button className="main" onClick={() => go(`${s.id}/approve`)}>
                Approve
              </button>
            </div>
          )}
        </section>
      ))}
    </>
  );
}
