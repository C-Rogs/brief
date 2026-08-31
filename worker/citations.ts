const ITEM_URL = /https:\/\/[a-z0-9.-]+\.monday\.com\/boards\/\d+\/pulses\/\d+/gi;

export type CitationWarning = { line: number; reason: string; text: string };

export function claimLines(markdown: string): Array<{ line: number; text: string }> {
  return markdown.split(/\r?\n/).flatMap((text, i) => {
    const trimmed = text.trim();
    if (!trimmed) return [];
    if (/^#{1,6}\s/.test(trimmed)) return [];
    if (/^[-*]{3,}$/.test(trimmed)) return [];
    if (/^```/.test(trimmed)) return [];
    if (trimmed.startsWith(">")) return [];
    return [{ line: i + 1, text: trimmed }];
  });
}

export function citationWarnings(markdown: string, accountHost: string): CitationWarning[] {
  const hostNeedle = `https://${accountHost}/boards/`;
  const warnings: CitationWarning[] = [];
  for (const { line, text } of claimLines(markdown)) {
    const urls = text.match(ITEM_URL) ?? [];
    if (!text.includes(hostNeedle) && urls.length === 0) {
      warnings.push({ line, reason: "missing-citation", text });
    }
  }
  return warnings;
}

export function appendWarnings(markdown: string, warnings: CitationWarning[]): string {
  if (warnings.length === 0) return markdown;
  const block = [
    "> Generator warning: citation check failed. Edit before sharing.",
    ...warnings.map((w) => `> - L${w.line} ${w.reason}: ${w.text.slice(0, 160)}`),
    "",
    markdown,
  ].join("\n");
  return block;
}
