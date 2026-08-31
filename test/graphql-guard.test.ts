import { describe, expect, it } from "vitest";
import { assertBoardAllowed, assertReadOnlyDocument } from "../worker/monday/graphql-guard";

describe("read-only GraphQL guard", () => {
  it("allows a query", () => {
    expect(() => assertReadOnlyDocument("query { me { name } }")).not.toThrow();
  });

  it("allows a shorthand query", () => {
    expect(() => assertReadOnlyDocument("{ me { name } }")).not.toThrow();
  });

  it("rejects mutations", () => {
    expect(() => assertReadOnlyDocument("mutation { create_item { id } }")).toThrow(/Read-only/);
  });
});

describe("board allowlist", () => {
  it("rejects boards outside Acme", () => {
    expect(() => assertBoardAllowed("999", new Set(["1001"]))).toThrow(/allowlist/);
  });
});
