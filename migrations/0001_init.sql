CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  board_ids TEXT NOT NULL,
  error TEXT
);

CREATE TABLE IF NOT EXISTS traces (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  tool TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  board_ids TEXT NOT NULL,
  result_bytes INTEGER NOT NULL,
  PRIMARY KEY (run_id, seq)
);
