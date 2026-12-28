// What your agents remember: approve, correct, forget.
import { useState } from "react";
import { api, memoryFrom, type Row, usePoll } from "../api.ts";
import { Empty, Title, plain, useAct, when } from "../parts.tsx";

export function Memory({ ws }: { ws: string }) {
  const [set, reloadSet] = usePoll<Row>(`${ws}/memory-settings`),
    [q, setQ] = useState(""),
    [list, reload] = usePoll<Row[]>(`${ws}/memories${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    { act, error } = useAct(),
    [edit, setEdit] = useState<Row | null>(null),
    [gone, setGone] = useState<Row | null>(null),
    [receipt, setReceipt] = useState<Row | null>(null);
  const go = (p: string, b?: unknown) =>
    act(() => api("POST", `${ws}/memories/${p}`, b)).then((ok) => {
      reload();
      reloadSet();
      return ok;
    });
  return (
    <>
      <Title sub="What your agents know about you. Correct or remove anything.">Memory</Title>
      <input
        aria-label="Search memory"
        placeholder="Search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {set && (
        <label className="soft">
          <input
            type="checkbox"
            checked={set.suggest}
            onChange={() =>
              act(() => api("POST", `${ws}/memory-settings`, { suggest: !set.suggest })).then(
                reloadSet,
              )
            }
          />{" "}
          Suggest memories from what I say. Nothing is used until I save it.
        </label>
      )}
      {error}
      {list?.length === 0 && (
        <Empty>
          {q
            ? "Nothing found."
            : "Nothing is remembered yet. Say “Remember that …” in a conversation."}
        </Empty>
      )}
      {receipt && (
        <section className="card">
          <h3>Forgotten</h3>
          <p>
            Removed:{" "}
            {Object.entries(receipt.removed)
              .map(([k, n]) => `${n} ${k}`)
              .join(", ")}
          </p>
          {receipt.remains.length > 0 && <p>Still mentioned in: {receipt.remains.join(", ")}</p>}
          <ul>
            {receipt.notes.map((n: string) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <div className="row">
            <button onClick={() => setReceipt(null)}>Close</button>
          </div>
        </section>
      )}
      {gone && (
        <section className="card">
          <h3>Forget “{gone.text}”?</h3>
          <p>
            These words will be blanked out everywhere in this workspace. Untick any that are too
            common.
          </p>
          <div className="row">
            {gone.terms.map((t: Row, n: number) => (
              <label key={t.w}>
                <input
                  type="checkbox"
                  checked={t.on}
                  onChange={() =>
                    setGone({
                      ...gone,
                      terms: gone.terms.map((x: Row, m: number) =>
                        m === n ? { ...x, on: !x.on } : x,
                      ),
                    })
                  }
                />{" "}
                {t.w}
              </label>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={gone.redact}
              onChange={() => setGone({ ...gone, redact: !gone.redact })}
            />{" "}
            Also blank them in {gone.messages.length} message{gone.messages.length === 1 ? "" : "s"}
          </label>
          <p className="soft">
            This cannot be undone. Running work in this workspace pauses for a moment.
          </p>
          <div className="row">
            <button onClick={() => setGone(null)}>Keep it</button>
            <button
              className="danger"
              onClick={() =>
                act(async () => {
                  setReceipt(
                    await api("POST", `${ws}/memories/${gone.id}/forget`, {
                      terms: gone.terms.filter((t: Row) => t.on).map((t: Row) => t.w),
                      redactMessages: gone.redact,
                    }),
                  );
                  setGone(null);
                  reload();
                })
              }
            >
              Forget
            </button>
          </div>
        </section>
      )}
      {list?.map((m) => (
        <section key={m.id} className={`card ${m.status}`}>
          {edit?.id === m.id ? (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void go(`${m.id}/${m.status === "pending" ? "approve" : "correct"}`, {
                  text: edit!.text,
                }).then((ok) => ok && setEdit(null));
              }}
            >
              <input
                aria-label="Corrected text"
                value={edit!.text}
                onChange={(e) => setEdit({ ...edit, text: e.target.value })}
              />
              <button className="main">Save</button>
              <button type="button" onClick={() => setEdit(null)}>
                Cancel
              </button>
            </form>
          ) : (
            <p>{plain(m.text)}</p>
          )}
          {m.quote && <p>You said: “{plain(m.quote)}”</p>}
          {m.replaces && <p>Replaces: {plain(m.replaces)}</p>}
          <p className="soft">
            {m.kind}, {memoryFrom(m)}, {when(m.createdAt)}
            {m.status === "superseded" && ", replaced by a newer fact"}
            {m.status === "pending" &&
              (m.quote ? ", not used until you save it" : ", not used until you approve it")}
          </p>
          <div className="row">
            {m.status === "pending" ? (
              edit?.id !== m.id && (
                <>
                  <button onClick={() => go(`${m.id}/reject`)}>
                    {m.quote ? "No thanks" : "Reject"}
                  </button>
                  <button onClick={() => setEdit({ id: m.id, text: m.text })}>Edit</button>
                  <button className="main" onClick={() => go(`${m.id}/approve`)}>
                    {m.quote ? "Save" : "Approve"}
                  </button>
                </>
              )
            ) : (
              <>
                {m.status === "active" && (
                  <button onClick={() => setEdit({ id: m.id, text: m.text })}>Correct</button>
                )}
                <button
                  onClick={() =>
                    act(async () => {
                      const p = await api("GET", `${ws}/memories/${m.id}/forget`);
                      setGone({
                        ...p,
                        id: m.id,
                        redact: true,
                        terms: p.terms.map((w: string) => ({ w, on: true })),
                      });
                    })
                  }
                >
                  Forget
                </button>
              </>
            )}
          </div>
        </section>
      ))}
    </>
  );
}
