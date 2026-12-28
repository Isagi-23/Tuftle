// The menu, and which page is open.
import { useState } from "react";
import { skillsWaiting, type Row, usePoll } from "./api.ts";
import { AppIcon, Icon, LookPage, Pal } from "./look.tsx";
import { NAME } from "./mascots.ts";
import { Activity } from "./pages/activity.tsx";
import { Approvals } from "./pages/approvals.tsx";
import { Chat } from "./pages/chat.tsx";
import { Connections } from "./pages/connections.tsx";
import { Files } from "./pages/files.tsx";
import { Home } from "./pages/home.tsx";
import { Memory } from "./pages/memory.tsx";
import { ModelLine } from "./pages/model.tsx";
import { Schedules } from "./pages/schedules.tsx";
import { Skills } from "./pages/skills.tsx";
import { Spaces } from "./pages/workspaces.tsx";
import { plain } from "./parts.tsx";

const TABS = [
  "Chat",
  "Activity",
  "Approvals",
  "Memory",
  "Skills",
  "Schedules",
  "Files",
  "Connections",
  "Look",
] as const;

export function App() {
  const [spaces, reloadSpaces, error] = usePoll<Row[]>("workspaces", 10_000),
    [chosen, setWs] = useState(""),
    ws = (spaces?.some((s) => s.id === chosen) ? chosen : spaces?.[0]?.id) as string | undefined,
    [managing, setManaging] = useState(false),
    [said, setSaid] = useState(""),
    [tab, setTab] = useState<(typeof TABS)[number]>("Chat"),
    [id, setId] = useState("");
  const [sessions, reload] = usePoll<Row[]>(ws ? `${ws}/sessions` : null),
    [waiting] = usePoll<Row[]>(ws ? `${ws}/approvals` : null),
    [mem] = usePoll<Row>(ws ? `${ws}/memory-settings` : null),
    [recipes] = usePoll<Row[]>(ws ? `${ws}/skills` : null),
    [model, reloadModel] = usePoll<Row>(ws ? `${ws}/model` : null, 4000),
    newSkills = skillsWaiting(recipes ?? []),
    n = waiting?.filter((a) => a.status === "pending").length ?? 0,
    open = (s: string) => {
      setId(s);
      setTab("Chat");
      setManaging(false);
      setSaid("");
      reload();
    },
    mine = sessions?.filter((s) => s.kind !== "task") ?? [],
    home = tab === "Chat" && !id && !managing;
  if (error && !spaces)
    return (
      <main className="alone">
        <Pal mood="stuck" size="l" />
        <h1>{NAME}</h1>
        <p>{error}</p>
      </main>
    );
  if (!ws) return null;
  const fresh = () => {
    setId("");
    setTab("Chat");
    setManaging(false);
    setSaid("");
  };
  return (
    <div className="app">
      <nav>
        <div className="bar">
          <div className="brand">
            <AppIcon />
            <b>{NAME}</b>
          </div>
          <div className="switch">
            <select
              aria-label="Workspace"
              value={ws}
              onChange={(e) => {
                setSaid("");
                setManaging(false);
                setWs(e.target.value);
                setId("");
              }}
            >
              {spaces!.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              aria-label="Manage workspaces"
              aria-current={managing}
              onClick={() => {
                setSaid("");
                setManaging(true);
              }}
            >
              <Icon name="Manage" />
              <span>Manage</span>
            </button>
          </div>
          <button className="main fresh" onClick={fresh}>
            <Icon name="Plus" /> New chat
          </button>
        </div>
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t}
              aria-current={t === tab && !managing}
              onClick={() => {
                if (t === "Chat" && tab === "Chat") setId("");
                setTab(t);
                setManaging(false);
                setSaid("");
              }}
            >
              <Icon name={t} />
              {t}
              {t === "Approvals" && n > 0 && <span className="badge">{n}</span>}
              {t === "Memory" && mem?.waiting > 0 && <span className="badge">{mem!.waiting}</span>}
              {t === "Skills" && newSkills.n > 0 && <span className="badge">{newSkills.n}</span>}
            </button>
          ))}
        </div>
        <div className="sessions">
          {mine.map((s) => (
            <button
              key={s.id}
              aria-current={s.id === id && tab === "Chat"}
              onClick={() => open(s.id)}
            >
              <span>{s.title}</span>
              {s.run && !["completed", "cancelled"].includes(s.run) && (
                <small className={s.run === "waiting_approval" ? "asks" : ""}>
                  {s.run === "waiting_approval" ? "needs you" : s.run.replace("_", " ")}
                </small>
              )}
            </button>
          ))}
        </div>
        <ModelLine
          m={model}
          go={() => {
            setTab("Connections");
            setManaging(false);
            setSaid("");
          }}
        />
      </nav>
      <main key={managing ? "spaces" : ws + tab} className={home ? "home" : ""}>
        {said && (
          <p role="status" className="told">
            {said}
          </p>
        )}
        {managing ? (
          <Spaces
            spaces={spaces!}
            ws={ws}
            open={(w) => {
              setWs(w);
              fresh();
            }}
            made={(w) => {
              setWs(w);
              reloadSpaces();
              fresh();
            }}
            gone={(w, t) => {
              if (w === ws) {
                const next = spaces!.find((s) => s.id !== w)!;
                setWs(next.id);
                setId("");
                t += ` “${plain(next.name)}” is open now.`;
              }
              reloadSpaces();
              setSaid(t);
            }}
          />
        ) : tab === "Chat" ? (
          id ? (
            <Chat key={id} ws={ws} id={id} open={open} />
          ) : (
            <Home ws={ws} open={open} sessions={mine} />
          )
        ) : tab === "Activity" ? (
          <Activity ws={ws} open={open} />
        ) : tab === "Approvals" ? (
          <Approvals ws={ws} memories={mem?.waiting ?? 0} skills={newSkills.says} go={setTab} />
        ) : tab === "Memory" ? (
          <Memory ws={ws} />
        ) : tab === "Skills" ? (
          <Skills ws={ws} />
        ) : tab === "Schedules" ? (
          <Schedules ws={ws} />
        ) : tab === "Files" ? (
          <Files ws={ws} />
        ) : tab === "Connections" ? (
          <Connections ws={ws} model={model} reloadModel={reloadModel} />
        ) : (
          <LookPage />
        )}
      </main>
    </div>
  );
}
