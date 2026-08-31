import { routeAgentRequest } from "agents";
import { BriefAgent } from "./agent";
import { CallBudget } from "./caps";
import { GraphqlMondayPort } from "./monday/graphql";
import { acmeIds, allowlistedBoardIds } from "./monday/ids";
import { listRuns } from "./traces";

export { BriefAgent };

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return health(env);
    }
    if (url.pathname === "/api/runs" && request.method === "GET") {
      return Response.json(await listRuns(env.DB));
    }
    const routed = await routeAgentRequest(request, env);
    if (routed) return routed;
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

async function health(env: Env): Promise<Response> {
  const token = env.MONDAY_API_TOKEN;
  if (!token) {
    return Response.json({ ok: false, error: "MONDAY_API_TOKEN missing" }, { status: 503 });
  }
  const allow = allowlistedBoardIds();
  const client = new GraphqlMondayPort(
    {
      MONDAY_API_TOKEN: token,
      MONDAY_API_VERSION: env.MONDAY_API_VERSION,
      MONDAY_ACCOUNT_SLUG: env.MONDAY_ACCOUNT_SLUG,
    },
    new CallBudget(),
  );
  try {
    const me = await client.me();
    if (me.slug !== "cameron") {
      return Response.json(
        { ok: false, error: `refusing account ${me.slug}; demo is cameron.monday.com only` },
        { status: 403 },
      );
    }
    let board: { id: string; name: string } | null = null;
    if (allow.length > 0) {
      const boards = await client.listBoards(allow.slice(0, 1));
      board = boards[0] ?? null;
    }
    return Response.json({
      ok: true,
      me,
      seeded: allow.length === 4,
      workspace: acmeIds.workspaceName,
      board,
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
