import seedIds from "../../seed/acme-ids.json";
import { CAPS, type CallBudget } from "../caps";
import { assertBoardAllowed, assertReadOnlyDocument, itemUrl } from "./graphql-guard";
import type { BoardItem, BoardKey, BoardMeta, ItemPage, ItemUpdate, MondayReadPort, SeedIds } from "./port";

export type MondayEnv = {
  MONDAY_API_TOKEN: string;
  MONDAY_API_VERSION: string;
  MONDAY_ACCOUNT_SLUG: string;
};

type GqlResponse<T> = {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string; complexity?: number } }>;
};

type Complexity = { query: number; before: number; after: number };

type RawItem = {
  id: string;
  name: string;
  group?: { title: string } | null;
  column_values?: Array<{
    id: string;
    text?: string | null;
    type?: string;
    label?: string | null;
    linked_items?: Array<{ id: string; name: string; board: { id: string } }>;
  }>;
};

type ItemsPageData = {
  boards: Array<{ items_page: { cursor: string | null; items: RawItem[] } }>;
};

type NextItemsData = {
  next_items_page: { cursor: string | null; items: RawItem[] };
};

function allowlist(ids: SeedIds): Set<string> {
  return new Set(
    Object.values(ids.boards)
      .map((b) => String(b.id))
      .filter(Boolean),
  );
}

export function loadSeedIds(): SeedIds {
  return seedIds as SeedIds;
}

export function seededBoardIds(): string[] {
  return [...allowlist(loadSeedIds())];
}

function columnText(col: {
  id: string;
  text?: string | null;
  type?: string;
  label?: string | null;
}): string {
  if (col.type === "status" && col.label) return col.label;
  return col.text ?? "";
}

async function mondayQuery<T>(
  env: MondayEnv,
  budget: CallBudget,
  document: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  assertReadOnlyDocument(document);
  budget.takeMondayCall();

  const res = await fetch("https://api.monday.com/v2", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: env.MONDAY_API_TOKEN,
      "API-Version": env.MONDAY_API_VERSION,
    },
    body: JSON.stringify({ query: document, variables }),
  });

  const text = await res.text();
  let body: GqlResponse<T & { complexity?: Complexity }>;
  try {
    body = JSON.parse(text) as GqlResponse<T & { complexity?: Complexity }>;
  } catch {
    throw new Error(`monday HTTP ${res.status} non-JSON: ${text.slice(0, 120)}`);
  }
  if (!res.ok) {
    throw new Error(`monday HTTP ${res.status}`);
  }
  if (body.errors?.length) {
    throw new Error(body.errors.map((e) => e.message).join("; "));
  }
  if (!body.data) {
    throw new Error("monday returned no data");
  }

  const complexity = body.data.complexity;
  if (complexity) {
    console.log(`complexity ${complexity.query}`);
    if (complexity.query > CAPS.maxQueryComplexity) {
      throw new Error(`Query complexity ${complexity.query} exceeded cap ${CAPS.maxQueryComplexity}`);
    }
  }

  return body.data;
}

export class GraphqlMondayPort implements MondayReadPort {
  constructor(
    private env: MondayEnv,
    private budget: CallBudget,
    private ids: SeedIds = loadSeedIds(),
  ) {}

  private allow(): Set<string> {
    const set = allowlist(this.ids);
    if (set.size === 0) {
      throw new Error("Acme board ids are empty. Run npm run seed.");
    }
    return set;
  }

  async me(): Promise<{ name: string; slug: string }> {
    const data = await this.query<{ me: { name: string; account: { slug: string } } }>(
      `query { complexity { query before after } me { name account { slug } } }`,
    );
    return { name: data.me.name, slug: data.me.account.slug };
  }

  async listBoards(ids: string[]): Promise<Array<{ id: string; name: string }>> {
    for (const id of ids) assertBoardAllowed(id, this.allow());
    const data = await this.query<{ boards: Array<{ id: string; name: string }> }>(
      `query ($ids: [ID!]) { complexity { query before after } boards(ids: $ids) { id name } }`,
      { ids },
    );
    return data.boards ?? [];
  }

  async getAccountMap() {
    return {
      workspaceId: this.ids.workspaceId,
      workspaceName: this.ids.workspaceName,
      boards: (Object.keys(this.ids.boards) as BoardKey[]).map((key) => ({
        key,
        id: this.ids.boards[key].id,
        name: this.ids.boards[key].name,
      })),
    };
  }

  async getBoardMeta(boardId: string): Promise<BoardMeta> {
    assertBoardAllowed(boardId, this.allow());
    const data = await this.query<{
      boards: Array<{
        id: string;
        name: string;
        groups: Array<{ id: string; title: string }>;
        columns: Array<{ id: string; title: string; type: string }>;
      }>;
    }>(
      `query BoardMeta($ids: [ID!]) {
        complexity { query before after }
        boards(ids: $ids) {
          id
          name
          groups { id title }
          columns { id title type }
        }
      }`,
      { ids: [boardId] },
    );
    const board = data.boards[0];
    if (!board) throw new Error(`Board ${boardId} not found`);
    return board;
  }

