import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { halfHere, reportHere } from "@devbox/daemon/report.ts";
import { dotfilesHere } from "@devbox/machine/dotfiles-here.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls } from "@devbox/machine/safe-folder.ts";
import { keepable, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { Effect, Option, Schema } from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import { settleDotfiles } from "../src/machine/dotfiles-settle.ts";
import { SHELL_DIR, setupShell } from "../src/machine/shell.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { t3Reader } from "../src/machine/t3-reader.ts";
import {
  backOn,
  filesIn,
  putFiles,
  statusOn,
} from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { dyingDisk } from "./support/dying-disk.ts";
import { dataOf, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";

const SET = [
  dotFile(".zshrc", "alias gs='git status -sb'\n"),
  dotFile(".gitconfig", "[alias]\n\tst = status\n"),
  dotFile(".tmux.conf", "set -g mouse on\n"),
  dotFile(".config/starship.toml", "add_newline = false\n"),
  dotFile("AGENTS.md", "# Rules\n"),
];

const KEY = "A".repeat(43);

const real = Effect.runSync(Disk);

const at = (m: FakeMachine, file: string) => path.join(m.home, file);

const read = (m: FakeMachine, file: string) =>
  readFileSync(at(m, file), "utf-8");

const machineWithData = () => {
  const m = makeMachine();
  mkdirSync(path.join(dataOf(m), ".config/git"), { recursive: true });
  recordUp(m);
  symlinkSync(path.join(dataOf(m), ".config/git"), at(m, ".config/git"));

  return m;
};

const servesOn = async (m: FakeMachine) => {
  const { err } = await runWith(m, settleDotfiles(m.home, dataOf(m)));

  return err;
};

const rebuild = (m: FakeMachine) => {
  rmSync(m.home, { recursive: true });
  recordUp(m);
};

const current = (m: FakeMachine, file: string) =>
  path.join(dataOf(m), ".config/devbox/dotfiles/current", file);

describe("a machine whose data is on another disk", () => {
  test("keeps what it has from a hub there, and gets Git's through devbox's own link", async () => {
    const m = machineWithData();
    write(path.join(dataOf(m), ".config/git/config"), "[user]\n\tname = M\n");
    const before = { data: filesIn(dataOf(m)), home: filesIn(m.home) };

    await putFiles(m, SET);

    const git = readFileSync(
      path.join(dataOf(m), ".config/git/config"),
      "utf-8"
    );

    expect(git).toContain(`path = "${current(m, ".gitconfig")}"`);
    expect(git).toEndWith("[user]\n\tname = M\n");
    expect(read(m, ".zshrc")).toContain(current(m, ".zshrc"));
    expect(existsSync(at(m, ".config/devbox/dotfiles"))).toBe(false);

    await backOn(m);
    expect({ data: filesIn(dataOf(m)), home: filesIn(m.home) }).toEqual(before);
  });

  test("gets its files again when devbox serve starts in a home that was made anew", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    const before = filesIn(m.home);
    rebuild(m);
    symlinkSync(path.join(dataOf(m), ".config/git"), at(m, ".config/git"));

    expect(await servesOn(m)).toContain("put back 4 files");
    expect(filesIn(m.home)).toEqual(before);
    expect(await servesOn(m)).toBe("");
  });

  test("keeps a file that is in the new home already, and says so", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    rebuild(m);
    write(at(m, ".tmux.conf"), "# from an image\n");
    write(at(m, ".zshrc"), "alias image='true'\n");

    await servesOn(m);

    expect(read(m, ".tmux.conf")).toBe("# from an image\n");
    expect(read(m, ".zshrc")).toContain(current(m, ".zshrc"));
    expect(read(m, ".zshrc")).toEndWith("alias image='true'\n");
  });

  test("does not put a file in a new home that its user kept from the set", async () => {
    const m = machineWithData();
    write(at(m, ".tmux.conf"), "# mine\n");
    await putFiles(m, SET);
    rebuild(m);

    await servesOn(m);

    expect(existsSync(at(m, ".zshrc"))).toBe(true);
    expect(existsSync(at(m, ".tmux.conf"))).toBe(false);
  });

  test("puts no file in a new home whose own copy is damaged", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    write(current(m, ".tmux.conf"), "damaged\n");
    rebuild(m);

    expect(await servesOn(m)).toContain("devbox's own copy of it is damaged");
    expect(existsSync(at(m, ".tmux.conf"))).toBe(false);
  });

  test("gets each file back byte for byte when no file can be moved between the disks", async () => {
    const m = machineWithData();
    symlinkSync("/made-up", at(m, ".vimrc"));
    write(at(m, ".zshrc"), "alias mine='true'\n");
    write(at(m, ".tmux.conf"), "# mine\n");
    const before = filesIn(m.home);

    const disk = {
      ...real,
      rename: (from, to) => {
        if (path.dirname(from) !== path.dirname(to)) {
          throw Object.assign(new Error("two disks"), { code: "EXDEV" });
        }

        real.rename(from, to);
      },
    } satisfies DiskCalls;

    const { err } = await putFiles(m, SET, {
      disk,
      pick: [["~/.zshrc", "~/.tmux.conf"]],
    });

    expect(err).toContain("this machine has Everyday");
    expect(read(m, ".tmux.conf")).toBe("set -g mouse on\n");
    await backOn(m, { disk });
    expect(filesIn(m.home)).toEqual(before);
  });

  test("does not put back a file its user removed", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    rmSync(at(m, ".tmux.conf"));

    expect(await servesOn(m)).toBe("");
    expect(existsSync(at(m, ".tmux.conf"))).toBe(false);
  });

  test("still goes back to what was there before the first use, after all that", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    rebuild(m);
    symlinkSync(path.join(dataOf(m), ".config/git"), at(m, ".config/git"));
    await servesOn(m);

    const { code } = await backOn(m);

    expect(code).toBe(0);
    expect(existsSync(at(m, ".zshrc"))).toBe(false);
    expect(existsSync(at(m, ".tmux.conf"))).toBe(false);
  });
});

