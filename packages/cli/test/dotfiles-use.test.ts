import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { lockFile } from "@devbox/machine/lock.ts";
import { Effect } from "effect";

import {
  backOn,
  filesIn,
  givenBy,
  HUB,
  hubGives,
  keptOn,
  loadingOn,
  statusOn,
  putFiles,
  putOn,
} from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";

const ZSHRC = dotFile(".zshrc", "alias gs='git status -sb'\n");
const TMUX = dotFile(".tmux.conf", "set -g mouse on\n");
const RUNS = dotFile(".local/bin/made-up", "#!/bin/sh\n", { runs: true });
const OWN = "alias mine='true'\nexport MADE_UP=1\n";

const at = (m: FakeMachine, file: string) => path.join(m.home, file);

const read = (m: FakeMachine, file: string) =>
  readFileSync(at(m, file), "utf-8");

const modeOf = (file: string) => lstatSync(file).mode % 0o1000;

const putNext = async (
  m: FakeMachine,
  files: Parameters<typeof putFiles>[1],
  told: Parameters<typeof putFiles>[2] = {}
) => await putFiles(m, files, told, { n: 2 });

const saidOf = async (m: FakeMachine) => {
  const { err } = await statusOn(m);

  return err;
};

describe("a machine with none of the files", () => {
  test("gets each one after a yes, and says so", async () => {
    const m = makeMachine();

    const { code, err } = await putFiles(m, [ZSHRC, TMUX, RUNS]);

    expect(code).toBe(0);
    expect(err).toContain("Everyday, version 1");
    expect(err).toMatch(/~\/\.tmux\.conf +new, \+1 −0/u);
    expect(read(m, ".zshrc")).toBe(loadingOn(m, ".zshrc"));
    expect(readFileSync(keptOn(m, "current", ".zshrc"), "utf-8")).toBe(
      ZSHRC.text
    );
    expect(read(m, ".tmux.conf")).toBe(TMUX.text);
    expect(modeOf(at(m, ".local/bin/made-up"))).toBe(0o700);
    expect(modeOf(at(m, ".tmux.conf"))).toBe(0o600);
  });

  test("stays as it is after a no", async () => {
    const m = makeMachine();

    const { code } = await putFiles(m, [ZSHRC, TMUX], { answers: [""] });

    expect(code).toBe(0);
    expect(filesIn(m.home)).toEqual({});
    expect(await statusOn(m)).toMatchObject({ code: 0 });
  });

  test("has nothing left of them after going back", async () => {
    const m = makeMachine();
    await putFiles(m, [ZSHRC, TMUX, RUNS]);

    const { code, err } = await backOn(m);

    expect(code).toBe(0);
    expect(err).toContain("What was here before your dotfiles");
    expect(filesIn(m.home)).toEqual({});
    expect(await saidOf(m)).toContain("no dotfiles from a hub");
  });
});

