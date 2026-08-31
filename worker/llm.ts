export type ChatMessage =
  | { role: "system" | "user" | "assistant"; content: string | null; tool_calls?: ToolCallDelta[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolCallDelta = {
  id: string;
  name: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatResult = {
  content: string | null;
  tool_calls: ToolCallDelta[];
};

export type AiBinding = {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
};

export type ChatOpts = {
  apiKey?: string;
  model: string;
  workersModel: string;
  ai?: AiBinding;
  messages: ChatMessage[];
  tools?: unknown[];
};

export async function chat(opts: ChatOpts): Promise<ChatResult> {
  if (!opts.apiKey) {
    throw new Error("OpenRouter API key missing");
  }
  return chatOpenRouter(opts.apiKey, opts.model, opts.messages, opts.tools);
}

export async function writeBriefFromEvidence(
  ai: AiBinding,
  model: string,
  system: string,
  evidence: string,
): Promise<string> {
  const user = `Write the four-section markdown brief from this evidence only. Every claim line needs a cameron.monday.com item URL from the evidence. Do not invent NPS, ARR, or numbers.\n\n${evidence.slice(0, 20_000)}`;
  try {
    const raw = await ai.run(model, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.2,
      max_tokens: 2048,
    });
    const text = parseWorkersAi(raw).content?.trim();
    if (text) return text;
  } catch (err) {
    console.warn("workers ai messages failed", err instanceof Error ? err.message : err);
  }
  const raw = await ai.run(model, {
    prompt: `${system}\n\n${user}`,
    max_tokens: 2048,
  });
  const text = parseWorkersAi(raw).content?.trim();
  if (!text) throw new Error("Workers AI returned an empty brief");
  return text;
}

async function chatOpenRouter(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools?: unknown[],
): Promise<ChatResult> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://brief.c-rogs.workers.dev",
      "X-Title": "Brief",
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: tools ? "auto" : undefined,
      temperature: 0.2,
      max_tokens: 4096,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    if ((res.status === 402 || res.status === 403) && /limit exceeded/i.test(text)) {
      throw new Error("OpenRouter key limit exceeded");
    }
    throw new Error(`OpenRouter HTTP ${res.status}`);
  }

  const body = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; tool_calls?: ToolCallDelta[] };
    }>;
  };

  const message = body.choices?.[0]?.message;
  const tool_calls = (message?.tool_calls ?? []).map((call) => ({
    ...call,
    name: call.function.name,
  }));
  return {
    content: message?.content ?? null,
    tool_calls,
  };
}

type WorkersToolCall = {
  id?: string;
  name?: string;
  arguments?: unknown;
  function?: { name?: string; arguments?: unknown };
};

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in (part as object)) {
          return String((part as { text?: unknown }).text ?? "");
        }
        return "";
      })
      .join("");
  }
  return JSON.stringify(value);
}

export function parseWorkersAi(raw: unknown): ChatResult {
  const body = (raw ?? {}) as {
    response?: unknown;
    result?: { response?: unknown; tool_calls?: WorkersToolCall[] };
    tool_calls?: WorkersToolCall[];
    choices?: Array<{
      message?: { content?: unknown; tool_calls?: ToolCallDelta[] };
    }>;
  };

  const openai = body.choices?.[0]?.message;
  if (openai) {
    return {
      content: asText(openai.content) || null,
      tool_calls: (openai.tool_calls ?? []).map((call) => ({
        ...call,
        name: call.function.name,
      })),
    };
  }

  const rawCalls = body.tool_calls ?? body.result?.tool_calls ?? [];
  const tool_calls = rawCalls.map((call, i) => {
    const name = call.function?.name ?? call.name ?? "unknown";
    const args = call.function?.arguments ?? call.arguments ?? {};
    return {
      id: call.id ?? `call_${i}`,
      name,
      type: "function" as const,
      function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) },
    };
  });
  const content = asText(body.response ?? body.result?.response ?? "");
  return { content: content || null, tool_calls };
}

