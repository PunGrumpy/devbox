import { describe, expect, test } from "bun:test";

import type { SetRow, Shelf } from "@/lib/dotfiles";
import { createSetNames } from "@/lib/dotfiles-names";
import { promptOf } from "@/lib/dotfiles-prompt";
import { standingsOf, standingText } from "@/lib/dotfiles-standing";

import { machine } from "./support/machine";

const file = (path: string, text: string) => ({ path, text, runs: false });

const TOML = ".config/starship.toml";
const OTHER_TOML = ".config/starship/config.toml";

const DEVBOX = [
  file(TOML, "devbox's"),
  file(".zshrc", 'eval "$(starship init zsh)"\n'),
];

const START = 'eval "$(starship init zsh)"\n';

describe("what draws the prompt of a set", () => {
  test.each([
    ["devbox's for a set with neither file", [], "devbox's", TOML],
    ["the set's own", [file(TOML, "mine")], "mine", TOML],
    [
      "the first place Starship looks at",
      [file(TOML, "second"), file(OTHER_TOML, "first")],
      "first",
      OTHER_TOML,
    ],
    [
      "the one the shell names",
      [
        file(TOML, "not this"),
        file("prompts/work.toml", "this"),
        file(".zshenv", 'export STARSHIP_CONFIG="$HOME/prompts/work.toml"\n'),
      ],
      "this",
      "prompts/work.toml",
    ],
    [
      "one the set does not hold",
      [file(".zshrc", `STARSHIP_CONFIG=~/gone.toml\n${START}`)],
      null,
      "gone.toml",
    ],
  ] as const)("is Starship, with %s", (_, files, text, path) => {
    expect(promptOf(files, DEVBOX)).toMatchObject({
      path,
      text,
      kind: "starship",
    });
  });

  test.each([
    ["Powerlevel10k", `${START}source ~/.p10k.zsh\n`],
    ["Starship", `source ~/.p10k.zsh\n${START}`],
    ["Starship", `${START}# source ~/.p10k.zsh\n`],
    ["Oh My Zsh", 'source "$ZSH/oh-my-zsh.sh"\n'],
    ["Oh My Posh", 'eval "$(oh-my-posh init zsh)"\n'],
    ["A line of its own", "PROMPT='%~ %# '\n"],
    ["zsh", "alias a=b\n"],
    ["zsh", ""],
  ])("is %s, by the last line that starts one: %j", (by, text) => {
    const prompt = promptOf([file(".zshrc", text)], DEVBOX);

    expect(prompt.kind === "other" ? prompt.by : "Starship").toBe(by);
  });
});

const version = (n: number) => ({
  n,
  at: null,
  by: null,
  bytes: 1,
  files: 1,
  hash: `hash-${n}`,
  what: "",
});

const SET: SetRow = {
  id: "a",
  kind: "own",
  name: "Work",
  versions: [version(12), version(11), version(8)],
};

const machineAt = (name: string, hash: string, set = "a") => ({
  at: "2026-01-01T00:00:00.000Z",
  hash,
  name,
  set,
});

const SHELF: Shelf = {
  canSave: true,
  machines: [
    machineAt("box-1", "hash-12"),
    machineAt("cloud-2", "hash-8"),
    machineAt("old-3", "hash-1"),
    machineAt("other-4", "hash-12", "b"),
  ],
  sets: [SET],
};

describe("the machines that use a set", () => {
  test("stand to its newest version, the furthest behind first", () => {
    expect(
      standingsOf(SET, SHELF, []).map((standing) => [
        standing.name,
        standingText(standing),
      ])
    ).toEqual([
      ["old-3", "An older version"],
      ["cloud-2", "Version 8, 2 behind"],
      ["box-1", "Newest"],
    ]);
  });

  test("say what changed of what they were given, which is not the version's own hash where lists came with it", () => {
    const had = machineAt("box-1", "hash-12");

    const changed = (given: string | undefined, hash: string) => {
      const box = machine("box-1", {
        dotfiles: {
          hash,
          changed: [TOML],
          hub: null,
          later: false,
          more: 2,
          own: [],
          set: SET.id,
          version: 10,
        },
      });

      const shelf = {
        ...SHELF,
        machines: [given === undefined ? had : { ...had, given }],
      } satisfies Shelf;

      return standingsOf(SET, shelf, [box]).map(standingText);
    };

    expect(changed(undefined, had.hash)).toEqual([
      "Newest, 3 files changed there",
    ]);
    expect(changed("with-lists", "with-lists")).toEqual([
      "Newest, 3 files changed there",
    ]);
    expect(changed("with-lists", had.hash)).toEqual(["Newest"]);
  });
});

describe("what the sets are called", () => {
  test("is told once for each change", () => {
    const names = createSetNames();
    let told = 0;

    names.subscribe(() => {
      told += 1;
    });

    names.know([SET]);
    names.know([SET]);
    expect(told).toBe(1);
    names.know([{ id: "a", name: "Home" }]);
    expect(told).toBe(2);
    expect(names.getState().get("a")).toBe("Home");
    expect(names.getState().get("devbox")).toBe("devbox");
  });

  test("is let go of with a set that the hub no longer keeps", () => {
    const names = createSetNames();
    let heard = 0;
    names.subscribe(() => {
      heard += 1;
    });

    names.know([
      { id: "a1", name: "Work" },
      { id: "b2", name: "Servers" },
    ]);
    names.know([{ id: "b2", name: "Servers" }]);
    names.know([{ id: "b2", name: "Servers" }]);

    expect([...names.getState()]).toEqual([
      ["devbox", "devbox"],
      ["b2", "Servers"],
    ]);
    expect(heard).toBe(2);
  });
});