describe("the files a person has", () => {
  test("a shell file keeps every line below the set's, and comes back as it was", async () => {
    const m = makeMachine();
    write(at(m, ".zshrc"), OWN);
    const before = filesIn(m.home);

    const { asked, err } = await putFiles(m, [ZSHRC]);

    expect(err).toContain("your 2 lines stay below and win");
    expect(asked).toMatchObject([
      { choices: [{ selected: false, title: "~/.zshrc" }] },
    ]);
    expect(read(m, ".zshrc")).toBe(`${loadingOn(m, ".zshrc")}${OWN}`);

    await backOn(m);
    expect(filesIn(m.home)).toEqual(before);
  });

  test("a ticked shell file loads the set's alone, and its lines come back", async () => {
    const m = makeMachine();
    write(at(m, ".zshrc"), OWN);
    chmodSync(at(m, ".zshrc"), 0o666);
    const before = filesIn(m.home);

    await putFiles(m, [ZSHRC], { pick: [["~/.zshrc"]] });
    expect(read(m, ".zshrc")).toBe(loadingOn(m, ".zshrc"));

    await backOn(m);
    expect(filesIn(m.home)).toEqual(before);
  });

  test("lines written since a ticked file was replaced stay below its old ones", async () => {
    const m = makeMachine();
    write(at(m, ".zshrc"), OWN);
    await putFiles(m, [ZSHRC], { pick: [["~/.zshrc"]] });
    write(at(m, ".zshrc"), `${read(m, ".zshrc")}alias later='true'\n`);

    await backOn(m);

    expect(read(m, ".zshrc")).toBe(`${OWN}alias later='true'\n`);
  });

  test("any other file stays unless it is ticked", async () => {
    const m = makeMachine();
    write(at(m, ".tmux.conf"), "# mine\n");
    write(at(m, ".config/made-up"), "# mine too\n");
    const other = dotFile(".config/made-up", "the set's\n");
    const before = filesIn(m.home);

    await putFiles(m, [TMUX, other], { pick: [["~/.config/made-up"]] });

    expect(read(m, ".tmux.conf")).toBe("# mine\n");
    expect(read(m, ".config/made-up")).toBe("the set's\n");
    const { err } = await statusOn(m);
    expect(err).toMatch(/~\/\.tmux\.conf +your own/u);
    expect(err).toMatch(/~\/\.config\/made-up +as in the set/u);

    await backOn(m);
    expect(filesIn(m.home)).toEqual(before);
  });

  test("one that already says what the set says is not asked about", async () => {
    const m = makeMachine();
    write(at(m, ".tmux.conf"), TMUX.text);
    write(at(m, ".zshrc"), ZSHRC.text);

    const { asked } = await putFiles(m, [ZSHRC, TMUX]);

    expect(asked).toEqual([]);
    expect(read(m, ".zshrc")).toBe(loadingOn(m, ".zshrc"));
  });

  test("a link is left, and where it leads too", async () => {
    const m = makeMachine();
    write(path.join(m.base, "elsewhere/tmux.conf"), "# far away\n");
    symlinkSync(path.join(m.base, "elsewhere/tmux.conf"), at(m, ".tmux.conf"));
    symlinkSync(path.join(m.base, "elsewhere"), at(m, ".made-up"));
    symlinkSync(path.join(m.base, "elsewhere/bashrc"), at(m, ".bashrc"));
    const before = filesIn(m.base);

    const { code, err } = await putFiles(m, [
      TMUX,
      ZSHRC,
      dotFile(".bashrc"),
      dotFile(".made-up/inside"),
    ]);

    expect(code).toBe(0);
    expect(err).toMatch(/~\/\.tmux\.conf +stays: it is a link/u);
    expect(err).toMatch(/~\/\.bashrc +stays: it is a link/u);
    expect(err).toMatch(/~\/\.made-up\/inside +stays: .*\.made-up is a link/u);
    await backOn(m);
    expect(filesIn(m.base)).toEqual(before);
  });

  test("nothing goes into a folder someone else can write in", async () => {
    const m = makeMachine();
    mkdirSync(at(m, ".shared"));
    chmodSync(at(m, ".shared"), 0o777);

    const { err } = await putFiles(m, [ZSHRC, dotFile(".shared/made-up")]);

    expect(err).toContain("someone else can write in");
    expect(existsSync(at(m, ".shared/made-up"))).toBe(false);
  });
});

