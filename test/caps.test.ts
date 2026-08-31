import { describe, expect, it } from "vitest";
import { CAPS, CallBudget, capItems } from "../worker/caps";

describe("caps", () => {
  it("stops monday calls at the cap", () => {
    const b = new CallBudget();
    for (let i = 0; i < CAPS.maxMondayCalls; i++) b.takeMondayCall();
    expect(() => b.takeMondayCall()).toThrow(/monday call cap/);
  });

  it("stops tool steps at the cap", () => {
    const b = new CallBudget();
    for (let i = 0; i < CAPS.maxToolSteps; i++) b.takeToolStep();
    expect(() => b.takeToolStep()).toThrow(/tool step cap/);
  });

  it("refuses to keep a board-sized payload", () => {
    const huge = Array.from({ length: 400 }, (_, i) => ({ id: i, name: "x".repeat(40) }));
    const packed = capItems(huge, CAPS.maxToolResultBytes);
    expect(packed.truncated).toBe(true);
    expect(JSON.stringify(packed.items).length).toBeLessThanOrEqual(CAPS.maxToolResultBytes);
  });
});
