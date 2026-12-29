import { beforeAll, describe, expect, test } from "bun:test";

import {
  aliasesIn,
  aliasNameTrouble,
  aliasRunsTrouble,
  withAlias,
  withNewAlias,
  withoutAlias,
} from "@/lib/aliases";

import { seeded } from "../../../packages/cli/test/search/search";

const SHELL = new URL("../../../packages/cli/shell/", import.meta.url);
const OURS = await Bun.file(new URL("zshrc", SHELL)).text();

const FILE = String.raw`# mine
alias gs='git status -sb' # often
  alias ll="ls -lah"
alias v=nvim
alias say='echo it'\''s'
alias -g G='| grep'
alias a='x' b='y'
alias run="$HOME/bin/run"
# alias off='x'
eval "$(starship init zsh)"
`;

const NAMES = ["g", "gs", "..", "git-undo", "2x", "a:b"] as const;

const COMMANDS = [
  "git log --oneline -20",
  `it's "both"`,
  String.raw`echo '\''`,
  "'",
  "a # b",
  "$(rm -rf x) `y`",
  " two  spaces ",
] as const;

const zshSays = (text: string, name: string) =>
  Bun.spawnSync(
    ["zsh", "-f", "-c", `${text}\nprint -rn -- "$aliases[${name}]"`],
    {
      env: { HOME: "/nonexistent" },
    }
  ).stdout.toString();

const HAS_ZSH = Bun.which("zsh") !== null;

let said: readonly string[] = [];

beforeAll(() => {
  if (HAS_ZSH) {
    said = COMMANDS.map((runs) =>
      zshSays(withNewAlias("", { name: "x", runs }), "x")
    );
  }
});

describe("the short commands of a .zshrc", () => {
  test("are the lines that are one, and nothing else", () => {
    expect(aliasesIn(FILE)).toEqual([
      { line: 1, name: "gs", runs: "git status -sb" },
      { line: 2, name: "ll", runs: "ls -lah" },
      { line: 3, name: "v", runs: "nvim" },
      { line: 4, name: "say", runs: "echo it's" },
    ]);
  });

  test("change on their line, where what stands beside them stays", () => {
    const [first] = aliasesIn(FILE);

    const next = withAlias(FILE, {
      line: first?.line ?? 0,
      name: "st",
      runs: "git status -sb",
    });

    expect(next).toBe(FILE.replace("alias gs=", "alias st="));
    expect(withAlias(FILE, { line: 2, name: "ll", runs: "ls" })).toBe(
      FILE.replace('alias ll="ls -lah"', "alias ll='ls'")
    );
    expect(withAlias(FILE, { line: 0, name: "ll", runs: "ls" })).toBe(FILE);
    expect(withoutAlias(FILE, 1)).toBe(
      FILE.replace("alias gs='git status -sb' # often\n", "")
    );
  });

  test("go under the last, or above the line that starts the prompt", () => {
    const gd = { name: "gd", runs: "git diff" };
    const line = "alias gd='git diff'\n";

    expect(withNewAlias(FILE, gd)).toBe(
      FILE.replace("# alias off", `${line}# alias off`)
    );
    expect(withNewAlias(OURS, gd)).toBe(
      OURS.replace(
        "(( $+commands[starship]",
        () => `${line}(( $+commands[starship]`
      )
    );
    expect(withNewAlias("", gd)).toBe(line);
    expect(withNewAlias("x=1", gd)).toBe(`x=1\n${line}`);
    expect(withNewAlias("if y; then\n  alias a='b'\nfi\n", gd)).toBe(
      `if y; then\n  alias a='b'\nfi\n${line}`
    );
  });

  test.each(Array.from({ length: 200 }, (_, seed) => [seed]))(
    "read back as they were written: seed %d",
    (seed) => {
      const random = seeded(seed);
      const alias = { name: random.pick(NAMES), runs: random.pick(COMMANDS) };
      const file = random.pick([FILE, OURS, "", "a=1\r\nalias b='c'\r\n"]);
      const next = withNewAlias(file, alias);
      const added = aliasesIn(next).findLast(({ name }) => name === alias.name);

      expect(aliasesIn(next)).toHaveLength(aliasesIn(file).length + 1);
      expect(aliasesIn(next)).toContainEqual({
        ...alias,
        line: added?.line ?? -1,
      });
      expect(withoutAlias(next, added?.line ?? -1).length).toBeLessThan(
        next.length
      );
    }
  );

  test.if(HAS_ZSH)("say to zsh what the page says they do", () => {
    expect(said).toEqual(COMMANDS);
  });

  test("have a name and a command", () => {
    expect(NAMES.map(aliasNameTrouble)).toEqual(NAMES.map(() => null));
    expect(
      ["", "a b", "a=b", "-x", "a;b", "$x", "é"].map(aliasNameTrouble)
    ).not.toContain(null);
    expect(COMMANDS.map(aliasRunsTrouble)).toEqual(COMMANDS.map(() => null));
    expect(["", "  ", "a\nb", "a\u2028b"].map(aliasRunsTrouble)).not.toContain(
      null
    );
  });
});
