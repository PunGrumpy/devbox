import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { DEVBOX_DOTFILES } from "../src/hub/devbox-dotfiles.ts";
import {
  backOn,
  filesIn,
  putFiles,
  saysOn,
} from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";

const at = (m: FakeMachine, file: string) => path.join(m.home, file);

const oddlyNamed = () => {
  const m = makeMachine();
  const home = path.join(m.base, `it's "a" $HOME \`id\` \\ home`);
  mkdirSync(home, { mode: 0o700 });

  return Object.assign(m, { home });
};

const ALIASES = "alias one='echo set'\nalias two='echo set'\n";
const OWN = "alias two='echo own'\n";

describe.skipIf(Bun.which("zsh") === null)("zsh", () => {
  test("reads the set's, and a line below devbox's two wins", async () => {
    const m = oddlyNamed();
    write(at(m, ".zshrc"), OWN);
    await putFiles(m, [
      dotFile(".zshrc", ALIASES),
      dotFile(".zshenv", "export FROM_SET=yes\n"),
    ]);

    expect(saysOn(m, "zsh", "-dic", 'one; two; echo "$FROM_SET"')).toBe(
      "set\nown\nyes\n"
    );
  });

  test("starts clean as a login shell with devbox's own set, with and without its .zshenv", async () => {
    const m = oddlyNamed();
    mkdirSync(at(m, ".local/bin"), { recursive: true });
    const finds = ["zsh", "-lc", 'echo "$path[1]"'] as const;
    const { files } = DEVBOX_DOTFILES;
    await putFiles(m, files);
    expect(saysOn(m, ...finds)).toBe(`${m.home}/.local/bin\n`);

    await putFiles(
      m,
      files.filter((file) => file.path !== ".zshenv"),
      {},
      { n: 2 }
    );

    expect(saysOn(m, "zsh", "-lc", "echo clean")).toBe("clean\n");
  });
});

describe("bash", () => {
  test("reads the set's as a login shell and as one that is not, and own lines win", async () => {
    const m = oddlyNamed();
    write(at(m, ".bashrc"), OWN);
    write(at(m, ".profile"), "export OWN=yes\n");
    const before = filesIn(m.home);
    await putFiles(m, [
      dotFile(".bashrc", ALIASES),
      dotFile(".profile", "export OWN=no FROM_SET=yes\n"),
    ]);

    expect(
      saysOn(m, "bash", "--rcfile", at(m, ".bashrc"), "-ic", "alias one two")
    ).toContain("alias one='echo set'\nalias two='echo own'\n");
    expect(saysOn(m, "bash", "-lc", 'echo "$OWN $FROM_SET"')).toBe("yes yes\n");

    await backOn(m);
    expect(filesIn(m.home)).toEqual(before);
  });
});

describe("Git", () => {
  test("reads the set's, a value below it wins, and git config writes below it", async () => {
    const m = oddlyNamed();
    write(at(m, ".gitconfig"), "[user]\n\tname = Mona\n");
    await putFiles(m, [
      dotFile(".gitconfig", "[user]\n\tname = Set\n[alias]\n\tst = status\n"),
    ]);

    saysOn(m, "git", "config", "--global", "user.email", "mona@example.com");

    expect(saysOn(m, "git", "config", "user.name")).toBe("Mona\n");
    expect(saysOn(m, "git", "config", "alias.st")).toBe("status\n");
    expect(saysOn(m, "git", "config", "user.email")).toBe("mona@example.com\n");
    expect(readFileSync(at(m, ".gitconfig"), "utf-8")).toEndWith(
      "[user]\n\tname = Mona\n\temail = mona@example.com\n"
    );
  });
});
