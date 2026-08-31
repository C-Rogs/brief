import { useCallback, useEffect, useState } from "react";
import { useAgent } from "agents/react";
import { AGENT_INSTANCE, type BriefState } from "../shared/protocol";

const empty: BriefState = {
  status: "idle",
  runId: null,
  draft: "",
  editedDraft: "",
  error: null,
  traces: [],
  warnings: [],
  rubricOk: null,
};

export function App() {
  const [state, setState] = useState<BriefState>(empty);
  const [edit, setEdit] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [health, setHealth] = useState("checking monday");

  const agent = useAgent<BriefState>({
    agent: "BriefAgent",
    name: AGENT_INSTANCE,
    onStateUpdate: (next) => {
      setState(next);
      if (next.editedDraft || next.draft) setEdit(next.editedDraft || next.draft);
    },
  });

  useEffect(() => {
    void fetch("/api/health")
      .then((r) => r.json())
      .then((j) => {
        const body = j as {
          ok: boolean;
          me?: { name: string; slug: string };
          seeded?: boolean;
          error?: string;
        };
        if (!body.ok) {
          setHealth(body.error ?? "health failed");
          return;
        }
        const who = body.me?.name ?? body.me?.slug ?? "cameron";
        setHealth(body.seeded ? `${who} · Acme seeded` : `${who} · run npm run seed`);
      })
      .catch((err: unknown) => setHealth(err instanceof Error ? err.message : "health failed"));
  }, []);

  const generate = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      await agent.call("generate", [], {
        timeout: 180_000,
        stream: {
          onChunk: (chunk: unknown) => {
            const raw = typeof chunk === "string" ? chunk : JSON.stringify(chunk);
            try {
              const ev = JSON.parse(raw) as {
                type?: string;
                message?: string;
                draft?: string;
                warnings?: string[];
              };
              if (ev.type === "error" && ev.message) setNotice(ev.message);
              if (ev.type === "done" && ev.draft) {
                setEdit(ev.draft);
                if (ev.warnings?.length) setNotice("Rubric failed. Edit before sharing.");
              }
            } catch {
              /* stream chunk was not JSON */
            }
          },
          onDone: () => setBusy(false),
          onError: (error: string) => {
            setBusy(false);
            setNotice(error);
          },
        },
      });
    } catch (err) {
      setBusy(false);
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }, [agent]);

  const save = useCallback(async () => {
    await agent.call("saveDraft", [edit]);
    setNotice("Saved on this agent. monday is unchanged.");
  }, [agent, edit]);

  const running = busy || state.status === "running";
  const fail = Boolean(state.error || notice);
  const status =
    state.error ??
    notice ??
    (state.rubricOk === false
      ? "Rubric failed. Edit before sharing."
      : state.status === "done"
        ? "Done"
        : running
          ? "Running"
          : "Idle");

  return (
    <>
      <header>
        <h1>Brief</h1>
        <p className="sub">Acme Implement on cameron.monday.com. Every claim cites an item URL.</p>
        <p className="meta">{health}</p>
      </header>

      <div className="bar">
        <button type="button" onClick={() => void generate()} disabled={running}>
          {running ? "Generating" : "Generate"}
        </button>
        <button type="button" className="secondary" onClick={() => void save()} disabled={!edit || running}>
          Save
        </button>
        <span className={fail ? "status bad" : "status"}>{status}</span>
      </div>

      {state.warnings.length > 0 ? (
        <p className="warn">{state.warnings.join(" ")}</p>
      ) : null}

      {state.traces.length > 0 ? (
        <table className="trace">
          <thead>
            <tr>
              <th>Tool</th>
              <th>ms</th>
              <th>Boards</th>
            </tr>
          </thead>
          <tbody>
            {state.traces.map((row, i) => (
              <tr key={`${row.tool}-${i}`}>
                <td>{row.tool}</td>
                <td>{row.latency_ms}</td>
                <td>{row.board_ids.join(", ") || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No tools yet.</p>
      )}

      <label htmlFor="draft">Draft</label>
      <textarea
        id="draft"
        value={edit}
        onChange={(event) => setEdit(event.target.value)}
        spellCheck={false}
      />
    </>
  );
}
