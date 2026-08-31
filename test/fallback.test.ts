import { describe, expect, it } from "vitest";
import { scoreBrief } from "../evals/rubric";
import { draftFromToolPayloads } from "../worker/fallback";

describe("deterministic cited brief", () => {
  it("passes the rubric using only tool payloads", () => {
    const markdown = draftFromToolPayloads({
      plan: {
        byStatus: { Done: 2, Stuck: 1 },
        items: [
          {
            name: "Kickoff",
            status: "Done",
            group: "Discovery",
            url: "https://cameron.monday.com/boards/1/pulses/11",
          },
          {
            name: "Shop-floor tablet rollout (12 stations)",
            status: "Stuck",
            group: "Build",
            url: "https://cameron.monday.com/boards/1/pulses/12",
          },
        ],
      },
      risks: {
        items: [
          {
            name: "High: Tablet vendor lead time",
            status: "Stuck",
            url: "https://cameron.monday.com/boards/2/pulses/21",
            linked: [
              {
                name: "Shop-floor tablet rollout (12 stations)",
                url: "https://cameron.monday.com/boards/1/pulses/12",
              },
            ],
          },
        ],
      },
      integrations: {
        items: [
          {
            name: "SAP S/4HANA",
            status: "Working on it",
            url: "https://cameron.monday.com/boards/3/pulses/31",
          },
        ],
      },
      updates: {
        updates: [
          {
            itemName: "Thanksgiving shutdown is the cutover window",
            itemUrl: "https://cameron.monday.com/boards/4/pulses/41",
            bodyText: "Plant confirmed a 4-day freeze.",
          },
        ],
      },
    });

    const numbers = markdown.match(/\d+(?:\.\d+)?/g) ?? [];
    const result = scoreBrief(markdown, {
      accountHost: "cameron.monday.com",
      allowedNumbers: [...new Set(numbers.map(Number))],
      requiredHeadings: ["Plan health", "Risks", "Integration catalog", "Recent decisions"],
    });
    expect(result.failures, result.failures.join("\n")).toEqual([]);
  });
});
