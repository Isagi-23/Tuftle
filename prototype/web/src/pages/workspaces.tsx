// Making, opening and deleting workspaces.
import { useState } from "react";
import { api, type Row, usePoll } from "../api.ts";
import { Title, plain, useAct } from "../parts.tsx";

export const some = (n: number, one: string, many = one + "s") =>
  n ? [`${n} ${n === 1 ? one : many}`] : [];

/** One workspace: what is in it, and the way to open or delete it. */
function Space({
  w,
  here,
  only,
  open,
  gone,
}: {
  w: Row;
  here: boolean;
  only: boolean;
  open: () => void;
  gone: (said: string) => void;
}) {
  const [p] = usePoll<Row>(`${w.id}/removal`),
    { act, error } = useAct(),
    [asking, setAsking] = useState(false),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    title = plain(w.name);
  const list = p
      ? [
          ...some(p.chats, "chat"),
          ...some(p.memories, "memory", "memories"),
          ...some(p.files, "shared file"),
          ...some(p.skills, "skill"),
          ...some(p.schedules, "active schedule"),
        ]
      : [],
    quick = !!p?.empty;
  const go = async () => {
    setBusy(true);
    await act(async () => {
      const r = await api("POST", `${w.id}/delete`, quick ? {} : { name });
      gone(
        `“${title}” is deleted.${r.revoked ? "" : " Google could not be reached, so also remove Tuftle at myaccount.google.com/linkedapps."}${r.cleared ? "" : " Some files could not be deleted yet. Tuftle tries again at the next start."}`,
      );
    });
    setBusy(false);
  };
  return (
    <section className="card" aria-label={title}>
      <div className="space">
        <div>
          <h3>
            {title}
            {here && <span className="soft"> open now</span>}
          </h3>
          <p className="soft">
            {!p
              ? "…"
              : quick
                ? "Empty"
                : [...list, ...(p.gmail ? [`Gmail for ${plain(p.gmail)}`] : [])].join(", ") ||
                  "Only activity history"}
          </p>
        </div>
        {!asking && (
          <div className="row">
            {!here && <button onClick={open}>Open</button>}
            <button
              className="danger"
              disabled={!p || only}
              onClick={() => {
                setName("");
                setAsking(true);
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
      {only && (
        <p className="soft">
          This is your only workspace, so it cannot be deleted. Create another one first.
        </p>
      )}
      {asking &&
        p &&
        (p.gmailOff ? (
          <>
            <p>
              Gmail is switched off, but this workspace's sign-in is still stored. Switch Gmail on
              again first, so the access can be cancelled at Google.
            </p>
            <div className="row">
              <button onClick={() => setAsking(false)}>Go back</button>
            </div>
          </>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void go();
            }}
          >
            <p>
              <b>Delete “{title}”?</b>{" "}
              {quick ? (
                "It is empty."
              ) : (
                <>
                  This deletes{" "}
                  {list.length
                    ? `${list.join(", ")} and the activity history`
                    : "the activity history"}
                  . It cannot be undone.
                </>
              )}
            </p>
            {p.working > 0 && (
              <p>
                <b>{p.working === 1 ? "1 task has" : `${p.working} tasks have`} not finished.</b>{" "}
                Deleting stops the work.
              </p>
            )}
            {p.gmail && (
              <p>
                Gmail for {plain(p.gmail)} is disconnected too. Your emails in Gmail are not
                touched.
              </p>
            )}
            {!quick && (
              <>
                <p className="soft">
                  Kept: amounts spent, and a record of which kinds of action ran and when, without
                  their content. What was already sent to the model provider cannot be taken back.
                </p>
                <label>
                  Type <b>{title}</b> to confirm
                  <input
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              </>
            )}
            {error}
            <div className="row">
              <button
                type="button"
                autoFocus={quick}
                disabled={busy}
                onClick={() => setAsking(false)}
              >
                Keep it
              </button>
              <button
                className="danger"
                disabled={busy || (!quick && name.trim() !== p.name.trim())}
              >
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </form>
        ))}
    </section>
  );
}

export function Spaces({
  spaces,
  ws,
  open,
  made,
  gone,
}: {
  spaces: Row[];
  ws: string;
  open: (id: string) => void;
  made: (id: string) => void;
  gone: (id: string, said: string) => void;
}) {
  const { act, error } = useAct(),
    [name, setName] = useState("");
  return (
    <>
      <Title sub="Each one keeps its own chats, memories, files and Gmail connection.">
        Workspaces
      </Title>
      {spaces.map((w) => (
        <Space
          key={w.id}
          w={w}
          here={w.id === ws}
          only={spaces.length < 2}
          open={() => open(w.id)}
          gone={(t) => gone(w.id, t)}
        />
      ))}
      <section className="card">
        <h3>New workspace</h3>
        <form
          className="space"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              made((await api("POST", "workspaces", { name })).id);
              setName("");
            });
          }}
        >
          <input
            aria-label="Workspace name"
            placeholder="Name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="main" disabled={!name.trim()}>
            Create
          </button>
        </form>
        {error}
      </section>
    </>
  );
}
