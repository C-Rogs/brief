/** GraphQL documents that are not a single `query` operation are forbidden. */

export function assertReadOnlyDocument(document: string): void {
  const stripped = document
    .replace(/#[^\n]*/g, "")
    .replace(/"""[\s\S]*?"""/g, "")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .trim();

  if (/^\s*mutation\b/i.test(stripped) || /^\s*subscription\b/i.test(stripped)) {
    throw new Error("Read-only client: mutations and subscriptions are forbidden");
  }

  if (!/^(query\b|\{)/i.test(stripped)) {
    throw new Error("Read-only client: document must be a GraphQL query");
  }

  if (/\bmutation\b/i.test(stripped)) {
    throw new Error("Read-only client: mutations and subscriptions are forbidden");
  }
}

export function assertBoardAllowed(boardId: string, allow: ReadonlySet<string>): void {
  if (!allow.has(String(boardId))) {
    throw new Error(`Board ${boardId} is not in the Acme allowlist`);
  }
}

export function itemUrl(accountSlug: string, boardId: string, itemId: string): string {
  return `https://${accountSlug}.monday.com/boards/${boardId}/pulses/${itemId}`;
}
