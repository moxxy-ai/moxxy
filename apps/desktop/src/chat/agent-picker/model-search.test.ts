import { describe, expect, it } from "vitest";
import { matchesModelQuery } from "./model-search";

const ids = [
  "openai/gpt-6-luna",
  "openai/gpt-6-luna-fast",
  "anthropic/claude-haiku-5.5",
  "google/gemini-2.5-flash-lite",
];
const find = (query: string) =>
  ids.filter((id) => matchesModelQuery(id, query));

describe("matchesModelQuery", () => {
  it("keeps every model while the query is empty", () => {
    expect(find("  ")).toEqual(ids);
  });

  it("finds a model by any part of its name, ignoring case", () => {
    expect(find("luna")).toEqual([
      "openai/gpt-6-luna",
      "openai/gpt-6-luna-fast",
    ]);
    expect(find("ANTHROPIC")).toEqual(["anthropic/claude-haiku-5.5"]);
    expect(find("5.5")).toEqual(["anthropic/claude-haiku-5.5"]);
  });

  it("needs every typed part, in any order and with any separator", () => {
    expect(find("fast luna")).toEqual(["openai/gpt-6-luna-fast"]);
    expect(find("gemini/lite")).toEqual(["google/gemini-2.5-flash-lite"]);
    expect(find("haiku gemini")).toEqual([]);
  });
});
