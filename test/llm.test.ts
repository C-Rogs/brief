import { describe, expect, it } from "vitest";
import { parseWorkersAi } from "../worker/llm";

describe("Workers AI response parser", () => {
  it("reads OpenAI-shaped choices", () => {
    const parsed = parseWorkersAi({
      choices: [
        {
          message: {
            content: "hello",
            tool_calls: [
              {
                id: "1",
                name: "get_account_map",
                type: "function",
                function: { name: "get_account_map", arguments: "{}" },
              },
            ],
          },
        },
      ],
    });
    expect(parsed.content).toBe("hello");
    expect(parsed.tool_calls[0]?.function.name).toBe("get_account_map");
  });

  it("reads Workers-native tool_calls", () => {
    const parsed = parseWorkersAi({
      response: "",
      tool_calls: [{ name: "list_risks", arguments: { foo: 1 } }],
    });
    expect(parsed.tool_calls[0]?.function.name).toBe("list_risks");
    expect(parsed.tool_calls[0]?.function.arguments).toBe('{"foo":1}');
  });
});
