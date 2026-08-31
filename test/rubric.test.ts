import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import facts from "../evals/facts.json";
import { scoreBrief } from "../evals/rubric";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../evals/golden");

describe("brief rubric", () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    it(file, () => {
      const markdown = readFileSync(join(dir, file), "utf8");
      const result = scoreBrief(markdown, facts);
      if (file.startsWith("pass-")) {
        expect(result.failures, result.failures.join("\n")).toEqual([]);
        expect(result.pass).toBe(true);
      } else {
        expect(result.pass).toBe(false);
        expect(result.failures.length).toBeGreaterThan(0);
      }
    });
  }

  it("fails a fixture that invents ARR", () => {
    const markdown = readFileSync(join(dir, "fail-invented-arr.md"), "utf8");
    const result = scoreBrief(markdown, facts);
    expect(result.failures.join(" ")).toMatch(/ARR|invented-money|forbidden/i);
  });
});
