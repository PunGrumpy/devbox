import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { orNull } from "../src/clean/folder.ts";
import { deleteIn, openFolder, surveyOf } from "../src/clean/handles.ts";
import {
  canMount,
  deleteWithMount,
  sleepElsewhere,
  swapIn,
} from "./support/clean-elsewhere.ts";
import {
  addTree,
  canLook,
  clearIn,
  lookIn,
  makeHome,
  makeRepo,
} from "./support/clean.ts";
import { write } from "./support/files.ts";

const started: Bun.Subprocess[] = [];

afterEach(() => {
  for (const each of started.splice(0)) {
    each.kill();
  }
});

const homeWithTree = () => {
  const of = makeHome();
  const tree = addTree(makeRepo(of, "app"), "done");
  const victim = path.join(of.base, "victim");
  write(path.join(victim, "sub", "keep"), "x");

  return { of, tree, victim };
};

const isWhole = (victim: string) =>
  readFileSync(path.join(victim, "sub", "keep"), "utf-8") === "x";

const reasonsIn = ({ stays }: Awaited<ReturnType<typeof lookIn>>) =>
  stays.flatMap(({ kind, why }) => (kind === "worktrees" ? why : []));

const mountLine = (root: string, at: string) =>
  `36 25 8:1 ${root} ${at} rw,relatime shared:1 - ext4 /dev/sda1 rw\n`;

const tableOf = (proc: string, own: string) => {
  rmSync(path.join(proc, "self"));
  write(path.join(proc, "self", "mountinfo"), own);
};

describe.skipIf(!canLook)("a table of processes that is made up", () => {
  test.each([
    ["the whole disk", "/"],
    ["a part of the disk", "/@root"],
  ])(
    "shows a sandbox that has the folder under another name, on %s",
    async (_, root) => {
      const { of, tree } = homeWithTree();
      const proc = path.join(of.base, "proc");
      const own = mountLine(root, "/");
      tableOf(proc, own);

      const theirs = mountLine(path.join(root, tree), "/work");
      write(path.join(proc, "77", "mountinfo"), [own, theirs].join(""));

      symlinkSync("/work", path.join(proc, "77", "cwd"));
      expect(reasonsIn(await lookIn(of))).toEqual(["in-use"]);
    }
  );

  test("shows what is mounted in the folder, also a file", async () => {
    const { of, tree } = homeWithTree();
    const proc = path.join(of.base, "proc");
    const inside = path.join(tree, "a.txt");
    tableOf(proc, `${mountLine("/", "/")}${mountLine("/etc/hosts", inside)}`);

    expect(reasonsIn(await lookIn(of))).toEqual(["mounted"]);
  });
});

describe.skipIf(!canLook || !canMount)("a real mount", () => {
  test("in a sandbox keeps the folder it shows", async () => {
    const { of, tree } = homeWithTree();
    const shown = path.join(of.base, "work");
    mkdirSync(shown);
    const { list } = await lookIn(of);
    expect(list.lines).toHaveLength(1);

    started.push(await sleepElsewhere(of, tree, shown));
    expect(reasonsIn(await lookIn(of))).toEqual(["in-use"]);

    const { said } = await clearIn(of, {
      from: list,
      list: list.list,
      lines: "1",
    });

    expect(said).toEqual({ done: "in-use" });
    expect(readdirSync(tree)).toContain("a.txt");
  });

  test("in the folder keeps it, and a delete does not go into it", async () => {
    const { of, tree, victim } = homeWithTree();
    const inside = path.join(tree, "node_modules", "in");
    mkdirSync(inside, { recursive: true });

    expect(await deleteWithMount(of, { from: victim, inside, tree })).toEqual({
      isDeleted: false,
      trouble: "mounted",
      why: ["mounted"],
    });

    expect(isWhole(victim)).toBe(true);
  });
});

describe.skipIf(!canLook)("a delete", () => {
  test("does not follow a link under the name it is given", () => {
    const { of, victim } = homeWithTree();
    symlinkSync(victim, path.join(of.base, "link"));
    const parent = openFolder(of.base) ?? 0;

    expect(deleteIn(parent, "link", statSync(victim).ino)).toBe(false);
    expect(isWhole(victim)).toBe(true);
  });

  test("follows no link that is put in the way while it goes on", async () => {
    const { of, victim } = homeWithTree();

    const dir = path.join(of.base, "dir");
    const aside = path.join(of.base, "aside");

    mkdirSync(dir);
    mkdirSync(aside);
    started.push(await swapIn(dir, { name: "in", aside, victim }));

    const parent = openFolder(of.base) ?? 0;
    const end = performance.now() + 250;

    while (performance.now() < end) {
      orNull(() => mkdirSync(path.join(dir, "in", "sub"), { recursive: true }));
      deleteIn(parent, "dir", statSync(dir).ino);
    }

    expect(isWhole(victim)).toBe(true);
  });

  test("is not begun where another user has files", () => {
    const { tree } = homeWithTree();
    const other = (process.getuid?.() ?? 0) + 1;

    expect(surveyOf(openFolder(tree) ?? 0, other)).toBe("not-yours");
  });
});
