// Jobs that run by themselves.
import { useState } from "react";
import { api, type Row, usePoll } from "../api.ts";
import { Title, useAct, when } from "../parts.tsx";

export function Schedules({ ws }: { ws: string }) {
  const [list, reload] = usePoll<Row[]>(`${ws}/schedules`),
    { act, error } = useAct(),
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
    start = { title: "", task: "", time: "07:00", days: "*", watch: "" },
    [f, setF] = useState(start),
    set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const add = async () => {
    const [h, m] = f.time.split(":").map(Number);
    if (
      await act(() =>
        api("POST", `${ws}/schedules`, {
          title: f.title,
          task: f.task,
          cron: `${m} ${h} * * ${f.days}`,
          timeZone: zone,
          onlyIfChanged: f.watch
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
        }),
      )
    ) {
      setF(start);
      reload();
    }
  };
  return (
    <>
      <Title sub="Jobs that run by themselves while this computer is on.">Schedules</Title>
      {error}
      {list?.map((s) => (
        <section key={s.id} className="card">
          <h3>{s.title}</h3>
          <p>{s.task}</p>
          <p className="soft">
            {s.enabled ? `Next: ${when(s.next_run_at)}` : "Paused"} ({s.time_zone})
          </p>
          {s.history.length > 0 && (
            <ul>
              {s.history.map((h: Row) => (
                <li key={h.scheduled_for}>
                  {when(h.scheduled_for)}: {h.outcome}
                </li>
              ))}
            </ul>
          )}
          <button
            onClick={() => act(() => api("POST", `${ws}/schedules/${s.id}/toggle`)).then(reload)}
          >
            {s.enabled ? "Pause" : "Turn on"}
          </button>
        </section>
      ))}
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <h3>New schedule</h3>
        <label>
          Name
          <input required value={f.title} onChange={set("title")} />
        </label>
        <label>
          What to do
          <textarea required rows={3} value={f.task} onChange={set("task")} />
        </label>
        <div className="row">
          <label>
            Time
            <input type="time" required value={f.time} onChange={set("time")} />
          </label>
          <label>
            Days
            <select value={f.days} onChange={set("days")}>
              <option value="*">Every day</option>
              <option value="1-5">Weekdays</option>
              <option value="1">Mondays</option>
            </select>
          </label>
        </div>
        <label>
          Run only if these files changed (optional)
          <input placeholder="files/topics.txt" value={f.watch} onChange={set("watch")} />
        </label>
        <p className="soft">
          Addresses in the task are opened without asking. The computer must be on.
        </p>
        <button className="main">Create</button>
      </form>
    </>
  );
}