describe("the next version", () => {
  test("changes what the version before put, without asking about it", async () => {
    const m = makeMachine();
    write(at(m, ".zshrc"), OWN);
    await putFiles(m, [ZSHRC, TMUX]);
    const between = filesIn(m.home);

    const { asked, err } = await putNext(m, [
      dotFile(".zshrc", "alias gs='git status'\n"),
      dotFile(".tmux.conf", "set -g mouse off\n"),
    ]);

    expect(asked).toEqual([]);
    expect(err).toMatch(/~\/\.zshrc +changes, \+1 −1, and your 2 lines/u);
    expect(read(m, ".tmux.conf")).toBe("set -g mouse off\n");
    expect(readFileSync(keptOn(m, "current", ".zshrc"), "utf-8")).toBe(
      "alias gs='git status'\n"
    );

    await backOn(m);
    expect(filesIn(m.home)).toEqual(between);
    expect(readFileSync(keptOn(m, "current", ".zshrc"), "utf-8")).toBe(
      ZSHRC.text
    );
    expect(await saidOf(m)).toContain("Everyday, version 1");
  });

  test("lets a file run that did not before", async () => {
    const m = makeMachine();
    await putFiles(m, [{ ...RUNS, runs: false }]);
    expect(modeOf(at(m, RUNS.path))).toBe(0o600);

    await putNext(m, [RUNS]);

    expect(modeOf(at(m, RUNS.path))).toBe(0o700);
  });

  test("asks about a file that was changed here since", async () => {
    const m = makeMachine();
    await putFiles(m, [TMUX]);
    write(at(m, ".tmux.conf"), "# changed here\n");

    const { asked } = await putNext(m, [dotFile(".tmux.conf", "new\n")]);

    expect(asked).toMatchObject([{ choices: [{ title: "~/.tmux.conf" }] }]);
    expect(read(m, ".tmux.conf")).toBe("# changed here\n");
  });

  test("takes off a file it no longer has, and leaves one that was changed", async () => {
    const m = makeMachine();
    const gone = dotFile(".config/made-up");
    write(at(m, ".zshrc"), OWN);
    await putFiles(m, [ZSHRC, TMUX, gone]);
    write(at(m, ".tmux.conf"), "# changed here\n");

    const { err } = await putNext(m, [dotFile(".vimrc")]);

    expect(err).toMatch(/~\/\.tmux\.conf +stays: it changed here/u);
    expect(read(m, ".zshrc")).toBe(OWN);
    expect(read(m, ".tmux.conf")).toBe("# changed here\n");
    expect(existsSync(at(m, ".config/made-up"))).toBe(false);
  });

  test("goes back one use at a time, and no further than the first", async () => {
    const m = makeMachine();
    write(at(m, ".tmux.conf"), "# mine\n");
    const first = filesIn(m.home);
    const pick = [["~/.tmux.conf"]];
    await putFiles(m, [TMUX], { pick });
    const second = filesIn(m.home);
    await putNext(m, [dotFile(".tmux.conf", "two\n")]);

    await backOn(m);
    expect(filesIn(m.home)).toEqual(second);
    await backOn(m);
    expect(filesIn(m.home)).toEqual(first);

    const third = await backOn(m);
    expect(third).toMatchObject({ code: 1 });
    expect(third.err).toContain("nothing to go back to");
  });

  test("keeps what changed since it was put, unless it is ticked on the way back", async () => {
    const m = makeMachine();
    const files = [TMUX, dotFile(".vimrc"), dotFile(".inputrc")];
    await putFiles(m, files);
    write(at(m, ".tmux.conf"), "# changed here\n");
    write(at(m, ".vimrc"), "changed here\n");
    rmSync(at(m, ".inputrc"));
    symlinkSync(at(m, "elsewhere"), at(m, ".inputrc"));

    const { asked, err } = await backOn(m, { pick: [["~/.vimrc"]] });

    expect(
      asked.map(({ choices }) => choices.map(({ title }) => title))
    ).toEqual([["~/.tmux.conf", "~/.vimrc"]]);
    expect(err).toMatch(/~\/\.inputrc +stays: it is a link/u);
    expect(read(m, ".tmux.conf")).toBe("# changed here\n");
    expect(existsSync(at(m, ".vimrc"))).toBe(false);
    expect(readlinkSync(at(m, ".inputrc"))).toBe(at(m, "elsewhere"));
  });

  test("leaves a file whose old copy is not what devbox kept", async () => {
    const m = makeMachine();
    write(at(m, ".tmux.conf"), "# mine\n");
    await putFiles(m, [TMUX], { pick: [["~/.tmux.conf"]] });
    write(keptOn(m, "before/1/home/.tmux.conf"), "damaged\n");

    const { err } = await backOn(m);

    expect(err).toContain("devbox no longer has the old one");
    expect(read(m, ".tmux.conf")).toBe(TMUX.text);
  });

  test("takes the set's lines off a shell file whose old copy is damaged, and says what is lost", async () => {
    const m = makeMachine();
    write(at(m, ".zshrc"), OWN);
    await putFiles(m, [ZSHRC], { pick: [["~/.zshrc"]] });
    write(at(m, ".zshrc"), `${read(m, ".zshrc")}alias later='true'\n`);
    write(keptOn(m, "before/1/home/.zshrc"), "damaged\n");

    const { err } = await backOn(m);

    expect(err).toMatch(/~\/\.zshrc +goes.*devbox no longer has the old one/u);
    expect(read(m, ".zshrc")).toBe("alias later='true'\n");
  });

  test("keeps the old files of the last 5 uses", async () => {
    const m = makeMachine();

    const through = async (n: number) => {
      if (n <= 7) {
        await putFiles(m, [dotFile(".tmux.conf", `${n}\n`)], {}, { n });
        await through(n + 1);
      }
    };

    await through(1);

    const back: (
      codes: readonly number[]
    ) => Promise<readonly number[]> = async (codes) => {
      const { code } = await backOn(m);

      return code === 0 ? await back([...codes, code]) : [...codes, code];
    };

    expect(await back([])).toEqual([0, 0, 0, 0, 0, 1]);
    expect(read(m, ".tmux.conf")).toBe("2\n");
  });
});

