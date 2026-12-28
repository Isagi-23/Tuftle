// Shared files.
import { useState } from "react";
import { api, usePoll } from "../api.ts";
import { Icon } from "../look.tsx";
import { Empty, Title, useAct } from "../parts.tsx";

export function Files({ ws }: { ws: string }) {
  const [list, reload] = usePoll<string[]>(`${ws}/files`),
    { act, error } = useAct(),
    [mine, setMine] = useState(true);
  const up = (l: FileList | null) =>
    act(async () => {
      for (const f of l ?? []) {
        const b = new Uint8Array(await f.arrayBuffer());
        let s = "";
        for (let i = 0; i < b.length; i += 32768)
          s += String.fromCharCode(...b.subarray(i, i + 32768));
        await api("POST", `${ws}/files`, { path: `files/${f.name}`, base64: btoa(s), mine });
      }
      reload();
    });
  return (
    <>
      <Title sub="Shared by every conversation in this workspace.">Files</Title>
      {error}
      <section className="card stack">
        <label>
          Add files
          <input
            type="file"
            multiple
            onChange={(e) => {
              void up(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={mine} onChange={() => setMine(!mine)} /> I wrote these
          myself (untick for anything received from others)
        </label>
      </section>
      {list?.length === 0 && <Empty>No shared files yet.</Empty>}
      <ul className="files">
        {list?.map((f) => (
          <li key={f}>
            <a href={`/api/${ws}/download?path=${encodeURIComponent(f)}`}>
              <Icon name="Files" />
              {f.slice(6)}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
