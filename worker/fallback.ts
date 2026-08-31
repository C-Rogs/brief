type PlanItem = { name: string; status: string | null; group: string; url: string };
type RiskItem = {
  name: string;
  status: string | null;
  url: string;
  linked: Array<{ name: string; url: string }>;
};
type IntegrationItem = { name: string; status: string | null; url: string };
type UpdateItem = { itemName: string; itemUrl: string; bodyText: string };

function line(text: string, url: string): string {
  return `${text} ${url}`;
}

/** Deterministic cited brief from the same tool payloads Grok would see. */
export function draftFromToolPayloads(payloads: {
  plan?: { byStatus?: Record<string, number>; items?: PlanItem[]; truncated?: boolean };
  risks?: { items?: RiskItem[]; truncated?: boolean };
  integrations?: { items?: IntegrationItem[]; truncated?: boolean };
  updates?: { updates?: UpdateItem[] };
}): string {
  const planItems = payloads.plan?.items ?? [];
  const riskItems = payloads.risks?.items ?? [];
  const integrations = payloads.integrations?.items ?? [];
  const updates = payloads.updates?.updates ?? [];
  const firstPlan = planItems[0]?.url ?? "";

  const sections: string[] = ["# Plan health", ""];
  const byStatus = payloads.plan?.byStatus ?? {};
  const statusBits = Object.entries(byStatus).map(([label, n]) => `${n} ${label}`);
  if (statusBits.length && firstPlan) {
    sections.push(line(`Status counts from Implementation Plan: ${statusBits.join(", ")}.`, firstPlan));
  }
  if (payloads.plan?.truncated && firstPlan) {
    sections.push(line("Plan board read was truncated at the item-page cap.", firstPlan));
  }
  for (const item of planItems) {
    const status = item.status ?? "(empty)";
    sections.push(line(`${item.name} is ${status} in ${item.group || "ungrouped"}.`, item.url));
  }

  sections.push("", "# Risks", "");
  for (const item of riskItems) {
    const status = item.status ?? "(empty)";
    const linked = item.linked[0];
    if (linked) {
      sections.push(
        line(
          `${item.name} is ${status}, linked to ${linked.name}.`,
          `${item.url} ${linked.url}`,
        ),
      );
    } else {
      sections.push(line(`${item.name} is ${status}.`, item.url));
    }
  }

  sections.push("", "# Integration catalog", "");
  for (const item of integrations) {
    sections.push(line(`${item.name} is ${item.status ?? "(empty)"}.`, item.url));
  }

  sections.push("", "# Recent decisions", "");
  const seen = new Set<string>();
  for (const update of updates) {
    if (seen.has(update.itemUrl)) continue;
    seen.add(update.itemUrl);
    const body = update.bodyText?.trim();
    const text = body ? `${update.itemName}: ${body}` : update.itemName;
    sections.push(line(text, update.itemUrl));
  }
  if (updates.length === 0 && planItems[0]) {
    sections.push(line("No decision updates were returned.", firstPlan));
  }

  return sections.join("\n").trim() + "\n";
}
