import { AgentClient } from "agents/client";
import type { BriefState } from "../src/shared/protocol.ts";

const host = process.argv[2] ?? "brief.c-rogs.workers.dev";
const secure = !host.startsWith("localhost") && !host.startsWith("127.");

const client = new AgentClient<unknown, BriefState>({
  host,
  agent: "BriefAgent",
  name: "acme",
  secure,
});

await client.ready;
console.log("connected", host, "status", client.state?.status ?? "unknown");

await client.call("generate", [], {
  timeout: 180_000,
  stream: {
    onChunk: (chunk) => {
      const raw = typeof chunk === "string" ? chunk : JSON.stringify(chunk);
      try {
        const ev = JSON.parse(raw) as { type?: string; tool?: string; message?: string };
        if (ev.type === "tool") console.log("tool", ev.tool);
        if (ev.type === "error") console.log("stream-error", ev.message);
        if (ev.type === "done") console.log("stream-done");
      } catch {
        console.log("chunk", raw.slice(0, 80));
      }
    },
    onError: (error) => console.log("onError", error),
  },
});

const after = client.state;
if (!after?.draft?.includes("cameron.monday.com/boards/")) {
  throw new Error(`deployed generate did not produce a cited brief (status=${after?.status})`);
}
if (!after.draft.includes("# Plan health") || !after.draft.includes("# Risks")) {
  throw new Error("deployed draft missing required headings");
}
console.log("draft-chars", after.draft.length, "traces", after.traces.length, "warnings", after.warnings.length);

const edited = `${after.draft}\n\nHuman edit: keep the citations.\n`;
await client.call("saveDraft", [edited]);
if (client.state?.editedDraft !== edited) {
  throw new Error("saveDraft did not persist edited markdown on the agent");
}
console.log("save-ok");
client.close();
