// One conversation: messages, actions, questions and the message box.
import { useEffect, useRef, useState } from "react";
import { Reader, api, empty, type Item, type Row, type View, usePoll } from "../api.ts";
import { Icon, Pal, tintOf } from "../look.tsx";
import { NAME } from "../mascots.ts";
import { moodOf, moodOfStatus } from "../mood.ts";
import { NAMES, plain, show, useAct } from "../parts.tsx";
import { Approval } from "./approvals.tsx";

function useSession(ws: string, id: string): View {
  const [view, set] = useState<View>(empty);
  useEffect(() => {
    let es: EventSource,
      dead = false,
      timer = 0;
    const r = new Reader();
    set(empty);
    const open = () => {
      es = new EventSource(`/api/${ws}/sessions/${id}/events?after=${r.view.seq}`);
      es.onmessage = (m) => {
        if (r.take(Number(m.lastEventId), JSON.parse(m.data)) === "restart") {
          es.close();
          open();
        } else set(r.view);
      };
      es.addEventListener("live", (m) => {
        r.view = { ...r.view, live: JSON.parse((m as MessageEvent).data)?.text ?? "" };
        set(r.view);
      });
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED && !dead) timer = window.setTimeout(open, 1500);
      };
    };
    open();
    return () => {
      dead = true;
      clearTimeout(timer);
      es.close();
    };
  }, [ws, id]);
  return view;
}

const Tool = ({ i }: { i: Item }) => (
  <details className="tool">
    <summary>
      <span className={`dot ${i.status}`} />
      {NAMES[i.text] ?? i.text}
      {i.status === "working" && " …"}
      {i.status === "failed" && <span className="error"> not done</span>}
    </summary>
    <pre>{plain(i.detail ?? "")}</pre>
    {i.result !== undefined && <pre>{plain(i.result)}</pre>}
  </details>
);

export function Chat({ ws, id, open }: { ws: string; id: string; open: (s: string) => void }) {
  const v = useSession(ws, id),
    [info, reload] = usePoll<Row>(`${ws}/sessions/${id}`, 1500),
    [text, setText] = useState(""),
    { act, error } = useAct(),
    end = useRef<HTMLDivElement>(null);
  useEffect(reload, [v.seq, reload]);
  const cards = (info?.approvals.length ?? 0) + (info?.uncertain.length ?? 0);
  useEffect(() => {
    // a request that is taller than the space starts at its first line, which says who wants to do what
    const log = end.current?.parentElement,
      slip = log?.querySelector<HTMLElement>(".approval");
    if (slip && slip.offsetHeight > log!.clientHeight - 20) slip.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [v.seq, v.live, cards]);
  const s = info?.session,
    run = info?.run,
    closed = s?.status === "closed",
    task = s?.kind === "task",
    go = (p: string, b?: unknown) => act(() => api("POST", `${ws}/${p}`, b)).then(reload);
  const send = async () => {
    const t = text.trim();
    if (
      t &&
      (await act(() =>
        api("POST", `${ws}/sessions/${id}/messages`, {
          clientMessageId: crypto.randomUUID(),
          text: t,
        }),
      ))
    ) {
      setText("");
      reload();
    }
  };
  const busy = !!run,
    was = useRef(false),
    [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!info) return;
    const ended = was.current && !busy;
    was.current = busy;
    setFresh(ended);
    if (ended) {
      const t = setTimeout(() => setFresh(false), 5000);
      return () => clearTimeout(t);
    }
  }, [busy, !!info]); // the happy face lasts five seconds
  const mood = moodOf(v, info, fresh),
    doing = v.items.findLast((i) => i.kind === "tool" && i.status === "working"),
    says =
      mood === "thinking"
        ? `${NAME} is thinking`
        : mood === "working" && doing && v.status === "Working"
          ? `${NAME}: ${(NAMES[doing.text] ?? doing.text).toLowerCase()}`
          : v.status || (closed ? "Closed" : fresh ? "Finished" : "Ready");
  return (
    <div className="chat">
      <header>
        <h2>{s?.title ?? "…"}</h2>
        <div className="row">
          {s?.parent && (
            <button onClick={() => open(s.parent)}>
              <Icon name="Back" /> Back to the lead
            </button>
          )}
          {run?.status === "running" && !task && (
            <button onClick={() => go(`runs/${run.id}/pause`)}>Pause</button>
          )}
          {run?.status === "paused" && (
            <button onClick={() => go(`runs/${run.id}/resume`)}>
              {run.status_reason === "budget" ? "Allow $2 more" : "Continue"}
            </button>
          )}
          {run && <button onClick={() => go(`runs/${run.id}/stop`)}>Stop</button>}
          {!run && !task && s && (
            <button onClick={() => go(`sessions/${id}/${closed ? "reopen" : "close"}`)}>
              {closed ? "Reopen" : "Close"}
            </button>
          )}
        </div>
      </header>
      <div className="log" role="log">
        {v.items.map((i) =>
          i.kind === "tool" ? (
            <Tool key={i.key} i={i} />
          ) : i.kind === "child" ? (
            <button key={i.key} className="child" onClick={() => open(i.session!)}>
              <Pal size="s" mood={moodOfStatus(i.status)} tint={tintOf(i.text)} />
              <span>
                <b>{i.text}</b> {i.detail}
                <br />
                <span className="soft">{i.status?.replace("_", " ")}</span>
              </span>
            </button>
          ) : (
            <div key={i.key} className={`${i.kind} ${i.status ?? ""}`}>
              {i.kind === "user" || i.kind === "note" ? i.text : plain(i.text)}
            </div>
          ),
        )}
        {v.live && <div className="agent typing">{plain(v.live)}</div>}
        {info?.approvals.map((a: Row) => (
          <Approval key={a.id} a={a} ws={ws} done={reload} />
        ))}
        {info?.uncertain.map((u: Row) => (
          <section key={u.id} className="card approval">
            <div className="slip">
              <Pal mood="asking" size="s" />
              <h3>Did this happen?</h3>
            </div>
            <p>
              The connection was lost during “{NAMES[u.tool] ?? u.tool}”, so I cannot tell. Please
              check, then answer.
            </p>
            <pre>{show(JSON.parse(u.input_json))}</pre>
            <div className="row">
              <button onClick={() => go(`steps/${u.id}/resolve`, { happened: false })}>
                No, it did not
              </button>
              <button onClick={() => go(`steps/${u.id}/resolve`, { happened: true })}>
                Yes, it did
              </button>
            </div>
          </section>
        ))}
        <div ref={end} />
      </div>
      {error}
      <div>
        <div className="perch">
          <Pal mood={mood} />
          <p role="status">
            {says}
            {run && (
              <small>
                {run.calls} of {run.call_limit} model calls
              </small>
            )}
          </p>
        </div>
        {!task && !closed && (
          <form
            className="write"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              aria-label="Message"
              rows={1}
              value={text}
              placeholder={
                run?.status === "waiting_approval"
                  ? "Decide on the request above first; new messages are read after that"
                  : `Message ${NAME}`
              }
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button className="main" disabled={!text.trim()}>
              <Icon name="Send" /> Send
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
