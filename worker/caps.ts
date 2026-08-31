export const CAPS = {
  maxToolSteps: 8,
  maxMondayCalls: 12,
  itemsPageLimit: 25,
  maxItemPages: 2,
  maxQueryComplexity: 50_000,
  maxUpdatesPerItem: 5,
  maxToolResultBytes: 8_192,
} as const;

export class CapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapError";
  }
}

export function capItems<T>(items: T[], maxBytes: number): { items: T[]; truncated: boolean } {
  const out: T[] = [];
  for (const item of items) {
    const next = [...out, item];
    if (JSON.stringify(next).length > maxBytes) {
      return { items: out, truncated: true };
    }
    out.push(item);
  }
  return { items: out, truncated: false };
}

export class CallBudget {
  mondayCalls = 0;
  toolSteps = 0;

  takeMondayCall(): void {
    this.mondayCalls += 1;
    if (this.mondayCalls > CAPS.maxMondayCalls) {
      throw new CapError(`monday call cap (${CAPS.maxMondayCalls}) exceeded`);
    }
  }

  takeToolStep(): void {
    this.toolSteps += 1;
    if (this.toolSteps > CAPS.maxToolSteps) {
      throw new CapError(`tool step cap (${CAPS.maxToolSteps}) exceeded`);
    }
  }
}
