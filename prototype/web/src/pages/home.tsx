// The first screen, where a new conversation starts.
import { useRef, useState } from "react";
import { api, type Row } from "../api.ts";
import { Icon, Pal, Scene } from "../look.tsx";
import { NAME } from "../mascots.ts";
import { useAct } from "../parts.tsx";

const IDEAS = [
  "Remember that I like aisle seats",
  "What do you remember about me?",
  "Ask two specialists to compare ",
  "Read this page and sum it up: ",
];

/** The first screen. Nothing is created until you send something. */
export function Home({
  ws,
  open,
  sessions,
}: {
  ws: string;
  open: (s: string) => void;
  sessions: Row[];
}) {
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    { act, error } = useAct(),
    box = useRef<HTMLTextAreaElement>(null),
    h = new Date().getHours(),
    waiting = sessions.filter((s) => s.run === "waiting_approval").length;
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    await act(async () => {
      const { id } = await api("POST", `${ws}/sessions`);
      await api("POST", `${ws}/sessions/${id}/messages`, {
        clientMessageId: crypto.randomUUID(),
        text: t,
      });
      open(id);
    });
    setBusy(false);
  };
  return (
    <>
      <section className="hero">
        <Scene />
        <h1>
          {waiting
            ? `${waiting} ${waiting === 1 ? "thing needs" : "things need"} your answer`
            : `${h < 5 ? "Still up?" : h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."} What should we do?`}
        </h1>
        <Pal size="l" mood={waiting ? "asking" : busy ? "thinking" : "ready"} />
      </section>
      <section className="begin">
        {error}
        <form
          className="write"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            ref={box}
            aria-label="Message"
            rows={1}
            value={text}
            placeholder={`Ask ${NAME} for something`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button className="main" disabled={!text.trim() || busy}>
            <Icon name="Send" /> Send
          </button>
        </form>
        <div className="row ideas">
          {IDEAS.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setText(i);
                box.current?.focus();
              }}
            >
              {i.replace(/[: ]+$/, "…")}
            </button>
          ))}
        </div>
        {sessions.length > 0 && (
          <div className="recent">
            <h3>Recent</h3>
            {sessions.slice(0, 8).map((s) => (
              <button key={s.id} onClick={() => open(s.id)}>
                <span>{s.title}</span>
                {s.run === "waiting_approval" && <small className="error">needs you</small>}
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
