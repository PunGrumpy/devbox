import { beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";

import type { Line } from "../src/clean/list.ts";
import {
  addTree,
  CACHE_BYTES,
  canLook,
  clearIn,
  endSleep,
  lookIn,
  makeHome,
  makeRepo,
  putCaches,
  putProgram,
  sleepIn,
  recordIn,
} from "./support/clean.ts";
import type { CleanHome } from "./support/clean.ts";
import { write } from "./support/files.ts";

const askedOf = (file: string) =>
  readFileSync(file, "utf-8").trim().split("\n").toSorted();

const whyOf = async (of: CleanHome, kind: Line["kind"]) => {
  const { list, stays } = await lookIn(of);

  return list.lines.some((line) => line.kind === kind)
    ? null
    : stays.find((stay) => stay.kind === kind)?.why;
};

describe.skipIf(!canLook)("caches with an owner", () => {
  const of = makeHome();
  let put: ReturnType<typeof putCaches>;
  let looked: Awaited<ReturnType<typeof lookIn>>;
  let ran: Awaited<ReturnType<typeof clearIn>>;
  let first: string[] = [];

  beforeAll(async () => {
    put = putCaches(of);
    looked = await lookIn(of);
    first = askedOf(put.asked);
    ran = await clearIn(of, {
      list: looked.list.list,
      lines: "bun,pnpm,npm,uv,pip,go",
    });
  });

  test("are found where their owner says, and asked from an empty folder", () => {
    expect(first).toEqual([
      "bun pm cache in 0",
      "go env GOCACHE in 0",
      "npm config get cache in 0",
      "pip cache dir in 0",
      "pnpm store path in 0",
      "uv cache dir in 0",
    ]);
  });

  test("have a size, but for uv's, which its owner alone can tell", () => {
    const { bun, ...sizes } = Object.fromEntries(
      looked.list.lines.map(({ back, kind }) => [kind, back])
    );

    expect(bun).toBeGreaterThanOrEqual(CACHE_BYTES);

    expect(sizes).toEqual({
      go: CACHE_BYTES,
      npm: CACHE_BYTES,
      pip: CACHE_BYTES,
      pnpm: CACHE_BYTES,
      uv: null,
    });
    expect(looked.summary.back).toBe(
      looked.list.lines.reduce((sum, { back }) => sum + (back ?? 0), 0)
    );
  });

  test("are cleared by their owner, which is told the folder", () => {
    const cleared = askedOf(put.asked).filter((line) => !first.includes(line));

    expect(cleared).toEqual([
      "go clean -cache in 0",
      `npm cache clean --force --cache ${put.dirs.npm} in 0`,
      `pip cache purge --cache-dir ${put.dirs.pip} in 0`,
      `pnpm store prune --store-dir ${put.dirs.pnpm} in 0`,
      `uv cache prune --cache-dir ${put.dirs.uv} in 0`,
    ]);
    expect(Object.values(ran.said)).toEqual(
      Array.from({ length: 6 }, () => null)
    );
    expect(ran.last.back).toBe(looked.summary.back);
    expect(readdirSync(put.dirs.bun ?? "")).toEqual([]);
  });

  test("are not offered again right after, also the one with no size", async () => {
    write(path.join(put.dirs.uv ?? "", "archive-v0", "b"), "new");
    const { list } = await lookIn(of);
    expect(list.lines).toEqual([]);
  });

  test("are cleared once for a list, and not for the same line again", async () => {
    const asked = { list: looked.list.list, lines: "npm" };
    const [again] = await Promise.allSettled([clearIn(of, asked)]);
    expect(again?.status).toBe("rejected");
  });
});

test.skipIf(!canLook)(
  "go is told the folder in a variable, and not to count its runs where devbox asks from",
  async () => {
    const of = makeHome();
    const { dirs } = putCaches(of, ["go"]);
    const given = path.join(of.base, "given");

    putProgram(
      of,
      "go",
      `[ "$1" = env ] && echo ${dirs.go} || echo "$* $GOCACHE $(cat "$XDG_CONFIG_HOME/go/telemetry/mode")" > ${given}`
    );

    const { list } = await lookIn(of);
    const { said } = await clearIn(of, { list: list.list, lines: "go" });
    expect(said).toEqual({ go: null });
    expect(readFileSync(given, "utf-8")).toBe(`clean -cache ${dirs.go} off\n`);
  }
);

const homeWith = (kind: string) => {
  const of = makeHome();

  return { of, dir: putCaches(of, [kind]).dirs[kind] ?? "" };
};

describe.skipIf(!canLook)("a cache stays", () => {
  test.each([
    ["npm", ["node", "/usr/lib/node_modules/npm/bin/npm-cli.js", "ci"]],
    ["npm", ["sh", "/usr/bin/npx", "tool"]],
    ["pnpm", ["/opt/pnpm", "install"]],
    ["uv", ["/usr/bin/uv", "sync"]],
    ["pip", ["python3", "/usr/bin/pip3.12", "install", "x"]],
    ["go", ["/usr/local/go/bin/go", "build"]],
    ["bun", ["bun", "install"]],
    ["bun", ["bunx", "tool"]],
  ] as const)("while its owner runs: %s", async (kind, argv) => {
    const { of } = homeWith(kind);
    of.processes = [{ argv, pid: 7 }];
    expect(await whyOf(of, kind)).toEqual(["in-use"]);
  });

  test.each([
    ["bun", ["bun", "src/server.ts"]],
    ["bun", ["bun", "run", "dev"]],
    ["go", ["/usr/bin/gopls"]],
    ["npm", ["vim", "notes-on-npm.md"]],
  ] as const)("but goes while another program runs: %s", async (kind, argv) => {
    const { of } = homeWith(kind);
    of.processes = [{ argv, pid: 7 }];
    expect(await whyOf(of, kind)).toBeNull();
  });

  test("when nobody can tell what runs", async () => {
    const { of } = homeWith("npm");
    of.processes = [];
    expect(await whyOf(of, "npm")).toEqual(["unsure"]);
  });

  test.each([
    "exit 1",
    'echo "$HOME/.npm"; exit 1',
    "echo junk",
    "echo /",
    "echo /nowhere",
    "true",
  ])(
    "when its owner fails, or names no folder of this user: %s",
    async (script) => {
      const { of } = homeWith("npm");
      putProgram(of, "npm", script);
      expect(await whyOf(of, "npm")).toEqual(["unsure"]);
    }
  );

  test("when its owner names another folder than the one on the list", async () => {
    const { dir, of } = homeWith("npm");
    const { list } = await lookIn(of);
    const other = path.join(of.home, "other");
    write(path.join(other, "_cacache", "a"), "x");
    putProgram(of, "npm", `echo ${other}`);
    const { said } = await clearIn(of, { list: list.list, lines: "npm" });
    expect(said).toEqual({ npm: "replaced" });
    expect(existsSync(path.join(dir, "_cacache"))).toBe(true);
    expect(existsSync(path.join(other, "_cacache", "a"))).toBe(true);
  });

  test("when its owner began to run after the look, or does not clear it", async () => {
    const { of } = homeWith("npm");
    const { list } = await lookIn(of);
    of.processes = [{ argv: ["npm", "ci"], pid: 7 }];
    const running = await clearIn(of, { list: list.list, lines: "npm" });
    expect(running.said).toEqual({ npm: "in-use" });

    of.processes = [{ argv: ["init"], pid: 1 }];
    const next = await lookIn(of);
    putProgram(
      of,
      "npm",
      `[ "$1" = config ] && echo ${path.join(of.home, ".npm")}`
    );
    const failing = await clearIn(of, { list: next.list.list, lines: "npm" });
    expect(failing.said).toEqual({ npm: "unsure" });
  });

  test("while a process has a file or a folder of it open", async () => {
    const { dir, of } = homeWith("go");
    sleepIn(of, dir);
    expect(await whyOf(of, "go")).toEqual(["in-use"]);
    endSleep();
  });

  test("and its owner is not even asked where there is no sign of one", async () => {
    const of = makeHome();
    const { asked, dirs } = putCaches(of);

    for (const dir of Object.values(dirs)) {
      const [first = ""] = path.relative(of.home, dir).split(path.sep);
      rmSync(path.join(of.home, first), { force: true, recursive: true });
    }

    const { list } = await lookIn(of);
    expect(list.lines).toEqual([]);
    expect(readFileSync(asked, "utf-8")).toBe("");
  });

  test.each([
    ["npm", ".npmrc", "cache=/srv/npm"],
    ["pnpm", ".config/pnpm/rc", "store-dir=/srv/pnpm"],
    ["uv", ".config/uv/uv.toml", 'cache-dir = "/srv/uv"'],
    ["go", ".config/go/env", "GOCACHE=/srv/go"],
  ] as const)(
    "in a folder that a setting names: %s",
    async (kind, file, text) => {
      const { dir, of } = homeWith(kind);
      rmSync(dir, { recursive: true });
      write(path.join(of.home, file), text);
      expect(await whyOf(of, kind)).toEqual(["unsure"]);
    }
  );
});

const cacheWith = (...names: readonly string[]) => {
  const of = makeHome();
  const dir = putCaches(of, ["bun"]).dirs.bun ?? "";

  for (const name of names) {
    write(path.join(dir, name, "index.js"), "x".repeat(CACHE_BYTES));
  }

  const link = (name: string) => {
    const file = path.join(
      of.home,
      "code",
      "app",
      "node_modules",
      name,
      "index.js"
    );

    mkdirSync(path.dirname(file), { recursive: true });
    linkSync(path.join(dir, name, "index.js"), file);

    return file;
  };

  return { dir, link, of };
};

describe.skipIf(!canLook)("bun's packages", () => {
  test("go when no project links to them, and stay when one does", async () => {
    const { dir, link, of } = cacheWith(
      "used@1.0.0@@@1",
      "@scope/free@1.0.0@@@1",
      "@scope/used@1.0.0@@@1"
    );

    link("used@1.0.0@@@1");
    link("@scope/used@1.0.0@@@1");
    const { list, stays } = await lookIn(of);

    expect(stays.filter(({ kind }) => kind === "bun")).toMatchObject([
      { count: 2, why: ["needed"] },
    ]);

    const { said } = await clearIn(of, { list: list.list, lines: "bun" });
    expect(said).toEqual({ bun: null });
    expect(readdirSync(dir).toSorted()).toEqual(["@scope", "used@1.0.0@@@1"]);
    expect(readdirSync(path.join(dir, "@scope"))).toEqual(["used@1.0.0@@@1"]);
  });

  test("stay when a project began to use them after the look", async () => {
    const { dir, link, of } = cacheWith("late@1.0.0@@@1");
    const { list } = await lookIn(of);
    const file = link("late@1.0.0@@@1");
    const ran = await clearIn(of, { list: list.list, lines: "bun" });

    expect(ran.said).toEqual({ bun: null });
    expect(ran.last).toMatchObject({
      back: 0,
      went: [{ back: null, count: 1, kind: "bun" }],
    });
    expect(readdirSync(dir)).toEqual(["late@1.0.0@@@1"]);
    expect(readFileSync(file, "utf-8")).toHaveLength(CACHE_BYTES);
  });
});

describe.skipIf(!canLook)("a disk that takes no line of the record", () => {
  const FULL = "record.jsonl";

  const homeWithBoth = async () => {
    const of = makeHome();
    const tree = addTree(makeRepo(of, "app"), "done");
    const { dirs } = putCaches(of, ["npm"]);
    const { list } = await lookIn(of);
    const record = path.join(of.home, ".devbox-logs", "clean", FULL);
    mkdirSync(record);

    return { dirs, list, of, record, tree };
  };

  test("still lets the caches go, and keeps every worktree", async () => {
    const { list, of, tree } = await homeWithBoth();

    const { said } = await clearIn(of, {
      list: list.list,
      lines: "worktrees,npm",
    });

    expect(said).toEqual({ done: "unsure", npm: null });
    expect(existsSync(path.join(tree, "a.txt"))).toBe(true);
  });

  test("lets the worktrees go too once the caches made room", async () => {
    const { dirs, list, of, record, tree } = await homeWithBoth();
    putProgram(
      of,
      "npm",
      `[ "$1" = config ] && echo ${dirs.npm} || rmdir ${record}`
    );

    const { said } = await clearIn(of, {
      list: list.list,
      lines: "worktrees,npm",
    });

    expect(said).toEqual({ done: null, npm: null });
    expect(existsSync(tree)).toBe(false);
    expect(recordIn(of).map(({ step }) => step)).toEqual([
      "cleared",
      "started",
      "moving",
      "clearing",
      "cleared",
      "ended",
    ]);
  });
});
