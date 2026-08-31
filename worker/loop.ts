import facts from "../evals/facts.json";
import { scoreBrief } from "../evals/rubric";
import type { TraceRow } from "../src/shared/protocol";
import { CAPS, CallBudget } from "./caps";
import { appendWarnings, citationWarnings } from "./citations";
import { draftFromToolPayloads } from "./fallback";
import { chat, writeBriefFromEvidence, type AiBinding, type ChatMessage } from "./llm";
import { GraphqlMondayPort } from "./monday/graphql";
import { executeTool, OPENAI_TOOLS } from "./monday/tools";

const SYSTEM = `You draft a one-page implementation QBR for Acme Implement, a fake manufacturing customer on cameron.monday.com.

Rules:
- Use only tool results. If a tool says truncated, say the board was truncated rather than guessing.
- Output markdown with exactly these headings: Plan health, Risks, Integration catalog, Recent decisions.
- Plan health must include item counts by UI status label (never a status index).
- Risks must mention connect-board links when present and cite BOTH the risk item and the linked plan item.
- Every claim line (not headings) must contain a cameron.monday.com item URL from the tools.
- Forbidden: NPS, ARR, MRR, CSAT, revenue, invented percentages, or any number that did not appear in tool results.
- Do not dump raw JSON.`;

const FALLBACK_TOOLS = [
  "get_account_map",
  "summarize_plan_health",
  "list_risks",
  "list_integrations",
  "list_recent_updates",
] as const;

export type LoopEnv = {
  MONDAY_API_TOKEN: string;
  MONDAY_API_VERSION: string;
  MONDAY_ACCOUNT_SLUG: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL: string;
  WORKERS_AI_MODEL: string;
  ai?: AiBinding;
};

export type LoopResult = {
  draft: string;
  traces: TraceRow[];
  warnings: string[];
};

export async function runBriefLoop(
  env: LoopEnv,
  onTrace: (row: TraceRow) => Promise<void> | void,
): Promise<LoopResult> {
  const budget = new CallBudget();
  const port = new GraphqlMondayPort(env, budget);
  const traces: TraceRow[] = [];
  const blobs: string[] = [];
  const byTool = new Map<string, unknown>();

  const invoke = async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const started = Date.now();
    let payload: unknown;
    let board_ids: string[] = [];
    try {
      budget.takeToolStep();
      const executed = await executeTool(port, { name, arguments: args });
      payload = executed.payload;
      board_ids = executed.board_ids;
      byTool.set(name, payload);
    } catch (err) {
      payload = { error: err instanceof Error ? err.message : String(err) };
    }
    const json = JSON.stringify(payload);
    blobs.push(json);
    const row: TraceRow = {
      tool: name,
      latency_ms: Date.now() - started,
      board_ids,
      result_bytes: json.length,
    };
    traces.push(row);
    await onTrace(row);
    return payload;
  };

  let draft: string | null = null;
  let grokNote: string | null = null;

  if (env.OPENROUTER_API_KEY) {
    try {
      draft = await runGrokLoop(env, invoke, () => byTool.size);
    } catch (err) {
      grokNote = err instanceof Error ? err.message : String(err);
      console.warn("openrouter loop failed", grokNote);
    }
  }

  if (!draft) {
    for (const name of FALLBACK_TOOLS) {
      if (!byTool.has(name)) await invoke(name);
    }
    const payloads = {
      plan: byTool.get("summarize_plan_health") as Parameters<typeof draftFromToolPayloads>[0]["plan"],
      risks: byTool.get("list_risks") as Parameters<typeof draftFromToolPayloads>[0]["risks"],
      integrations: byTool.get("list_integrations") as Parameters<typeof draftFromToolPayloads>[0]["integrations"],
      updates: byTool.get("list_recent_updates") as Parameters<typeof draftFromToolPayloads>[0]["updates"],
    };
    if (env.ai) {
      try {
        draft = await writeBriefFromEvidence(
          env.ai,
          env.WORKERS_AI_MODEL,
          SYSTEM,
          JSON.stringify(payloads),
        );
      } catch (err) {
        console.warn("workers ai writer failed", err instanceof Error ? err.message : err);
      }
    }
    const deterministic = draftFromToolPayloads(payloads);
    if (draft) {
      const llmScore = scoreBrief(draft, {
        accountHost: `${env.MONDAY_ACCOUNT_SLUG}.monday.com`,
        allowedNumbers: [...new Set(blobs.flatMap(numbersIn))],
        requiredHeadings: facts.requiredHeadings,
      });
      if (!llmScore.pass) draft = deterministic;
    } else {
      draft = deterministic;
      if (grokNote) {
        draft = `> OpenRouter unavailable (${grokNote}). Draft built from monday tool results.\n\n${draft}`;
      }
    }
  }

  const cite = citationWarnings(draft, `${env.MONDAY_ACCOUNT_SLUG}.monday.com`);
  const allowedNumbers = [...new Set(blobs.flatMap(numbersIn))];
  const scored = scoreBrief(draft, {
    accountHost: `${env.MONDAY_ACCOUNT_SLUG}.monday.com`,
    allowedNumbers: allowedNumbers.length ? allowedNumbers : facts.allowedNumbers,
    requiredHeadings: facts.requiredHeadings,
  });
  const warnings = [
    ...cite.map((w) => `L${w.line} ${w.reason}: ${w.text.slice(0, 120)}`),
    ...scored.failures,
  ];
  return {
    draft: appendWarnings(draft, cite),
    traces,
    warnings: [...new Set(warnings)],
  };
}

async function runGrokLoop(
  env: LoopEnv,
  invoke: (name: string, args?: Record<string, unknown>) => Promise<unknown>,
  toolsUsed: () => number,
): Promise<string | null> {
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: "Generate the Acme Implement implementation brief now. Call tools. Then write the four sections.",
    },
  ];

  for (let step = 1; step <= CAPS.maxToolSteps; step += 1) {
    const forceFinal = step === CAPS.maxToolSteps;
    const result = await chat({
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL,
      workersModel: env.WORKERS_AI_MODEL,
      ai: env.ai,
      messages,
      tools: forceFinal ? undefined : [...OPENAI_TOOLS],
    });

    if (result.tool_calls.length > 0 && !forceFinal) {
      messages.push({
        role: "assistant",
        content: result.content,
        tool_calls: result.tool_calls,
      });
      for (const call of result.tool_calls) {
        const args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        const payload = await invoke(call.function.name, args);
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(payload) });
      }
      continue;
    }

    if (toolsUsed() === 0 && !forceFinal) {
      messages.push({
        role: "user",
        content: "You must call the monday tools before writing. Start with get_account_map.",
      });
      continue;
    }

    return result.content?.trim() || null;
  }

    const last = await chat({
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL,
      workersModel: env.WORKERS_AI_MODEL,
      ai: env.ai,
      messages: [
        ...messages,
        {
          role: "user",
          content: "Stop calling tools. Write the four-section brief from evidence already gathered.",
        },
      ],
    });
  return last.content?.trim() || null;
}

function numbersIn(blob: string): number[] {
  return (blob.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => Number.isFinite(n));
}