describe("devbox serve", () => {
  test("finishes a run that was cut off, and says so", async () => {
    const m = machineWithData();
    const twin = machineWithData();
    const whole = dyingDisk();
    await putFiles(twin, SET, { disk: whole.disk });
    await putFiles(m, SET, { disk: dyingDisk(whole.steps() - 30).disk });

    expect(await servesOn(m)).toContain("finished a run that was cut off");
    expect(read(m, ".zshrc")).toContain(current(m, ".zshrc"));
    const { err } = await statusOn(m);
    expect(err).toContain("Everyday, version 1");
  });

  test("says what is wrong and goes on when it cannot read what devbox wrote down", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    const state = path.join(dataOf(m), ".config/devbox/dotfiles");
    write(path.join(state, "run.json"), "{}");
    const before = filesIn(m.home);

    expect(await servesOn(m)).toContain("dotfiles: ");
    expect(filesIn(m.home)).toEqual(before);
  });

  test("does nothing on a machine with no dotfiles from a hub", async () => {
    const m = machineWithData();

    expect(await servesOn(m)).toBe("");
    expect(existsSync(path.join(dataOf(m), ".config/devbox/dotfiles"))).toBe(
      false
    );
  });
});

const shellOn = async (m: FakeMachine) => {
  await runWith(m, setupShell(m.home, dataOf(m)));
};

describe("devbox's own shell", () => {
  test("leaves alone what is in the set, and sets up the rest", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    const before = filesIn(m.home);

    await shellOn(m);

    expect(filesIn(m.home)).toMatchObject(before);
    expect(read(m, ".zshenv")).toContain(path.join(SHELL_DIR, "zshenv"));
  });

  test("goes to the set's when devbox had set it up before, with the lines below it", async () => {
    const m = machineWithData();
    await shellOn(m);
    const own = "alias mine='true'\n";
    write(at(m, ".zshrc"), `${read(m, ".zshrc")}${own}`);
    const before = filesIn(m.home);

    const { asked } = await putFiles(m, SET);

    expect(asked).toEqual([]);
    expect(read(m, ".zshrc")).not.toContain(SHELL_DIR);
    expect(read(m, ".zshrc")).toEndWith(own);
    await shellOn(m);
    expect(read(m, ".zshrc")).not.toContain(SHELL_DIR);

    await backOn(m);
    expect(filesIn(m.home)).toEqual(before);
  });

  test("comes back for a file the next version no longer has", async () => {
    const m = machineWithData();
    await shellOn(m);
    const before = filesIn(m.home);
    await putFiles(m, SET);

    await putFiles(m, [dotFile(".vimrc")], {}, { n: 2 });

    expect(filesIn(m.home)).toMatchObject(before);
  });
});

const optionsFor = (m: FakeMachine) => ({
  cleanReader,
  t3Reader,
  skillsReader: newSkillsReader(),
  devbox: { version: "0.1.0", commit: null },
  doctor: Option.none,
  home: m.home,
  kind: "vm" as const,
  t3: Option.none(),
  t3Host: "127.0.0.1",
  t3Port: 3773,
  trusts: () => [],
});

const reportOn = async (m: FakeMachine) => {
  const { value } = await runWith(m, dotfilesHere(m.home));

  return value;
};