describe("where a file goes", () => {
  test("Git's goes to the file Git writes to when that is the only one", async () => {
    const m = makeMachine();
    write(at(m, ".config/git/config"), "[user]\n\tname = Mona\n");

    await putFiles(m, [dotFile(".gitconfig", "[alias]\n\tst = status\n")]);

    expect(existsSync(at(m, ".gitconfig"))).toBe(false);
    expect(read(m, ".config/git/config")).toEndWith(
      `current/.gitconfig"\n[user]\n\tname = Mona\n`
    );
  });

  test("the rules for agents go to devbox's own file", async () => {
    const m = makeMachine();

    await putFiles(m, [dotFile("AGENTS.md", "# Rules\n")]);

    expect(read(m, ".config/devbox/AGENTS.md")).toBe("# Rules\n");
    expect(existsSync(at(m, "AGENTS.md"))).toBe(false);
    expect(existsSync(at(m, ".claude"))).toBe(false);
  });
});

const goingFrom = [
  ["the way back", backOn],
  [
    "a version without the file",
    async (m: FakeMachine) => await putNext(m, [TMUX]),
  ],
] as const;

describe.each(goingFrom)(
  "a shell file that would go on loading what goes, on %s",
  (_, goes) => {
    const stays = async (m: FakeMachine, change: () => void) => {
      await putFiles(m, [ZSHRC]);
      change();
      const before = filesIn(m.base);
      const { code, err } = await goes(m);

      expect(code).toBe(1);
      expect(err).toContain("nothing changed. Take that line out");
      expect(filesIn(m.base)).toEqual(before);
      expect(existsSync(keptOn(m, "current", ".zshrc"))).toBe(true);
    };

    test("holds everything while a line above devbox's is in the way", async () => {
      const m = makeMachine();

      await stays(m, () => {
        write(at(m, ".zshrc"), `# a prompt's own\n${read(m, ".zshrc")}`);
      });

      write(at(m, ".zshrc"), "# a prompt's own\n");
      expect(await goes(m)).toMatchObject({ code: 0 });
      expect(read(m, ".zshrc")).toBe("# a prompt's own\n");
    });

    test("holds everything while the file is elsewhere, behind a link", async () => {
      const m = makeMachine();
      const elsewhere = path.join(m.base, "repo/zshrc");

      await stays(m, () => {
        write(elsewhere, read(m, ".zshrc"));
        rmSync(at(m, ".zshrc"));
        symlinkSync(elsewhere, at(m, ".zshrc"));
      });
    });
  }
);

