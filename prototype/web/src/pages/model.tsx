// The AI model in use: a line in the menu, and a card on the Connections page.
import { useState } from "react";
import { api, modelLine, modelNews, modelWays, type Row } from "../api.ts";
import { useAct, when } from "../parts.tsx";

const MARK: Record<string, string> = { ok: "●", untested: "○", demo: "○", problem: "▲" };
const Mark = ({ state }: { state: string }) => (
  <span className={`mark ${state}`} aria-hidden="true">
    {MARK[state]}
  </span>
);

/** On every page. Opens Connections. */
export const ModelLine = ({ m, go }: { m: Row | undefined; go: () => void }) =>
  m ? (
    <button className="model" onClick={go}>
      <Mark state={m.state} />
      <span>{modelLine(m)}</span>
      {m.state === "problem" && <u>Fix</u>}
    </button>
  ) : (
    <div className="model" />
  );

export function ModelCard({
  ws,
  m,
  reload,
}: {
  ws: string;
  m: Row | undefined;
  reload: () => void;
}) {
  const { act, error } = useAct(),
    [busy, setBusy] = useState(false);
  if (!m) return null;
  const news = modelNews(m);
  return (
    <section className={`card stack ${m.state === "problem" ? "pending" : ""}`}>
      <h3>AI model</h3>
      <p role="status">
        <Mark state={m.state} /> <b>{modelLine(m)}</b>
      </p>
      <p>{news.says}</p>
      {news.run && <pre className="command">{news.run}</pre>}
      {m.tested && <p className="soft">Last call that worked: {when(m.tested)}</p>}
      {error}
      {m.how !== "demo" && m.problem !== "setup" && m.problem !== "nokey" && (
        <div className="row">
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await act(() => api("POST", `${ws}/model/check`));
              setBusy(false);
              reload();
            }}
          >
            {busy ? "Checking…" : "Check now"}
          </button>
          <span className="soft">
            Makes one tiny real call.{" "}
            {m.how === "plan"
              ? "It uses a little of your plan's allowance."
              : m.how === "key"
                ? "It costs about a cent or less."
                : ""}
          </span>
        </div>
      )}
      <details>
        <summary>Providers, and how to switch</summary>
        <ul className="ways">
          {modelWays(m).map((w) => (
            <li key={w.profile}>
              <b>{w.name}</b> {w.model} <span className="soft">{w.status}</span>
            </li>
          ))}
        </ul>
        <p>
          To switch, change <code>"profile"</code> in <code>models.json</code> to{" "}
          {m.providers.map((p: Row, i: number) => (
            <span key={p.profile}>
              {i > 0 && (i === m.providers.length - 1 ? " or " : ", ")}
              <code>{p.profile}</code>
            </span>
          ))}
          , then restart Tuftle. Keys go in the <code>.env</code> file in the app's folder. This
          page never shows or asks for a key.
        </p>
      </details>
    </section>
  );
}
