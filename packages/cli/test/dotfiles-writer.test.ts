import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  chownSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { digestOf, Disk } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls } from "@devbox/machine/safe-folder.ts";
import { Effect } from "effect";

import { carry } from "../src/machine/dotfiles-writer.ts";
import type { Put, Saw } from "../src/machine/dotfiles-writer.ts";
import {
  backOn,
  filesIn,
  putFiles,
  statusOn,
} from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";

const real = Effect.runSync(Disk);

const FILE = ".tmux.conf";
const TITLE = `~/${FILE}`;
const SETS = "set -g mouse on\n";

const place = () => {
  const { home } = makeMachine();
  const file = path.join(home, FILE);
  write(path.join(home, ".config/devbox/dotfiles/made-up"), SETS);

  const putWith = (saw: Saw, disk: DiskCalls = real, change?: Put) =>
    carry(
      { disk, home, data: home },
      {
        saw,
        at: FILE,
        path: FILE,
        put: change ?? {
          from: "made-up",
          kind: "file",
          mode: 0o600,
          sha256: digestOf(SETS),
        },
        root: "home",
      },
      { id: "made-up", keepIn: ["before", "1"] }
    );

  return { file, home, putWith };
};

const says = (text: string) =>
  ({ kind: "file", sha256: digestOf(text) }) satisfies Saw;

const changedBefore = (name: string, change: () => void) => {
  let isOver = false;

  return {
    ...real,
    rename: (from, to) => {
      if (!isOver && path.basename(from) === name) {
        isOver = true;
        change();
      }

      real.rename(from, to);
    },
  } satisfies DiskCalls;
};

describe("a file that is not what the person was shown", () => {
  test("stays, whether it changed or came", () => {
    const { file, home, putWith } = place();
    write(file, "changed\n");
    const before = filesIn(home);

    expect(putWith(says("shown\n"))).toEqual({ kind: "changed" });
    expect(putWith({ kind: "nothing" })).toEqual({ kind: "changed" });
    expect(filesIn(home)).toEqual(before);
  });

  test("is not made again where the person removed it", () => {
    const { file, putWith } = place();

    expect(putWith(says("shown\n"))).toEqual({ kind: "changed" });
    expect(existsSync(file)).toBe(false);
  });

  test("comes back when it changed between the look and the move", () => {
    const { file, home, putWith } = place();
    write(file, "shown\n");

    const disk = changedBefore(FILE, () => {
      writeFileSync(file, "saved meanwhile\n");
    });

    expect(putWith(says("shown\n"), disk)).toEqual({ kind: "changed" });
    expect(readFileSync(file, "utf-8")).toBe("saved meanwhile\n");
    expect(Object.keys(filesIn(home))).toEqual([FILE]);
  });

  test("stays removed when that was between the look and the move", () => {
    const { file, home, putWith } = place();
    write(file, "shown\n");

    const disk = changedBefore(FILE, () => {
      rmSync(file);
    });

    expect(putWith(says("shown\n"), disk)).toEqual({ kind: "changed" });
    expect(filesIn(home)).toEqual({});
  });
});

test("a file that changes while devbox puts it is asked about again, and is the person's after a no", async () => {
  const m = makeMachine();
  const file = path.join(m.home, FILE);
  write(file, "mine\n");

  const disk = changedBefore(FILE, () => {
    writeFileSync(file, "saved meanwhile\n");
  });

  const { asked, err } = await putFiles(m, [dotFile(FILE, SETS)], {
    disk,
    pick: [[TITLE], []],
  });

  expect(asked).toHaveLength(2);
  expect(err).toContain("it changed since you were shown it");
  expect(readFileSync(file, "utf-8")).toBe("saved meanwhile\n");
  const said = await statusOn(m);
  expect(said.err).toMatch(/~\/\.tmux\.conf +your own/u);
});

test("a file that changes while devbox puts it is replaced after a second yes", async () => {
  const m = makeMachine();
  const file = path.join(m.home, FILE);
  write(file, "mine\n");

  const disk = changedBefore(FILE, () => {
    writeFileSync(file, "saved meanwhile\n");
  });

  await putFiles(m, [dotFile(FILE, SETS)], { disk, pick: [[TITLE], [TITLE]] });

  expect(readFileSync(file, "utf-8")).toBe(SETS);
});

const awayBefore = (home: string, isIt: (at: string) => boolean) => {
  const folder = path.join(home, ".config");
  let isOver = false;

  return {
    ...real,
    rename: (from, to) => {
      real.rename(from, to);

      if (!isOver && isIt(to)) {
        isOver = true;
        renameSync(folder, `${folder}-away`);
        symlinkSync(home, folder);
      }
    },
  } satisfies DiskCalls;
};

