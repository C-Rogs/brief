import { Agent, callable, type StreamingResponse } from "agents";
import type { BriefState, TraceEvent } from "../src/shared/protocol";
import { runBriefLoop } from "./loop";
import { finishRun, insertRun, insertTrace } from "./traces";

const idle = (): BriefState => ({
  status: "idle",
  runId: null,
  draft: "",
  editedDraft: "",
  error: null,
  traces: [],
  warnings: [],
  rubricOk: null,
});

function send(stream: StreamingResponse, event: TraceEvent): void {
  stream.send(JSON.stringify(event));
}

export class BriefAgent extends Agent<Env, BriefState> {
  initialState: BriefState = idle();

  @callable()
  async saveDraft(markdown: string): Promise<BriefState> {
    this.setState({ ...this.state, editedDraft: markdown, draft: markdown });
    return this.state;
  }

  @callable({ streaming: true })
  async generate(stream: StreamingResponse): Promise<void> {
    if (this.state.status === "running") {
      send(stream, { type: "error", message: "409 already running" });
      stream.error("409 already running");
      return;
    }

    const token = this.env.MONDAY_API_TOKEN;
    const apiKey = this.env.OPENROUTER_API_KEY;
    if (!token) {
      send(stream, { type: "error", message: "missing MONDAY_API_TOKEN" });
      stream.end();
      return;
    }
    if (!apiKey && !this.env.AI) {
      send(stream, { type: "error", message: "missing OPENROUTER_API_KEY and Workers AI binding" });
      stream.end();
      return;
    }

    const runId = crypto.randomUUID();
    this.setState({ ...idle(), status: "running", runId });
    send(stream, { type: "start", runId });

    try {
      await insertRun(this.env.DB, runId, "running");
    } catch (err) {
      console.error("d1 insertRun", err);
    }

    let seq = 0;
    const work = async () => {
      const result = await runBriefLoop(
        {
          MONDAY_API_TOKEN: token,
          MONDAY_API_VERSION: this.env.MONDAY_API_VERSION,
          MONDAY_ACCOUNT_SLUG: this.env.MONDAY_ACCOUNT_SLUG,
          OPENROUTER_API_KEY: apiKey,
          OPENROUTER_MODEL: this.env.OPENROUTER_MODEL,
          WORKERS_AI_MODEL: this.env.WORKERS_AI_MODEL,
          ai: this.env.AI,
        },
        async (row) => {
          seq += 1;
          try {
            await insertTrace(this.env.DB, runId, seq, row);
          } catch (err) {
            console.error("d1 insertTrace", err);
          }
          this.setState({ ...this.state, traces: [...this.state.traces, row] });
          send(stream, {
            type: "tool",
            tool: row.tool,
            latency_ms: row.latency_ms,
            board_ids: row.board_ids,
            result_bytes: row.result_bytes,
          });
        },
      );

      const rubricOk = result.warnings.length === 0;
      this.setState({
        ...this.state,
        status: "done",
        draft: result.draft,
        editedDraft: result.draft,
        error: null,
        warnings: result.warnings,
        rubricOk,
      });
      send(stream, { type: "done", runId, draft: result.draft, warnings: result.warnings, rubricOk });
      try {
        await finishRun(this.env.DB, runId, "done", null);
      } catch (err) {
        console.error("d1 finishRun", err);
      }
    };

    try {
      await this.keepAliveWhile(work);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.setState({ ...this.state, status: "error", error: message });
      send(stream, { type: "error", message });
      try {
        await finishRun(this.env.DB, runId, "error", message);
      } catch (e) {
        console.error("d1 finishRun", e);
      }
    } finally {
      stream.end();
    }
  }
}