describe("the question", () => {
  test("of the way back is a no until the person says yes", async () => {
    const m = makeMachine();
    await putFiles(m, [TMUX]);
    const before = filesIn(m.home);

    const { code } = await backOn(m, { answers: [""] });

    expect(code).toBe(0);
    expect(filesIn(m.home)).toEqual(before);
  });

  test("is not asked while another devbox changes the same files", async () => {
    const m = makeMachine();
    hubGives(m, await givenBy([TMUX]));
    const lock = await Effect.runPromise(lockFile(keptOn(m, "lock")));

    const { code, err } = await putOn(m, { answers: [] });

    lock.close();
    expect(code).toBe(1);
    expect(err).toContain("another devbox changes this machine's dotfiles now");
    expect(m.requests).toEqual([]);
    expect(await putOn(m)).toMatchObject({ code: 0 });
  });

  test("shows each line that changes on d, and asks again", async () => {
    const m = makeMachine();
    write(at(m, ".tmux.conf"), "# mine\n");
    const before = filesIn(m.home);

    const { err } = await putFiles(m, [TMUX], { answers: ["d", "n"] });

    expect(err).toContain("- # mine");
    expect(err).toContain("+ set -g mouse on");
    expect(filesIn(m.home)).toEqual(before);
  });

  test("shows characters that would move the cursor as what they are", async () => {
    const m = makeMachine();
    const text = "# a\u202Eb\n";

    const { err } = await putFiles(m, [dotFile(".vimrc", text)], {
      answers: ["d", "n"],
    });

    expect(err).not.toContain("\u202E");
  });

  test.each([
    ["use", { DEVBOX_DOTFILES: "made-up-code" }, ["dotfiles", "use", HUB]],
    ["back", {}, ["dotfiles", "back"]],
  ] as const)(
    "%s changes nothing and asks no hub without a terminal",
    async (_, env, args) => {
      const m = makeMachine();
      hubGives(m, await givenBy([ZSHRC]));

      const { code, err } = await devbox({ HOME: m.home, ...env }, args, {
        machine: m,
      });

      expect(code).toBe(2);
      expect(err).toContain("no terminal to ask on");
      expect(m.requests).toEqual([]);
      expect(filesIn(m.home)).toEqual({});
    }
  );

  test("needs a code", async () => {
    const m = makeMachine();

    const { code, err } = await devbox(
      { HOME: m.home },
      ["dotfiles", "use", HUB],
      { answers: [], machine: m }
    );

    expect(code).toBe(2);
    expect(err).toContain("DEVBOX_DOTFILES");
  });
});

describe("another hub", () => {
  const OTHER = "https://other.example.com";
  const KEY = "A".repeat(43);

  test("is asked about before its set, and a no keeps the first", async () => {
    const m = makeMachine();
    await putFiles(m, [TMUX]);
    hubGives(m, await givenBy([dotFile(".tmux.conf", "other\n")]), {
      hub: OTHER,
    });
    const asked = m.requests.length;

    const { code, err } = await putOn(m, { answers: ["n"], hub: OTHER });

    expect(code).toBe(1);
    expect(err).toContain(`from ${HUB}`);
    expect(m.requests).toHaveLength(asked);
    expect(read(m, ".tmux.conf")).toBe(TMUX.text);
  });

  test("is taken after a yes to it and a yes to its set", async () => {
    const m = makeMachine();
    await putFiles(m, [TMUX]);
    hubGives(m, await givenBy([dotFile(".tmux.conf", "other\n")]), {
      hub: OTHER,
    });

    await putOn(m, { answers: ["y", "y"], hub: OTHER });

    expect(read(m, ".tmux.conf")).toBe("other\n");
    expect(await saidOf(m)).toContain(`from ${OTHER}`);
  });

  test("is one at the same address with another key too", async () => {
    const m = makeMachine();
    await putFiles(m, [TMUX]);
    hubGives(
      m,
      await givenBy([dotFile(".tmux.conf", "other\n")], { hub: KEY })
    );

    const { code, err } = await putOn(m, { answers: ["n"] });

    expect(code).toBe(1);
    expect(err).toContain("another key");
    expect(read(m, ".tmux.conf")).toBe(TMUX.text);
  });
});

test("links devbox made for its own shell are replaced, and come back", async () => {
  const m = makeMachine();
  const shipped = path.join(import.meta.dir, "../shell/starship.toml");
  mkdirSync(at(m, ".config"));
  symlinkSync(path.resolve(shipped), at(m, ".config/starship.toml"));

  const { err } = await putFiles(m, [dotFile(".config/starship.toml")]);

  expect(err).not.toContain("stays");
  expect(lstatSync(at(m, ".config/starship.toml")).isFile()).toBe(true);

  const back = await backOn(m, { answers: ["d", "y"] });
  expect(back.err).toMatch(/~\/\.config\/starship\.toml +changes/u);
  expect(back.err).toContain(`(a link to ${path.resolve(shipped)})`);
  expect(readlinkSync(at(m, ".config/starship.toml"))).toBe(
    path.resolve(shipped)
  );
});