describe("what a machine reports", () => {
  test("is nothing where it has no dotfiles from a hub", async () => {
    expect(await reportOn(machineWithData())).toBeNull();
  });

  test("names the files that changed and counts lines, and says none", async () => {
    const m = machineWithData();
    write(at(m, ".zshrc"), "alias mine='true'\n\nexport MADE_UP=1\n");
    await putFiles(m, SET, {}, { hub: KEY });
    write(at(m, ".tmux.conf"), "# changed here\n");

    const report = await reportOn(m);

    expect(report).toMatchObject({
      changed: [".tmux.conf"],
      hub: KEY,
      later: false,
      more: 0,
      own: [
        { lines: 2, path: ".zshrc" },
        { lines: 0, path: ".gitconfig" },
      ],
      set: "0123456789ab",
      version: 1,
    });
    expect(JSON.stringify(report)).not.toContain("mine");
  });

  test.each([
    [30, 10, 20],
    [12, 200, 10],
  ])(
    "names few of %i changed files with %i letters each, and counts the rest",
    async (count, letters, most) => {
      const m = machineWithData();

      const files = Array.from({ length: count }, (_, i) =>
        dotFile(`.made-up/${"a".repeat(letters)}${i}`)
      );

      await putFiles(m, files);
      rmSync(at(m, ".made-up"), { recursive: true });
      const report = await reportOn(m);
      const named = report?.changed.length ?? 0;

      expect(named).toBeWithin(1, most + 1);
      expect(named + (report?.more ?? 0)).toBe(count);
    }
  );

  test("is left out where it cannot tell", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    write(
      path.join(dataOf(m), ".config/devbox/dotfiles/state.json"),
      "made up"
    );

    expect(await reportOn(m)).toBeUndefined();
  });

  test("goes to the hub from a spoke, from its answer and from a workspace", async () => {
    const m = machineWithData();
    await putFiles(m, SET);
    const report = await reportOn(m);
    expect(report).toMatchObject({ version: 1 });

    const { value: frame } = await runWith(m, reportHere(optionsFor(m), null));
    const { value: half } = await runWith(m, halfHere(optionsFor(m)));
    const answer = await answerOf(m);

    const { workspace } = Schema.decodeUnknownSync(WorkspaceFrame)(
      Option.getOrThrow(half)
    );

    expect(Schema.decodeUnknownSync(Report)(frame).dotfiles).toEqual(report);
    expect(workspace.dotfiles).toEqual(report);
    expect(answer.dotfiles).toEqual(report);
  });

  test("loses its names first where a report has no room, and then goes whole", async () => {
    const m = machineWithData();

    const many = Array.from({ length: 30 }, (_, i) =>
      dotFile(`.made-up/${"long".repeat(20)}-${i}`)
    );

    await putFiles(m, many);
    rmSync(at(m, ".made-up"), { recursive: true });

    const found = await Promise.all(
      Array.from({ length: 60 }, async (_, i) => {
        const doctor = {
          checkedAt: "2026-12-04T10:00:00.000Z",
          failed: [
            {
              check: "part.1",
              detail: "x".repeat(6000 + i * 100),
              status: "FAIL",
            },
          ],
        };

        const { value: frame } = await runWith(
          m,
          reportHere(
            { ...optionsFor(m), doctor: () => Option.some(doctor) },
            null
          )
        );

        expect(keepable(frame)).toBe(true);
        const { dotfiles } = Schema.decodeUnknownSync(Report)(frame);

        return dotfiles === undefined || dotfiles === null
          ? "none"
          : `${dotfiles.changed.length > 0 ? "names" : "a count"} of ${dotfiles.changed.length + dotfiles.more}`;
      })
    );

    expect(new Set(found)).toEqual(
      new Set(["names of 30", "a count of 30", "none"])
    );
  });
});

test("Claude Code reads the set's rules through a link, which goes with them", async () => {
  const m = machineWithData();
  const link = path.join(dataOf(m), ".claude/CLAUDE.md");
  write(
    path.join(dataOf(m), ".config/devbox/agents.json"),
    '{"agents":["claude"]}\n'
  );

  const { err } = await putFiles(m, SET);

  expect(err).toMatch(/\.claude\/CLAUDE\.md +new/u);
  expect(readFileSync(link, "utf-8")).toBe("# Rules\n");

  await backOn(m);
  expect(existsSync(path.dirname(link))).toBe(true);
  expect(filesIn(path.dirname(link))).toEqual({});

  await putFiles(m, SET);
  await putFiles(m, [dotFile(".tmux.conf")], {}, { n: 2 });
  expect(filesIn(path.dirname(link))).toEqual({});
});
