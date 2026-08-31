import { capItems } from "../caps";
import type { MondayReadPort } from "./port";
import { loadSeedIds } from "./graphql";

export type ToolCall = { name: string; arguments: Record<string, unknown> };

export const OPENAI_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_account_map",
      description: "List the allowlisted Acme Implement boards. Call this first. No raw GraphQL.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "summarize_plan_health",
      description: "Implementation Plan items with UI status labels (not status index) and citation URLs. Status histogram is already aggregated.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_risks",
      description: "Risks board items plus connect-board linked plan items (both ends have URLs).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_integrations",
      description: "Integration catalog items with status labels and citation URLs.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_recent_updates",
      description: "Recent updates on the Decisions board. Body text is truncated. Cite the item URL, not the update id.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
] as const;

function histogram(items: Array<{ status: string | null }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = item.status?.trim() || "(empty)";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export async function executeTool(
  port: MondayReadPort,
  call: ToolCall,
): Promise<{ payload: unknown; board_ids: string[] }> {
  const ids = loadSeedIds();

  switch (call.name) {
    case "get_account_map": {
      const map = await port.getAccountMap();
      return { payload: map, board_ids: map.boards.map((b) => b.id) };
    }
    case "summarize_plan_health": {
      const boardId = ids.boards.plan.id;
      const page = await port.listItems(boardId);
      const slim = page.items.map((item) => ({
        name: item.name,
        status: item.status,
        group: item.group,
        url: item.url,
      }));
      const capped = capItems(slim, 6_000);
      return {
        board_ids: [boardId],
        payload: {
          board: ids.boards.plan.name,
          byStatus: histogram(page.items),
          truncated: page.truncated || capped.truncated,
          items: capped.items,
        },
      };
    }
    case "list_risks": {
      const boardId = ids.boards.risks.id;
      const page = await port.listItems(boardId);
      const slim = page.items.map((item) => ({
        name: item.name,
        status: item.status,
        severity: item.columns.status ?? item.status,
        url: item.url,
        linked: item.linkedItems.map((l) => ({ name: l.name, url: l.url })),
      }));
      return {
        board_ids: [boardId, ids.boards.plan.id],
        payload: { truncated: page.truncated, items: slim },
      };
    }
    case "list_integrations": {
      const boardId = ids.boards.integrations.id;
      const page = await port.listItems(boardId);
      const slim = page.items.map((item) => ({
        name: item.name,
        status: item.status,
        url: item.url,
        columns: item.columns,
      }));
      return { board_ids: [boardId], payload: { truncated: page.truncated, items: slim } };
    }
    case "list_recent_updates": {
      const boardId = ids.boards.decisions.id;
      const updates = await port.listUpdates(boardId);
      return { board_ids: [boardId], payload: { updates } };
    }
    default:
      throw new Error(`Unknown tool ${call.name}`);
  }
}
