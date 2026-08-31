import { describe, expect, it, vi } from "vitest";
import { CAPS, CallBudget } from "../worker/caps";
import { GraphqlMondayPort } from "../worker/monday/graphql";
import { assertReadOnlyDocument } from "../worker/monday/graphql-guard";
import type { SeedIds } from "../worker/monday/port";

const ids: SeedIds = {
  workspaceId: "w",
  workspaceName: "Acme Implement",
  accountSlug: "cameron",
  boards: {
    plan: { id: "111", name: "Implementation Plan" },
    risks: { id: "222", name: "Risks" },
    integrations: { id: "333", name: "Integrations" },
    decisions: { id: "444", name: "Decisions" },
  },
};

describe("read-only GraphQL guard", () => {
  it("allows queries", () => {
    expect(() => assertReadOnlyDocument("query { me { name } }")).not.toThrow();
  });

  it("rejects mutations", () => {
    expect(() => assertReadOnlyDocument("mutation { change_column_value { id } }")).toThrow(
      /mutations/,
    );
  });
});

describe("allowlist and pagination caps", () => {
  it("refuses a board id that is not Acme", async () => {
    const port = new GraphqlMondayPort(
      {
        MONDAY_API_TOKEN: "demo",
        MONDAY_API_VERSION: "2026-01",
        MONDAY_ACCOUNT_SLUG: "cameron",
      },
      new CallBudget(),
      ids,
    );
    await expect(port.listItems("999")).rejects.toThrow(/allowlist/);
  });

  it("stops after two item pages even if a cursor remains", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { query: string };
      if (body.query.includes("next_items_page")) {
        return new Response(
          JSON.stringify({
            data: {
              complexity: { query: 100, before: 1, after: 1 },
              next_items_page: {
                cursor: "still-more",
                items: [
                  {
                    id: "2",
                    name: "two",
                    group: { title: "Build" },
                    column_values: [{ id: "status", text: "Done", type: "status", label: "Done" }],
                  },
                ],
              },
            },
          }),
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            complexity: { query: 100, before: 1, after: 1 },
            boards: [
              {
                items_page: {
                  cursor: "page-2",
                  items: [
                    {
                      id: "1",
                      name: "one",
                      group: { title: "Build" },
                      column_values: [{ id: "status", text: "Stuck", type: "status", label: "Stuck" }],
                    },
                  ],
                },
              },
            ],
          },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const port = new GraphqlMondayPort(
      {
        MONDAY_API_TOKEN: "demo",
        MONDAY_API_VERSION: "2026-01",
        MONDAY_ACCOUNT_SLUG: "cameron",
      },
      new CallBudget(),
      ids,
    );
    const page = await port.listItems("111");
    expect(page.items).toHaveLength(2);
    expect(page.truncated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(CAPS.maxItemPages).toBe(2);
    vi.unstubAllGlobals();
  });
});
