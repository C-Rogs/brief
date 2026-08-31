import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scoreBrief, type RubricFacts } from "./rubric";

const dir = dirname(fileURLToPath(import.meta.url));
const golden = join(dir, "golden");

type GoldenJson = {
  id: string;
  expect: "pass" | "fail";
  facts: RubricFacts;
  markdown: string;
};

describe("golden json fixtures", () => {
  for (const file of readdirSync(golden).filter((f) => f.endsWith(".json"))) {
    it(file, () => {
      const fixture = JSON.parse(readFileSync(join(golden, file), "utf8")) as GoldenJson;
      const result = scoreBrief(fixture.markdown, fixture.facts);
      if (fixture.expect === "pass") {
        expect(result.failures, result.failures.join("\n")).toEqual([]);
        expect(result.pass).toBe(true);
      } else {
        expect(result.pass).toBe(false);
        expect(result.failures.length).toBeGreaterThan(0);
      }
    });
  }
});
