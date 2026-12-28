// The AI model in use, and connecting and disconnecting Gmail.
import { useEffect, useState } from "react";
import { api, type Row, usePoll } from "../api.ts";
import { Title, plain, useAct } from "../parts.tsx";
import { ModelCard } from "./model.tsx";

export function Connections({
  ws,
  model,
  reloadModel,
}: {
  ws: string;
  model: Row | undefined;
  reloadModel: () => void;
}) {
  const [g, reload] = usePoll<Row>(`${ws}/gmail`),
    { act, error } = useAct(),
    [f, setF] = useState({ clientId: "", clientSecret: "" }),
    [url, setUrl] = useState(""),
    [said, setSaid] = useState(""),
    [ending, setEnding] = useState(false),
    [busy, setBusy] = useState(false),
    on = g?.status === "connected",
    set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const go = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setSaid("");
    await act(what);
    setBusy(false);
    reload();
  };
  useEffect(() => {
    if (on) {
      setUrl("");
      setSaid("");
      setF({ clientId: "", clientSecret: "" });
    }
  }, [on]);
  return (
    <>
      <Title sub="The AI model Tuftle uses, and accounts it may read. You sign in on the other site; Tuftle never sees your password.">
        Connections
      </Title>
      <ModelCard ws={ws} m={model} reload={reloadModel} />
      {error}
      {said && <p role="status">{said}</p>}
      {g && (
        <section className="card stack">
          <h3>
            Gmail{" "}
            <span className="soft">
              {on
                ? "connected"
                : g.status === "expired"
                  ? "needs connecting again"
                  : "not connected"}
            </span>
          </h3>
          {g.pretend && (
            <p className="soft">
              This is a pretend Gmail for trying things out. No real account is used.
            </p>
          )}
          {g.status === "off" ? (
            <>
              <p>Gmail is switched off. To use it, follow GMAIL-SETUP.md in the app's folder.</p>
              {g.kept && (
                <p>
                  The sign-in for {plain(g.address)} is still stored. To end it, switch Gmail on
                  again and disconnect.
                </p>
              )}
            </>
          ) : on ? (
            <>
              <p>
                Tuftle can read {plain(g.address)}. It cannot send, delete or change anything there.
              </p>
              {ending ? (
                <>
                  <p>Disconnect Gmail? Tuftle loses access straight away.</p>
                  <div className="row">
                    <button onClick={() => setEnding(false)}>Keep it</button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        go(async () => {
                          const r = await api("POST", `${ws}/gmail/disconnect`);
                          setEnding(false);
                          setSaid(
                            r.revoked
                              ? "Disconnected. Google has cancelled the access and the sign-in token is deleted."
                              : "Disconnected here, and the sign-in token is deleted. Google could not be reached, so also remove Tuftle at myaccount.google.com/linkedapps.",
                          );
                        })
                      }
                    >
                      Disconnect
                    </button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <button onClick={() => setEnding(true)}>Disconnect</button>
                </div>
              )}
            </>
          ) : url ? (
            <>
              <p>Sign in and allow reading on Google's own page. This page updates by itself.</p>
              <div className="row">
                <a className="button main" href={url} target="_blank" rel="noopener noreferrer">
                  Continue to Google
                </a>
                <button onClick={() => setUrl("")}>Cancel</button>
              </div>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void go(async () => setUrl((await api("POST", `${ws}/gmail/connect`, f)).url));
              }}
            >
              <p>
                You need a private Google project of your own, of the type “Personal”. Google gives
                it a client ID and secret. GMAIL-SETUP.md in the app's folder has the steps.
              </p>
              <label>
                Client ID
                <input
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={f.clientId}
                  onChange={set("clientId")}
                />
              </label>
              <label>
                Client secret
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={f.clientSecret}
                  onChange={set("clientSecret")}
                />
              </label>
              <div className="row">
                <button className="main" disabled={busy}>
                  Connect Gmail
                </button>
              </div>
            </form>
          )}
          <details>
            <summary>What Tuftle reads, and where it goes</summary>
            <ul>
              <li>
                It can search your mail and open single emails: up to 20 in a conversation.
                Attachments, Spam and Trash stay closed, and scheduled jobs cannot read email.
              </li>
              <li>
                Sign-in codes, password resets, login links and new-device alerts are hidden. The
                filter can miss some.
              </li>
              <li>
                Emails it reads go to your model provider, such as Anthropic, and stay in that
                conversation on this computer. Do not use Gemini's free tier with email: Google may
                use what you send there to improve its products.
              </li>
              <li>
                After reading email it asks before searching the web or opening an address you did
                not type. After reading a page, it asks before opening your email.
              </li>
            </ul>
          </details>
        </section>
      )}
      {g && !on && g.saved > 0 && (
        <section className="card stack">
          <h3>Email text is still saved</h3>
          <p>
            {g.saved} email {g.saved === 1 ? "result is" : "results are"} still in your
            conversations. Deleting them cannot be undone.
          </p>
          <p className="soft">
            Tuftle's own replies, files and notes about those emails stay. What was already sent to
            the model provider cannot be taken back.
          </p>
          <div className="row">
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                go(async () => {
                  await api("POST", `${ws}/gmail/delete-text`);
                  setSaid("The saved email text is deleted.");
                })
              }
            >
              Delete the email text
            </button>
          </div>
        </section>
      )}
    </>
  );
}
