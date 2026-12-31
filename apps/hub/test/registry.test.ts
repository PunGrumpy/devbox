import { describe, expect, test } from "bun:test";

import { isListedTool } from "@/lib/recipe";
import { listFrom } from "@/registry/list";
import list from "@/registry/tools.json";

import { isToolWord, notATool } from "../../../packages/machine/src/tool-id";

interface Row {
  readonly aliases?: readonly string[];
  readonly backends: readonly string[];
  readonly bins?: readonly string[];
  readonly description?: string;
  readonly short: string;
}

const row = (short: string, over: Partial<Row> = {}) =>
  ({
    backends: [`aqua:acme/${short}`],
    bins: [short],
    description: `What ${short} is`,
    short,
    ...over,
  }) satisfies Row;

const read = (...rows: readonly Row[]) =>
  listFrom("2026.12.20", JSON.stringify(rows));

describe("the list made of mise's registry", () => {
  test("has each tool once, by the name that is not a second one of itself", () => {
    const { tools } = read(
      row("rg", { aliases: ["rg"], bins: ["rg"] }),
      row("ripgrep", { aliases: ["rg"], bins: ["rg"] })
    );

    expect(tools).toEqual([
      {
        about: "What ripgrep is",
        commands: ["rg"],
        id: "ripgrep",
        names: ["rg"],
      },
    ]);
  });

  test("leaves out what devbox installs itself, and names apart what mise needs a plugin for", () => {
    const { plugins, tools } = read(
      row("gh"),
      row("claude"),
      row("node"),
      row("zoxide"),
      row("lua", { backends: ["vfox:acme/lua"] }),
      row("clojure", { backends: ["asdf:acme/clojure", "aqua:acme/clojure"] }),
      row("bare", { backends: [] })
    );

    expect(tools.map(({ id }) => id)).toEqual(["zoxide"]);
    expect(plugins).toEqual(["bare", "clojure", "lua"]);
  });

  test("is the same for the same registry, whatever the order of its rows, with a sentence on one line and no :name: of a picture before it", () => {
    const rows = [
      row("b", { bins: ["y", "x"], description: ":dog: Two\n lines  " }),
      { backends: ["aqua:acme/a"], short: "a" },
    ];

    expect(read(...rows)).toEqual(read(...rows.toReversed()));
    expect(read(...rows).tools).toEqual([
      { about: "", commands: [], id: "a", names: [] },
      { about: "Two lines", commands: ["x", "y"], id: "b", names: [] },
    ]);
  });
});

describe("the list in the repo", () => {
  const ids = list.tools.map(({ id }) => id);

  test("holds mise's tools, in order, each once under one name", () => {
    const names = list.tools.flatMap((tool) => [tool.id, ...tool.names]);

    expect(ids.length).toBeGreaterThan(900);
    expect(ids).toEqual([...new Set(ids)].toSorted());
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  });

  test("holds none that a machine would refuse", () => {
    const plugins = new Set(list.plugins);

    expect(plugins.size).toBeGreaterThan(0);
    expect(
      ids.filter((id) => !isToolWord(id) || isListedTool(id) || plugins.has(id))
    ).toEqual([]);
    expect(ids.filter((id) => notATool(id) !== undefined)).toEqual([]);
  });

  test("says what each is, on one line", () => {
    expect(
      list.tools.filter(
        ({ about }) =>
          about === "" || about !== about.trim() || /\n/u.test(about)
      )
    ).toEqual([]);
  });
});
