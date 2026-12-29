import { afterEach, describe, expect, test } from "bun:test";

import { applied, NOTHING } from "@/lib/dotfiles-draft";
import { forgetDrafts } from "@/lib/dotfiles-forget";
import { createDrafts, NEW_SET } from "@/lib/dotfiles-kept";
import { freeName, placeOf, readDropped, startSet } from "@/lib/dotfiles-start";

import { seeded } from "../../../packages/cli/test/search/search";
import {
  isSameName,
  MAX_FILE_BYTES,
  pathTrouble,
} from "../../../packages/machine/src/dotfiles";

const SETUP = "4a1f0c9e27b3";

const SEEDS = Array.from({ length: 100 }, (_, seed) => [seed]);

const NAMES = [
  "My dotfiles",
  "my DOTFILES",
  "My dotfiles 2",
  "My dotfiles 3",
  "My dotfiles 4",
  "Work",
] as const;

afterEach(() => {
  forgetDrafts(null);
});

describe("the name of a new set", () => {
  test.each(SEEDS)("is one that no set has: seed %d", (seed) => {
    const random = seeded(seed);

    const sets = Array.from({ length: random.int(7) }, () => ({
      name: random.pick(NAMES),
    }));

    const name = freeName(sets);

    expect(name).toStartWith("My dotfiles");
    expect(sets.some((set) => isSameName(set.name, name))).toBe(false);
  });
});

describe("where a file a person drops goes", () => {
  test.each([
    ["zshrc", ".zshrc"],
    [".zshrc", ".zshrc"],
    ["CLAUDE.md", "AGENTS.md"],
    ["starship.toml", ".config/starship.toml"],
    [".wezterm.lua", ".wezterm.lua"],
    ["notes.txt", ".config/notes.txt"],
  ])("%s goes to %s", (name, path) => {
    expect(placeOf(name)).toBe(path);
    expect(pathTrouble(path)).toBeNull();
  });
});

const asFolder = (name: string) => ({
  name,
  arrayBuffer: async () => {
    await Promise.resolve();
    throw new DOMException("no", "NotFoundError");
  },
  size: 4096,
});

describe("a file a person drops", () => {
  test("comes with what it says, and runs where it starts as a program does", async () => {
    const read = await readDropped([
      new File(["#!/bin/sh\necho hi\n"], "to-main"),
      new File(["\u{FEFF}true\r\n"], "zshrc"),
    ]);

    expect(
      read.map(({ path, runs, text, why }) => [path, runs, text, why])
    ).toEqual([
      [".config/to-main", true, "#!/bin/sh\necho hi\n", null],
      [".zshrc", false, "\u{FEFF}true\r\n", null],
    ]);
  });

  test("is not taken where no set may hold it, and says why", async () => {
    const read = await readDropped([
      new File([new Uint8Array([0xff, 0xfe, 0x00])], "photo"),
      new File(["a\0b"], "zeros"),
      new File(["x".repeat(MAX_FILE_BYTES + 1)], "large"),
      asFolder("folder"),
    ]);

    expect(read.map(({ why }) => why === null)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(read[0]?.why).toBe("it is not text");
    expect(read[2]?.why).toBe("it is over 256 KB");
    expect(read[3]?.why).toContain("no folder");
  });
});

describe("files started from others", () => {
  const drafts = createDrafts({
    account: () => "4242",
    delayMs: 60_000,
    page: () => new EventTarget(),
    storage: () => {
      throw new DOMException("no", "SecurityError");
    },
    wasIn: () => "",
  });

  const from = {
    agents: ["claude"],
    files: [
      { path: ".local/bin/go", runs: true, text: "#!/bin/sh\n" },
      { path: ".zshrc", runs: false, text: "true\n" },
    ],
    name: "My dotfiles",
    skills: ["acme-tools/agent-skills@write-tests"],
    tools: [],
  };

  test("take all of them to a setup the hub does not have yet", () => {
    startSet(drafts, NEW_SET, from);
    const draft = drafts.get(NEW_SET) ?? expect.unreachable();

    expect(draft.from).toBeNull();
    expect(applied(NOTHING, draft.edits)).toEqual(from);
  });

  test("take the files alone to one the hub has, which keeps its name and its lists", () => {
    startSet(drafts, SETUP, from);
    const draft = drafts.get(SETUP) ?? expect.unreachable();
    const own = { ...NOTHING, name: "Everyday", tools: ["node"] };

    expect(draft.from).toBe(0);
    expect(applied(own, draft.edits)).toEqual({ ...own, files: from.files });
  });
});
