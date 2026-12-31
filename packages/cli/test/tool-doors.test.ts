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
import { Result } from "effect";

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

const DOORS: Readonly<
  Record<string, (tools: string) => Result.Result<unknown, string>>
> = {
  "the flag": parseToolsFlag,
  "devboxd's apply": (tools) => choicesOf({ ...LISTS, tools }),
  "devboxd's copy": (tools) => copyAskOf({ ...LISTS, tools }),
  "devbox copy, which reads what the copy wrote": (tools) => copied({ tools }),
  "devboxd's install": (tools) => installOf({ ...TARGET, tools }),
};

describe.each(Object.entries(DOORS))("%s", (_, door) => {
  test("takes a tool outside devbox's own list", () => {
    expect(Result.isSuccess(door("ripgrep"))).toBe(true);
    expect(Result.isSuccess(door("node,llama.cpp,1password"))).toBe(true);
  });

  test.each(NOT_NAMES)("refuses %p, beside a good name too", (word) => {
    expect(Result.isFailure(door(word))).toBe(true);
    expect(Result.isFailure(door(`node,${word}`))).toBe(true);
    expect(Result.isFailure(door(`${word},ripgrep`))).toBe(true);
  });

  test.each(TAKEN_ELSEWHERE)("refuses %s and says: %s", (word, says) => {
    const read = door(`node,${word}`);
    expect(Result.isFailure(read) ? read.failure : "").toContain(says);
  });

  test("refuses a list past its bound", () => {
    const many = Array.from({ length: 200 }, (__, i) => `tool-${1000 + i}`);
    expect(Result.isFailure(door(many.join(",")))).toBe(true);
    expect(Result.isSuccess(door(many.slice(0, 100).join(",")))).toBe(true);
  });
});

test("every agent and app is taken elsewhere, and none of devbox's own tools is", () => {
  expect(
    [...AGENT_IDS, ...APP_IDS].filter((id) => notATool(id) === undefined)
  ).toEqual([]);

  expect(TOOL_IDS.filter((id) => notATool(id) !== undefined)).toEqual([]);
});
