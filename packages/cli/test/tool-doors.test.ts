import { describe, expect, test } from "bun:test";

import { choicesOf } from "@devbox/daemon/apply.ts";
import { copyAskOf, readCopy } from "@devbox/daemon/copy.ts";
import { installOf } from "@devbox/daemon/install.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { notATool } from "@devbox/machine/tool-id.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { parseToolsFlag } from "@devbox/machine/tools.ts";
import { Option, Result } from "effect";

import { NOT_NAMES, TAKEN_ELSEWHERE } from "./support/not-tools.ts";

const LISTS = { agents: "claude", apps: "none", tools: "none" } as const;

const TARGET = {
  ...LISTS,
  user: "root",
  host: "edge-8.example.com",
  port: "22",
  name: "edge-8",
} as const;

const copied = (fields: Fields) =>
  readCopy(
    JSON.stringify({
      ...LISTS,
      skills: "none",
      accounts: "[]",
      restart: "no",
      ...fields,
    })
  );

const DOORS = {
  "the flag": (tools) => Result.getFailure(parseToolsFlag(tools)),
  "devboxd's apply": (tools) =>
    Result.getFailure(choicesOf({ ...LISTS, tools })),
  "devboxd's copy": (tools) =>
    Result.getFailure(copyAskOf({ ...LISTS, tools })),
  "devbox copy, which reads what the copy wrote": (tools) =>
    Result.getFailure(copied({ tools })),
  "devboxd's install": (tools) =>
    Result.getFailure(installOf({ ...TARGET, tools })),
} satisfies Readonly<Record<string, (tools: string) => Option.Option<string>>>;

describe.each(Object.entries(DOORS))("%s", (_, door) => {
  test("takes a tool outside devbox's own list", () => {
    expect(Option.isNone(door("ripgrep"))).toBe(true);
    expect(Option.isNone(door("node,llama.cpp,1password"))).toBe(true);
  });

  test.each(NOT_NAMES)("refuses %p, beside a good name too", (word) => {
    expect(Option.isSome(door(word))).toBe(true);
    expect(Option.isSome(door(`node,${word}`))).toBe(true);
    expect(Option.isSome(door(`${word},ripgrep`))).toBe(true);
  });

  test.each(TAKEN_ELSEWHERE)("refuses %s and says: %s", (word, says) => {
    expect(Option.getOrThrow(door(`node,${word}`))).toContain(says);
  });

  test("refuses a list past its bound", () => {
    const many = Array.from({ length: 200 }, (__, i) => `tool-${1000 + i}`);
    expect(Option.isSome(door(many.join(",")))).toBe(true);
    expect(Option.isNone(door(many.slice(0, 100).join(",")))).toBe(true);
  });
});

test("every agent and app is taken elsewhere, and none of devbox's own tools is", () => {
  expect(
    [...AGENT_IDS, ...APP_IDS].filter((id) => notATool(id) === undefined)
  ).toEqual([]);

  expect(TOOL_IDS.filter((id) => notATool(id) !== undefined)).toEqual([]);
});
