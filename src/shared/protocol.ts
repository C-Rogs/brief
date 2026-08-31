export type JobStatus = "idle" | "running" | "done" | "error";

export type TraceRow = {
  tool: string;
  latency_ms: number;
  board_ids: string[];
  result_bytes: number;
};

export type BriefState = {
  status: JobStatus;
  runId: string | null;
  draft: string;
  editedDraft: string;
  error: string | null;
  traces: TraceRow[];
  warnings: string[];
  rubricOk: boolean | null;
};

export type TraceEvent =
  | { type: "start"; runId: string }
  | { type: "tool"; tool: string; latency_ms: number; board_ids: string[]; result_bytes: number }
  | { type: "done"; runId: string; draft: string; warnings: string[]; rubricOk: boolean }
  | { type: "error"; message: string };

export const AGENT_INSTANCE = "acme";
