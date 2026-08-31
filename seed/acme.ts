import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKSPACE = "Acme Implement";
const HERE = dirname(fileURLToPath(import.meta.url));
const IDS_PATH = join(HERE, "acme-ids.json");

type Ids = {
  workspaceId: string;
  workspaceName: string;
  accountSlug: string;
  boards: Record<"plan" | "risks" | "integrations" | "decisions", { id: string; name: string }>;
};

class RateLimitError extends Error {
  constructor() {
    super("monday rate-limited this IP");
    this.name = "RateLimitError";
  }
}

function sleep(ms: number): void {
  execFileSync("sleep", [String(ms / 1000)]);
}

function mcli(kind: "query" | "mutation", document: string, attempt = 0): unknown {
  const raw = execFileSync("mcli-demo", [kind, document], {
    encoding: "utf8",
    maxBuffer: 12_000_000,
  });
  if (raw.includes("temporarily blocked") || raw.includes("Suspicious activity")) {
    if (attempt >= 6) throw new RateLimitError();
    const wait = 20_000 * (attempt + 1);
    console.warn(`rate limited; waiting ${wait / 1000}s`);
    sleep(wait);
    return mcli(kind, document, attempt + 1);
  }
  const start = raw.search(/\{[\s]*"(data|errors)"/);
  if (start < 0) {
    throw new Error(`non-JSON mcli output: ${raw.slice(0, 180).replaceAll("\n", " ")}`);
  }
  const parsed = JSON.parse(raw.slice(start)) as { data?: unknown; errors?: unknown };
  if (parsed.errors) throw new Error(`${kind} errors: ${JSON.stringify(parsed.errors)}`);
  return parsed.data;
}

function q<T>(document: string): T {
  return mcli("query", document) as T;
}

function mut<T>(document: string): T {
  sleep(350);
  return mcli("mutation", document) as T;
}

function esc(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");
}

function findWorkspace(): { id: string; name: string } | null {
  const data = q<{ boards: Array<{ workspace: { id: string; name: string } | null }> }>(
    `{ boards(limit: 50) { workspace { id name } } }`,
  );
  for (const b of data.boards) {
    if (b.workspace?.name === WORKSPACE) return b.workspace;
  }
  const listed = q<{ workspaces?: Array<{ id: string; name: string }> }>(
    `{ workspaces(limit: 100) { id name } }`,
  );
  return listed.workspaces?.find((w) => w.name === WORKSPACE) ?? null;
}

function boardsInWorkspace(workspaceId: string): Array<{ id: string; name: string }> {
  const data = q<{ boards: Array<{ id: string; name: string }> }>(
    `{ boards(workspace_ids: [${workspaceId}], limit: 50) { id name } }`,
  );
  return data.boards;
}

function createWorkspace(): { id: string; name: string } {
  const data = mut<{ create_workspace: { id: string; name: string } }>(
    `mutation { create_workspace(name: "${esc(WORKSPACE)}", kind: open, description: "Fake manufacturing customer mid-implementation. Brief demo seed.") { id name } }`,
  );
  return data.create_workspace;
}

function createBoard(workspaceId: string, name: string): string {
  const data = mut<{ create_board: { id: string } }>(
    `mutation { create_board(board_name: "${esc(name)}", board_kind: public, workspace_id: ${workspaceId}) { id } }`,
  );
  return data.create_board.id;
}

function boardState(boardId: string): {
  columns: Array<{ id: string; title: string; type: string }>;
  groups: Array<{ id: string; title: string }>;
  items: Array<{ id: string; name: string }>;
} {
  const data = q<{
    boards: Array<{
      columns: Array<{ id: string; title: string; type: string }>;
      groups: Array<{ id: string; title: string }>;
      items_page: { items: Array<{ id: string; name: string }> };
    }>;
  }>(
    `{ boards(ids: [${boardId}]) { columns { id title type } groups { id title } items_page(limit: 50) { items { id name } } } }`,
  );
  const board = data.boards[0];
  return { columns: board.columns, groups: board.groups, items: board.items_page.items };
}

function ensureGroup(boardId: string, title: string, existing: Array<{ id: string; title: string }>): string {
  const found = existing.find((g) => g.title === title);
  if (found) return found.id;
  const data = mut<{ create_group: { id: string; title: string } }>(
    `mutation { create_group(board_id: ${boardId}, group_name: "${esc(title)}") { id title } }`,
  );
  existing.push({ id: data.create_group.id, title });
  return data.create_group.id;
}

function ensureStatusColumn(boardId: string, columns: Array<{ id: string; title: string; type: string }>): string {
  const found = columns.find((c) => c.type === "status");
  if (found) return found.id;
  const data = mut<{ create_column: { id: string } }>(
    `mutation { create_column(board_id: ${boardId}, title: "Status", column_type: status) { id } }`,
  );
  columns.push({ id: data.create_column.id, title: "Status", type: "status" });
  return data.create_column.id;
}

function ensureRelationColumn(
  risksId: string,
  planId: string,
  columns: Array<{ id: string; title: string; type: string }>,
): string {
  const found = columns.find((c) => c.type === "board_relation" || c.type === "board-relation");
  if (found) return found.id;
  const defaults = esc(JSON.stringify({ boardIds: [Number(planId)] }));
  const data = mut<{ create_column: { id: string } }>(
    `mutation { create_column(board_id: ${risksId}, title: "Linked work", column_type: board_relation, defaults: "${defaults}") { id } }`,
  );
  columns.push({ id: data.create_column.id, title: "Linked work", type: "board_relation" });
  return data.create_column.id;
}

function ensureItem(boardId: string, groupId: string, name: string, existing: Map<string, string>): { id: string; created: boolean } {
  const found = existing.get(name);
  if (found) return { id: found, created: false };
  const data = mut<{ create_item: { id: string } }>(
    `mutation { create_item(board_id: ${boardId}, group_id: "${esc(groupId)}", item_name: "${esc(name)}") { id } }`,
  );
  existing.set(name, data.create_item.id);
  return { id: data.create_item.id, created: true };
}

function setStatus(boardId: string, itemId: string, columnId: string, label: string): void {
  const values = esc(JSON.stringify({ [columnId]: { label } }));
  mut(
    `mutation { change_multiple_column_values(board_id: ${boardId}, item_id: ${itemId}, column_values: "${values}") { id } }`,
  );
}

function createUpdate(itemId: string, body: string): void {
  mut(`mutation { create_update(item_id: ${itemId}, body: "${esc(body)}") { id } }`);
}

function linkItems(risksId: string, columnId: string, riskItemId: string, planItemId: string): void {
  const values = esc(JSON.stringify({ [columnId]: { item_ids: [Number(planItemId)] } }));
  mut(
    `mutation { change_multiple_column_values(board_id: ${risksId}, item_id: ${riskItemId}, column_values: "${values}") { id } }`,
  );
}

const PLAN: Array<{ group: string; name: string; status: string | null }> = [
  { group: "Discovery", name: "Kickoff and success criteria", status: "Done" },
  { group: "Discovery", name: "Current-state process map (stamping + assembly)", status: "Done" },
  { group: "Build", name: "SAP material master mapping", status: "Working on it" },
  { group: "Build", name: "Shop-floor tablet rollout (12 stations)", status: "Stuck" },
  { group: "Build", name: "MES cutover runbook", status: "Working on it" },
  { group: "Build", name: "QC hold workflow in LIMS", status: null },
  { group: "Build", name: "EDI 850 vendor onboarding", status: "Working on it" },
  { group: "Build", name: "Salesforce CPQ quote-to-order", status: "Stuck" },
  { group: "UAT", name: "UAT cycle 1 (assembly line A)", status: null },
  { group: "Go-live", name: "Cutover window (Thanksgiving shutdown)", status: null },
  { group: "Go-live", name: "Training for shift leads", status: "Working on it" },
  { group: "Go-live", name: "Hypercare staffing", status: null },
];

const RISKS: Array<{ name: string; status: string; linkTo: string }> = [
  { name: "High: SAP sandbox refresh slipped", status: "Stuck", linkTo: "SAP material master mapping" },
  { name: "High: Tablet vendor lead time", status: "Stuck", linkTo: "Shop-floor tablet rollout (12 stations)" },
  { name: "Medium: CPQ mapping gaps on configurable SKUs", status: "Working on it", linkTo: "Salesforce CPQ quote-to-order" },
  { name: "Medium: UAT overlapping peak season", status: "Working on it", linkTo: "UAT cycle 1 (assembly line A)" },
  { name: "High: Single MES integration engineer", status: "Stuck", linkTo: "MES cutover runbook" },
  { name: "Low: Okta group push delay", status: "Working on it", linkTo: "Training for shift leads" },
];

const INTEGRATIONS: Array<{ name: string; status: string | null }> = [
  { name: "SAP S/4HANA", status: "Working on it" },
  { name: "Salesforce CPQ", status: "Stuck" },
  { name: "Shop-floor MES", status: "Working on it" },
  { name: "EDI 850 (inbound)", status: "Working on it" },
  { name: "Quality LIMS", status: null },
  { name: "Okta SSO", status: "Working on it" },
];

const DECISIONS: Array<{ name: string; status: string | null; update?: string }> = [
  {
    name: "Thanksgiving shutdown is the cutover window",
    status: "Done",
    update: "Plant confirmed a 4-day freeze. No other window this quarter.",
  },
  {
    name: "Tablets are ruggedized Android, not Windows",
    status: "Done",
    update: "IT will image 12 units against the MES client. Windows kiosk quote declined.",
  },
  { name: "CPQ phase 1 is standard SKUs only", status: "Done" },
  { name: "LIMS out of scope for go-live", status: "Working on it" },
  {
    name: "Hypercare is 2 weeks 24/5, not 24/7",
    status: "Done",
    update: "Night shift has a pager, not a war room.",
  },
  { name: "No custom MES screens in phase 1", status: "Done" },
];

function fill(
  boardId: string,
  rows: Array<{ group: string; name: string; status: string | null }>,
): Map<string, string> {
  const state = boardState(boardId);
  const statusCol = ensureStatusColumn(boardId, state.columns);
  const itemIds = new Map(state.items.map((i) => [i.name, i.id]));
  for (const row of rows) {
    const groupId = ensureGroup(boardId, row.group, state.groups);
    const { id, created } = ensureItem(boardId, groupId, row.name, itemIds);
    if (created && row.status) {
      try {
        setStatus(boardId, id, statusCol, row.status);
      } catch (err) {
        console.warn(`status skip ${row.name}:`, err instanceof Error ? err.message : err);
      }
    }
  }
  return itemIds;
}

function writeIds(ids: Ids): void {
  writeFileSync(IDS_PATH, `${JSON.stringify(ids, null, 2)}\n`);
}

function main(): void {
  const me = q<{ me: { account: { slug: string } } }>(`{ me { account { slug } } }`);
  if (me.me.account.slug !== "cameron") {
    throw new Error(`Refusing to seed account ${me.me.account.slug}`);
  }

  const workspace = findWorkspace() ?? createWorkspace();
  console.log(`workspace ${workspace.id} ${workspace.name}`);

  const current = boardsInWorkspace(workspace.id);
  const byName = new Map(current.map((b) => [b.name, b.id]));
  const names = {
    plan: "Implementation Plan",
    risks: "Risks",
    integrations: "Integrations",
    decisions: "Decisions",
  } as const;

  const ids: Ids = {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    accountSlug: "cameron",
    boards: {
      plan: { id: byName.get(names.plan) ?? createBoard(workspace.id, names.plan), name: names.plan },
      risks: { id: byName.get(names.risks) ?? createBoard(workspace.id, names.risks), name: names.risks },
      integrations: {
        id: byName.get(names.integrations) ?? createBoard(workspace.id, names.integrations),
        name: names.integrations,
      },
      decisions: {
        id: byName.get(names.decisions) ?? createBoard(workspace.id, names.decisions),
        name: names.decisions,
      },
    },
  };
  writeIds(ids);

  const planItems = fill(
    ids.boards.plan.id,
    PLAN.map((p) => ({ group: p.group, name: p.name, status: p.status })),
  );
  fill(
    ids.boards.integrations.id,
    INTEGRATIONS.map((p) => ({ group: "Systems", name: p.name, status: p.status })),
  );
  const decisionItems = fill(
    ids.boards.decisions.id,
    DECISIONS.map((p) => ({ group: "Log", name: p.name, status: p.status })),
  );
  const riskItems = fill(
    ids.boards.risks.id,
    RISKS.map((p) => ({ group: "Open", name: p.name, status: p.status })),
  );

  const decisionDump = q<{
    boards: Array<{ items_page: { items: Array<{ name: string; updates: Array<{ id: string }> }> } }>;
  }>(
    `{ boards(ids: [${ids.boards.decisions.id}]) { items_page(limit: 50) { items { name updates(limit: 1) { id } } } } }`,
  );
  const alreadyUpdated = new Set(
    (decisionDump.boards[0]?.items_page.items ?? [])
      .filter((item) => (item.updates ?? []).length > 0)
      .map((item) => item.name),
  );
  for (const row of DECISIONS) {
    if (!row.update) continue;
    if (alreadyUpdated.has(row.name)) continue;
    const id = decisionItems.get(row.name);
    if (id) {
      try {
        createUpdate(id, row.update);
      } catch (err) {
        console.warn(`update skip ${row.name}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  const riskState = boardState(ids.boards.risks.id);
  const relationId = ensureRelationColumn(ids.boards.risks.id, ids.boards.plan.id, riskState.columns);
  for (const row of RISKS) {
    const riskId = riskItems.get(row.name);
    const planId = planItems.get(row.linkTo);
    if (riskId && planId) {
      try {
        linkItems(ids.boards.risks.id, relationId, riskId, planId);
      } catch (err) {
        console.warn(`link skip ${row.name}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  writeIds(ids);
  console.log("Seeded Acme Implement.");
  console.log(JSON.stringify(ids, null, 2));
}

main();
