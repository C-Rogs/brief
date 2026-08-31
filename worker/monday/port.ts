export type BoardKey = "plan" | "risks" | "integrations" | "decisions";

export type SeedIds = {
  workspaceId: string;
  workspaceName: string;
  accountSlug: string;
  boards: Record<BoardKey, { id: string; name: string }>;
};

export type LinkedItem = {
  id: string;
  name: string;
  url: string;
  boardId: string;
};

export type BoardItem = {
  id: string;
  name: string;
  url: string;
  boardId: string;
  group: string;
  status: string | null;
  columns: Record<string, string>;
  linkedItems: LinkedItem[];
};

export type ItemUpdate = {
  itemId: string;
  itemName: string;
  itemUrl: string;
  createdAt: string;
  bodyText: string;
};

export type BoardMeta = {
  id: string;
  name: string;
  groups: Array<{ id: string; title: string }>;
  columns: Array<{ id: string; title: string; type: string }>;
};

export type ItemPage = {
  items: BoardItem[];
  cursor: string | null;
  truncated: boolean;
};

export type MondayReadPort = {
  getAccountMap(): Promise<{
    workspaceId: string;
    workspaceName: string;
    boards: Array<{ key: BoardKey; id: string; name: string }>;
  }>;
  getBoardMeta(boardId: string): Promise<BoardMeta>;
  listItems(boardId: string): Promise<ItemPage>;
  listUpdates(boardId: string): Promise<ItemUpdate[]>;
};
