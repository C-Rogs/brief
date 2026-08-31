import type { TraceRow } from "../src/shared/protocol";
import { seededBoardIds } from "./monday/graphql";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    board_ids TEXT NOT NULL,
    error TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS traces (
    run_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    tool TEXT NOT NULL,
    latency_ms INTEGER NOT NULL,
    board_ids TEXT NOT NULL,
    result_bytes INTEGER NOT NULL,
    PRIMARY KEY (run_id, seq)
  )`,
];

async function ensureSchema(db: D1Database): Promise<void> {
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
}

export async function insertRun(db: D1Database, runId: string, status: string): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare("INSERT INTO runs (id, created_at, status, board_ids, error) VALUES (?, ?, ?, ?, NULL)")
    .bind(runId, new Date().toISOString(), status, seededBoardIds().join(","))
    .run();
}

export async function finishRun(
  db: D1Database,
  runId: string,
  status: string,
  error: string | null,
): Promise<void> {
  await db.prepare("UPDATE runs SET status = ?, error = ? WHERE id = ?").bind(status, error, runId).run();
}

export async function insertTrace(db: D1Database, runId: string, seq: number, row: TraceRow): Promise<void> {
  await db
    .prepare(
      "INSERT INTO traces (run_id, seq, tool, latency_ms, board_ids, result_bytes) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(runId, seq, row.tool, row.latency_ms, row.board_ids.join(","), row.result_bytes)
    .run();
}

export async function listRuns(db: D1Database) {
  await ensureSchema(db);
  return db
    .prepare("SELECT id, created_at, status, board_ids, error FROM runs ORDER BY created_at DESC LIMIT 20")
    .all();
}
