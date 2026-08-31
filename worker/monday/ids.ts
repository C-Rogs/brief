import ids from "../../seed/acme-ids.json";

export type BoardKey = "plan" | "risks" | "integrations" | "decisions";

export type AcmeIds = {
  workspaceName: string;
  workspaceId: string;
  accountSlug: string;
  boards: Record<BoardKey, { id: string; name: string }>;
};

export const acmeIds = ids as AcmeIds;

export function allowlistedBoardIds(): string[] {
  return Object.values(acmeIds.boards)
    .map((b) => b.id)
    .filter(Boolean);
}

export function boardId(key: BoardKey): string {
  const id = acmeIds.boards[key].id;
  if (!id) throw new Error(`seed missing ${key} board id; run npm run seed`);
  return id;
}
