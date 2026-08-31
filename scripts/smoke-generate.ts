import { readFileSync } from "node:fs";
import { runBriefLoop } from "../worker/loop.ts";

/** Paid live smoke. Not part of npm test. Usage: npx tsx scripts/smoke-generate.ts */

function loadDevVars(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(".dev.vars", "utf8").split("\n")) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i)] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

const vars = loadDevVars();
if (!vars.MONDAY_API_TOKEN) {
  throw new Error("MONDAY_API_TOKEN must be set in .dev.vars");
}

const result = await runBriefLoop(
  {
    MONDAY_API_TOKEN: vars.MONDAY_API_TOKEN,
    MONDAY_API_VERSION: vars.MONDAY_API_VERSION || "2026-01",
    MONDAY_ACCOUNT_SLUG: vars.MONDAY_ACCOUNT_SLUG || "cameron",
    OPENROUTER_API_KEY: vars.OPENROUTER_API_KEY,
    OPENROUTER_MODEL: vars.OPENROUTER_MODEL || "x-ai/grok-4.6",
    WORKERS_AI_MODEL: vars.WORKERS_AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  },
  (row) => {
    console.log(`${row.tool} ${row.latency_ms}ms boards=${row.board_ids.join(",") || "-"} bytes=${row.result_bytes}`);
  },
);

console.log("\n--- draft ---\n");
console.log(result.draft);
console.log("\n--- warnings ---\n");
console.log(result.warnings.length ? result.warnings.join("\n") : "(none)");