  async listItems(boardId: string): Promise<ItemPage> {
    assertBoardAllowed(boardId, this.allow());
    const items: BoardItem[] = [];
    let cursor: string | null = null;
    let pages = 0;

    while (pages < CAPS.maxItemPages) {
      pages += 1;
      if (!cursor) {
        const data = await this.query<ItemsPageData>(
          `query ItemsPage($ids: [ID!], $limit: Int!) {
            complexity { query before after }
            boards(ids: $ids) {
              items_page(limit: $limit) {
                cursor
                items {
                  id
                  name
                  group { title }
                  column_values {
                    id
                    text
                    type
                    ... on StatusValue { label }
                    ... on BoardRelationValue {
                      linked_items { id name board { id } }
                    }
                  }
                }
              }
            }
          }`,
          { ids: [boardId], limit: CAPS.itemsPageLimit },
        );
        const page = data.boards[0]?.items_page;
        if (!page) break;
        items.push(...page.items.map((item) => this.mapItem(boardId, item)));
        cursor = page.cursor;
      } else {
        const next: NextItemsData = await this.query<NextItemsData>(
          `query NextItems($cursor: String!, $limit: Int!) {
            complexity { query before after }
            next_items_page(cursor: $cursor, limit: $limit) {
              cursor
              items {
                id
                name
                group { title }
                column_values {
                  id
                  text
                  type
                  ... on StatusValue { label }
                  ... on BoardRelationValue {
                    linked_items { id name board { id } }
                  }
                }
              }
            }
          }`,
          { cursor, limit: CAPS.itemsPageLimit },
        );
        items.push(...next.next_items_page.items.map((item) => this.mapItem(boardId, item)));
        cursor = next.next_items_page.cursor;
      }
      if (!cursor) break;
    }

    const capped = capJsonItems(items, CAPS.maxToolResultBytes);
    const morePages = pages >= CAPS.maxItemPages && Boolean(cursor);
    return { items: capped.items, cursor, truncated: capped.truncated || morePages };
  }

  async listUpdates(boardId: string): Promise<ItemUpdate[]> {
    assertBoardAllowed(boardId, this.allow());
    const data = await this.query<{
      boards: Array<{
        items_page: {
          items: Array<{
            id: string;
            name: string;
            updates: Array<{ id: string; text_body: string; created_at: string }>;
          }>;
        };
      }>;
    }>(
      `query Updates($ids: [ID!], $limit: Int!, $updates: Int!) {
        complexity { query before after }
        boards(ids: $ids) {
          items_page(limit: $limit) {
            items {
              id
              name
              updates(limit: $updates) {
                id
                text_body
                created_at
              }
            }
          }
        }
      }`,
      { ids: [boardId], limit: CAPS.itemsPageLimit, updates: CAPS.maxUpdatesPerItem },
    );

    const slug = this.env.MONDAY_ACCOUNT_SLUG;
    const out: ItemUpdate[] = [];
    for (const item of data.boards[0]?.items_page.items ?? []) {
      for (const update of item.updates ?? []) {
        out.push({
          itemId: item.id,
          itemName: item.name,
          itemUrl: itemUrl(slug, boardId, item.id),
          createdAt: update.created_at,
          bodyText: (update.text_body ?? "").slice(0, 500),
        });
      }
    }
    const capped = capJsonItems(out, CAPS.maxToolResultBytes);
    return capped.items;
  }

  private mapItem(boardId: string, item: RawItem): BoardItem {
    const slug = this.env.MONDAY_ACCOUNT_SLUG;
    const columns: Record<string, string> = {};
    const linkedItems: BoardItem["linkedItems"] = [];
    let status: string | null = null;

    for (const col of item.column_values ?? []) {
      const text = columnText(col);
      if (text) columns[col.id] = text;
      if (col.type === "status") status = col.label ?? (text || null);
      for (const linked of col.linked_items ?? []) {
        linkedItems.push({
          id: linked.id,
          name: linked.name,
          boardId: linked.board.id,
          url: itemUrl(slug, linked.board.id, linked.id),
        });
      }
    }

    return {
      id: item.id,
      name: item.name,
      url: itemUrl(slug, boardId, item.id),
      boardId,
      group: item.group?.title ?? "",
      status,
      columns,
      linkedItems,
    };
  }

  private query<T>(document: string, variables: Record<string, unknown> = {}): Promise<T> {
    return mondayQuery<T>(this.env, this.budget, document, variables);
  }
}

function capJsonItems<T>(items: T[], maxBytes: number): { items: T[]; truncated: boolean } {
  const out: T[] = [];
  for (const item of items) {
    const next = [...out, item];
    if (JSON.stringify({ items: next }).length > maxBytes) {
      return { items: out, truncated: true };
    }
    out.push(item);
  }
  return { items: out, truncated: false };
}