test("a way back waits while a link is in the place of devbox's own folder, and is finished after", async () => {
  const m = makeMachine();
  const folder = path.join(m.home, ".config");
  write(path.join(m.home, ".zshrc"), "alias mine='true'\n");
  write(path.join(m.home, FILE), "mine\n");
  const before = filesIn(m.home);

  await putFiles(m, [dotFile(".zshrc"), dotFile(FILE, SETS)], {
    pick: [["~/.zshrc", TITLE]],
  });

  const disk = awayBefore(m.home, (to) => to.endsWith("/run.json"));
  const { code, err } = await backOn(m, { disk });

  expect(code).toBe(1);
  expect(err).toContain("devbox keeps dotfiles in");
  expect(err).toContain(".config is a link");
  rmSync(folder);
  renameSync(`${folder}-away`, folder);
  expect(await statusOn(m)).toMatchObject({ code: 0 });
  expect(filesIn(m.home)).toEqual(before);
});

test("a run stops before a shell would miss what it loads, and ends once the line is out", async () => {
  const m = makeMachine();
  const file = path.join(m.home, ".zshrc");
  await putFiles(m, [dotFile(".zshrc")]);
  const current = path.join(m.home, ".config/devbox/dotfiles/current/.zshrc");

  const disk = {
    ...real,
    rename: (from, to) => {
      real.rename(from, to);

      if (to.endsWith("/run.json")) {
        writeFileSync(file, `# above\n${readFileSync(file, "utf-8")}`);
      }
    },
  } satisfies DiskCalls;

  const { code, err } = await backOn(m, { disk });

  expect(code).toBe(1);
  expect(err).toContain("~/.zshrc still loads the dotfiles that go");
  expect(existsSync(current)).toBe(true);
  writeFileSync(file, "# above\n");
  expect(await statusOn(m)).toMatchObject({ code: 0 });
  expect(existsSync(current)).toBe(false);
  expect(readFileSync(file, "utf-8")).toBe("# above\n");
});

test("nothing takes a file's place before what it says is on the disk for good", async () => {
  const m = makeMachine();
  write(path.join(m.home, FILE), "mine\n");
  const open = new Map<number, string>();
  const unsaved = new Set<string>();
  const early: string[] = [];

  const placing = (from: string) => {
    if (unsaved.has(path.basename(from))) {
      early.push(from);
    }
  };

  const disk = {
    ...real,
    create: (at, mode) => {
      const fd = real.create(at, mode);
      open.set(fd, path.basename(at));
      unsaved.add(path.basename(at));

      return fd;
    },
    link: (from, to) => {
      placing(from);
      real.link(from, to);
    },
    rename: (from, to) => {
      placing(from);
      real.rename(from, to);
    },
    sync: (fd) => {
      unsaved.delete(open.get(fd) ?? "");
      open.delete(fd);
      real.sync(fd);
    },
  } satisfies DiskCalls;

  await putFiles(m, [dotFile(FILE, SETS), dotFile(".zshrc")], {
    disk,
    pick: [[TITLE]],
  });

  expect(readFileSync(path.join(m.home, FILE), "utf-8")).toBe(SETS);
  expect(early).toEqual([]);
});

describe("a new file", () => {
  test("is made only where there is nothing, not even a link that leads nowhere", () => {
    const { file, home } = place();
    write(file, "mine\n");
    symlinkSync(path.join(home, "nowhere"), path.join(home, "link"));

    expect(() => real.create(file, 0o600)).toThrow("EEXIST");
    expect(() => real.create(path.join(home, "link"), 0o600)).toThrow("EEXIST");
    expect(existsSync(path.join(home, "nowhere"))).toBe(false);
  });
});

const OTHERS = process.getgroups?.().find((gid) => gid !== process.getgid?.());

test.skipIf(OTHERS === undefined)(
  "a folder that a group with others in it can write in is somebody else's too",
  async () => {
    const m = makeMachine();
    const shared = path.join(m.home, ".shared");
    mkdirSync(shared);
    chownSync(shared, -1, OTHERS ?? -1);
    chmodSync(shared, 0o775);

    const { err } = await putFiles(m, [dotFile(".shared/made-up")]);

    expect(err).toContain("someone else can write in");
    expect(existsSync(path.join(shared, "made-up"))).toBe(false);
  }
);

test("a folder devbox makes is for this user alone", async () => {
  const m = makeMachine();

  await putFiles(m, [dotFile(".made-up/inside")]);

  expect(lstatSync(path.join(m.home, ".made-up")).mode % 0o1000).toBe(0o700);
});
